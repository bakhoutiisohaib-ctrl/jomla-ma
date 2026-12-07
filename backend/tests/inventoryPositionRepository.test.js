const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const Supplier=require('../models/Supplier')
const Organization=require('../models/Organization')
const {createInventoryPositionRepository,LIMIT}=require('../services/inventoryPositionRepository')
let mongo,repo,owner,other,staff,buyer,unregistered,coll,seq=0
const k=()=> 'inventory-key-'+String(++seq).padStart(12,'0')
const initial=(extra={})=>({itemCode:'SKU-'+(++seq),locationCode:'WH-1',unit:'piece',scale:0,quantity:'100',key:k(),...extra})
const aid=u=>String(u._id)
const open=(input=initial(),u=owner)=>repo.open(aid(u),input)
const move=(p,type,quantity,extra={})=>repo.move(aid(owner),p,{type,quantity,key:k(),...extra})
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',dbName:'inventory_i1a_disposable'}})
 await mongoose.connect(mongo.getUri('inventory_i1a_disposable'),{monitorCommands:true})
 ;[owner,other,staff,buyer,unregistered]=await Supplier.create(['supplier','supplier','staff','buyer','supplier'].map((role,i)=>({role,name:'Fixture '+i,email:'i1a-'+i+'@example.test',password:'fixture'})))
 await Organization.create([owner,other].map(u=>({ownerSupplierId:u._id,name:'Fixture org '+aid(u)})))
 repo=createInventoryPositionRepository({connection:mongoose.connection,Supplier,Organization})
 coll=mongoose.connection.db.collection('inventory_positions_i1a')
},120000)
afterEach(()=>jest.restoreAllMocks())
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()},120000)
test('opening count is explicit including zero; units immutable and identity tenant/location scoped',async()=>{
 const input=initial({quantity:'0'}),a=await open(input),again=await open(input)
 expect(a.balance.available).toBe(0);expect(again).toEqual({...a,replayed:true})
 await expect(open({...input,unit:'box'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
 await expect(open({...input,key:k()})).rejects.toMatchObject({code:'POSITION_EXISTS'})
 expect((await open(input,other)).positionId).not.toBe(a.positionId)
 expect((await open({...input,locationCode:'WH-2'})).positionId).not.toBe(a.positionId)
})
test('owner isolation, role rejection, and mandatory organization',async()=>{
 const a=await open()
 for(const u of [staff,buyer])await expect(repo.get(aid(u),a.positionId)).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(repo.get(aid(unregistered),a.positionId)).rejects.toMatchObject({code:'ORGANIZATION_REQUIRED'})
 await expect(repo.get(aid(other),a.positionId)).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(repo.move(aid(other),a.positionId,{type:'receive',quantity:'1',key:k()})).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(repo.history(aid(other),a.positionId)).rejects.toMatchObject({code:'NOT_FOUND'})
})
test('twelve concurrent opening retries elect one winner',async()=>{
 const input=initial(),r=await Promise.all(Array.from({length:12},()=>open(input)))
 expect(new Set(r.map(x=>x.positionId)).size).toBe(1)
 expect(r.filter(x=>!x.replayed)).toHaveLength(1)
 expect(await repo.history(aid(owner),r[0].positionId)).toHaveLength(1)
})
test('concurrent identical movement retries persist once; historical receipt is stable',async()=>{
 const a=await open(),input={type:'issue',quantity:'10',key:k()}
 const r=await Promise.all(Array.from({length:12},()=>repo.move(aid(owner),a.positionId,input)))
 expect(r.filter(x=>!x.replayed)).toHaveLength(1)
 await move(a.positionId,'receive','5')
 expect(await repo.move(aid(owner),a.positionId,input)).toEqual({...r[0],replayed:true})
 expect((await repo.get(aid(owner),a.positionId)).onHand).toBe(95)
 await expect(repo.move(aid(owner),a.positionId,{...input,quantity:'11'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
})
test('competing issues cannot oversell and distinct concurrent receipts are not lost',async()=>{
 const a=await open(),p=a.positionId
 const r=await Promise.allSettled([move(p,'issue','70'),move(p,'issue','70')])
 expect(r.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(r.find(x=>x.status==='rejected').reason.code).toBe('INSUFFICIENT_AVAILABLE')
 await Promise.all(Array.from({length:10},()=>move(p,'receive','2')))
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:50,reserved:0,revision:11})
})
test('reservation identities cannot consume another reservation; no client remaining override',async()=>{
 const {positionId:p}=await open()
 await move(p,'reserve','20',{reservationId:'ORDER-A'})
 await move(p,'reserve','10',{reservationId:'ORDER-B'})
 await expect(move(p,'fulfill','11',{reservationId:'ORDER-B'})).rejects.toMatchObject({code:'INSUFFICIENT_RESERVATION'})
 await expect(move(p,'release','1',{reservationId:'ORDER-C'})).rejects.toMatchObject({code:'INSUFFICIENT_RESERVATION'})
 await expect(move(p,'fulfill','1',{reservationId:'ORDER-B',reservationRemaining:99})).rejects.toMatchObject({code:'INVALID_INPUT'})
 await move(p,'fulfill','12',{reservationId:'ORDER-A'})
 await move(p,'release','8',{reservationId:'ORDER-A'})
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:88,reserved:10,available:78})
})
test('wrong scope, precision and stock count do not mutate history',async()=>{
 const {positionId:p}=await open(initial({scale:2,quantity:'1.50',unit:'kg'}))
 await move(p,'reserve','0.50',{reservationId:'ORDER-A'})
 await expect(move(p,'reconcile','0.49')).rejects.toMatchObject({code:'COUNT_BELOW_RESERVED'})
 await expect(move(p,'receive','0.001')).rejects.toMatchObject({code:'INVALID_PRECISION'})
 await expect(move(p,'receive','1',{ownerId:aid(other)})).rejects.toMatchObject({code:'INVALID_INPUT'})
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:150,reserved:50,available:100,revision:1})
})
test('reconnect and retry returns persisted original movement; journaled writes observed',async()=>{
 const {positionId:p}=await open(),input={type:'issue',quantity:'9',key:k()},writes=[]
 const client=mongoose.connection.getClient(),listener=e=>{if(e.commandName==='update'&&e.command.update==='inventory_positions_i1a')writes.push(e.command.writeConcern)}
 client.on('commandStarted',listener)
 const result=await repo.move(aid(owner),p,input)
 const retry=await repo.move(aid(owner),p,input)
 client.off('commandStarted',listener)
 expect(writes).toHaveLength(2);expect(writes.every(w=>w.w===1&&w.j===true)).toBe(true)
 await mongoose.disconnect();await mongoose.connect(mongo.getUri('inventory_i1a_disposable'))
 repo=createInventoryPositionRepository({connection:mongoose.connection,Supplier,Organization});coll=mongoose.connection.db.collection('inventory_positions_i1a')
 expect(retry).toEqual({...result,replayed:true})
 expect(await repo.move(aid(owner),p,input)).toEqual(retry)
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:91,revision:1})
})
test('corrupted balance fails closed without repair or new movement',async()=>{
 const {positionId:p}=await open()
 await coll.updateOne({_id:p},{$set:{onHand:999}})
 await expect(repo.get(aid(owner),p)).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 await expect(move(p,'receive','1')).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 expect((await coll.findOne({_id:p})).events).toHaveLength(1)
})
test('bounded history rejects new writes at capacity but preserves original receipt',async()=>{
 const {positionId:p}=await open(initial({quantity:'0'}))
 // Seed through verified pure transition shape in disposable DB for fast boundary test.
 const d=await coll.findOne({_id:p})
 for(let i=1;i<LIMIT;i++)d.events.push({revision:i,key:k(),actorId:aid(owner),at:new Date().toISOString(),command:{type:'receive',quantity:1},before:{onHand:i-1,reserved:0,available:i-1},after:{onHand:i,reserved:0,available:i}})
 await coll.updateOne({_id:p},{$set:{events:d.events,revision:LIMIT-1,onHand:LIMIT-1}})
 await expect(move(p,'receive','1')).rejects.toMatchObject({code:'LEDGER_CAPACITY'})
 const e=d.events[1]
 expect(await repo.move(aid(owner),p,{type:'receive',quantity:'1',key:e.key})).toMatchObject({revision:1,replayed:true})
 expect(await repo.history(aid(owner),p)).toHaveLength(LIMIT)
})

test('lost acknowledgment after durable opening is recovered without a duplicate position',async()=>{
 const input=initial()
 const prototype=Object.getPrototypeOf(coll),original=prototype.insertOne
 jest.spyOn(prototype,'insertOne').mockImplementationOnce(async function(...args){
  await original.apply(this,args)
  throw Object.assign(new Error('synthetic response loss after insert'),{code:'SYNTHETIC_RESPONSE_LOSS'})
 })
 await expect(open(input)).rejects.toMatchObject({code:'SYNTHETIC_RESPONSE_LOSS'})
 jest.restoreAllMocks()
 const result=await open(input)
 expect(result).toMatchObject({revision:0,replayed:true,balance:{onHand:100,reserved:0,available:100}})
 expect(await repo.history(aid(owner),result.positionId)).toHaveLength(1)
})
test('lost acknowledgment after durable movement returns original receipt; no duplicate issue',async()=>{
 const {positionId:p}=await open(),input={type:'issue',quantity:'13',key:k()}
 const prototype=Object.getPrototypeOf(coll),original=prototype.updateOne
 jest.spyOn(prototype,'updateOne').mockImplementationOnce(async function(...args){
  await original.apply(this,args)
  throw Object.assign(new Error('synthetic response loss after update'),{code:'SYNTHETIC_RESPONSE_LOSS'})
 })
 await expect(repo.move(aid(owner),p,input)).rejects.toMatchObject({code:'SYNTHETIC_RESPONSE_LOSS'})
 jest.restoreAllMocks()
 await move(p,'receive','5')
 expect(await repo.move(aid(owner),p,input)).toMatchObject({revision:1,replayed:true,balance:{onHand:87,reserved:0,available:87}})
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:92,revision:2})
 expect(await repo.history(aid(owner),p)).toHaveLength(3)
})
test('different concurrent commands sharing one key elect only one winner',async()=>{
 const {positionId:p}=await open(),identity=k()
 const r=await Promise.allSettled(['11','12'].map(quantity=>repo.move(aid(owner),p,{type:'issue',quantity,key:identity})))
 expect(r.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(r.find(x=>x.status==='rejected').reason.code).toBe('IDEMPOTENCY_CONFLICT')
 expect(await repo.history(aid(owner),p)).toHaveLength(2)
})
test('deactivated supplier cannot read or replay a previously successful operation',async()=>{
 const input=initial(),result=await open(input,other)
 await Supplier.updateOne({_id:other._id},{$set:{isActive:false}})
 try{
  await expect(repo.get(aid(other),result.positionId)).rejects.toMatchObject({code:'FORBIDDEN'})
  await expect(open(input,other)).rejects.toMatchObject({code:'FORBIDDEN'})
 }finally{await Supplier.updateOne({_id:other._id},{$set:{isActive:true}})}
})
