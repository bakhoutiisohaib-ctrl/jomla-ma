const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const Supplier=require('../models/Supplier')
const Organization=require('../models/Organization')
const Membership=require('../models/Membership')
const Product=require('../models/Product')
const QuoteRequest=require('../models/QuoteRequest')
const QuoteOffer=require('../models/QuoteOffer')
const MessageThread=require('../models/MessageThread')
const {agreementHash}=require('../services/commercialAgreement')
const {createInventoryLedgerRepository}=require('../services/inventoryLedgerRepository')
const {updateMembershipWhenIdle}=require('../services/membershipInventoryGate')
const RUNTIME_GENERATION='64f10a96-e270-4b3c-8f2b-2ed8d004f25a'
let mongo,repo,owner,other,staff,buyer,heads,events,grants,accessEvents,seq=0
const aid=u=>String(u._id),k=()=> 'ledger-operation-'+String(++seq).padStart(10,'0')
const initial=(extra={})=>({itemCode:'SKU-'+(++seq),locationCode:'WH-1',unit:'piece',scale:0,quantity:'100',key:k(),...extra})
const register=async(input,u=owner)=>{
 await repo.registerItem(aid(u),{code:input.itemCode,name:'Fixture '+input.itemCode,unit:input.unit,scale:input.scale})
 await repo.registerWarehouse(aid(u),{code:input.locationCode,name:'Fixture '+input.locationCode,city:'',address:''})
}
const open=async(input=initial(),u=owner)=>{await register(input,u);return repo.open(aid(u),input)}
const acceptedTrade=async({unit='piece',quantity=17}={})=>{
 const product=await Product.create({name:'Accepted fixture product '+(++seq),supplierId:owner._id,unit})
 const rfqId=new mongoose.Types.ObjectId(),offerId=new mongoose.Types.ObjectId(),decisionId=new mongoose.Types.ObjectId(),now=new Date()
 const offerSnapshot={id:String(product._id),name:product.name,unit:product.unit,category:'',description:'',moq:1,city:'',country:'MA',storeId:null,catalogUpdatedAt:now,capturedAt:now}
 const supplierSnapshot={id:aid(owner),name:owner.name,phone:owner.phone||'',organization:''}
 const agreement={version:1,source:'offer_snapshot',rfqId:String(rfqId),offerId:String(offerId),
  buyer:{id:aid(buyer),name:buyer.name,phone:buyer.phone||'',city:''},supplier:supplierSnapshot,
  product:offerSnapshot,unit,quantity,unitPrice:10,totalPrice:10*quantity,currency:'MAD',deliveryDays:5,
  paymentTerms:'',notes:'',requestNotes:'',validUntil:null,offerCreatedAt:now,acceptedAt:now}
 const hash=agreementHash(agreement)
 await QuoteRequest.create({_id:rfqId,buyerId:buyer._id,productId:product._id,supplierId:owner._id,buyerName:buyer.name,
  buyerPhone:buyer.phone||'0600000000',buyerCity:'',quantity,currency:'MAD',status:'accepted',currentOfferId:offerId,
  decision:{id:decisionId,version:1,action:'accept',offerId,actor:{id:buyer._id,role:'buyer',name:buyer.name},
   decidedAt:now,phase:'completed',agreement,agreementHash:hash,completedAt:now}})
 await QuoteOffer.create({_id:offerId,rfqId,supplierId:owner._id,unitPrice:10,totalPrice:10*quantity,quantity,
  deliveryDays:5,currency:'MAD',productSnapshot:offerSnapshot,supplierSnapshot,decisionId,status:'accepted',createdAt:now})
 await MessageThread.create({rfqId,productId:product._id,supplierId:owner._id,buyerName:buyer.name,buyerId:buyer._id,
  buyerPhone:buyer.phone||'0600000000',status:'closed',decisionId,messages:[]})
 return {product,rfqId:String(rfqId),offerId:String(offerId),decisionId:String(decisionId),agreement}
}
const move=(p,type,quantity,extra={})=>repo.move(aid(owner),p,{type,quantity,key:k(),...extra})
const init=async()=>{
 repo=await createInventoryLedgerRepository({connection:mongoose.connection,Supplier,Organization,Membership,runtimeGeneration:RUNTIME_GENERATION})
 heads=mongoose.connection.db.collection('inventory_heads_i1b')
 events=mongoose.connection.db.collection('inventory_events_i1b')
 grants=mongoose.connection.db.collection('inventory_staff_grants_i1c')
 accessEvents=mongoose.connection.db.collection('inventory_access_events_i1c')
}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',dbName:'inventory_i1b_disposable'}})
 await mongoose.connect(mongo.getUri('inventory_i1b_disposable'),{monitorCommands:true})
 ;[owner,other,staff]=await Supplier.create(['supplier','supplier','staff'].map((role,i)=>({role,name:'Fixture '+i,email:'i1b-'+i+'@example.test',password:'fixture'})))
 buyer=await Supplier.create({role:'buyer',name:'Fixture Buyer',email:'i1b-buyer@example.test',password:'fixture',phone:'0600000000'})
 await Organization.create([owner,other].map(u=>({ownerSupplierId:u._id,name:'Org '+aid(u)})))
 await init()
},120000)
afterEach(()=>jest.restoreAllMocks())
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()},120000)
test('crosses old 256-event limit through real writes; old receipt and reservation survive',async()=>{
 const input=initial(),opening=await open(input),p=opening.positionId
 const original={type:'reserve',quantity:'20',reservationId:'ORDER-1',key:k()}
 await repo.authorizeReservation(aid(owner),p,{reservationId:'ORDER-1',quantity:'20'})
 const reserved=await repo.move(aid(owner),p,original)
 const start=await heads.findOne({_id:p})
 for(let i=0;i<270;i++)await move(p,'receive','1')
 await move(p,'fulfill','12',{reservationId:'ORDER-1'})
 await move(p,'release','8',{reservationId:'ORDER-1'})
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:358,reserved:0,available:358,revision:273})
 expect(await repo.move(aid(owner),p,original)).toEqual({...reserved,replayed:true})
 expect(await open(input)).toEqual({...opening,replayed:true})
 const end=await heads.findOne({_id:p})
 expect(JSON.stringify(end).length-JSON.stringify(start).length).toBeLessThan(200)
 expect(await events.countDocuments({positionId:p})).toBe(274)
 expect(await repo.audit(aid(owner),p)).toMatchObject({eventCount:274,balance:{onHand:358,reserved:0,available:358}})
 let after=-1,seen=[]
 do{const page=await repo.history(aid(owner),p,after,50);seen.push(...page.rows.map(e=>e.revision));after=page.next}while(after!==null)
 expect(seen).toEqual(Array.from({length:274},(_,i)=>i))
},120000)
test('owner isolation and roles; private identities never accepted as scope input',async()=>{
 const {positionId:p}=await open()
 for(const action of [()=>repo.get(aid(other),p),()=>repo.history(aid(other),p),()=>repo.audit(aid(other),p),()=>repo.move(aid(other),p,{type:'receive',quantity:'1',key:k()})])await expect(action()).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(repo.get(aid(staff),p)).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(move(p,'receive','1',{ownerId:aid(other)})).rejects.toMatchObject({code:'INVALID_INPUT'})
})
test('concurrent retries and competing issues cannot fork or oversell',async()=>{
 const {positionId:p}=await open(),input={type:'issue',quantity:'10',key:k()}
 const r=await Promise.all(Array.from({length:12},()=>repo.move(aid(owner),p,input)))
 expect(r.filter(x=>!x.replayed)).toHaveLength(1)
 const competing=await Promise.allSettled([move(p,'issue','70'),move(p,'issue','70')])
 expect(competing.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(competing.find(x=>x.status==='rejected').reason.code).toBe('INSUFFICIENT_AVAILABLE')
 await Promise.all(Array.from({length:10},()=>move(p,'receive','2')))
 expect(await repo.audit(aid(owner),p)).toMatchObject({eventCount:13,balance:{onHand:40,reserved:0,available:40}})
 await expect(repo.move(aid(owner),p,{...input,quantity:'11'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
})
test('opening response loss before archive is recovered on retry',async()=>{
 const input=initial(),proto=Object.getPrototypeOf(heads),original=proto.insertOne
 await register(input)
 jest.spyOn(proto,'insertOne').mockImplementationOnce(async function(...args){await original.apply(this,args);throw Object.assign(Error('lost'),{code:'LOST'})})
 await expect(repo.open(aid(owner),input)).rejects.toMatchObject({code:'LOST'})
 jest.restoreAllMocks()
 const a=await open(input)
 expect(a).toMatchObject({revision:0,replayed:true})
 expect(await repo.audit(aid(owner),a.positionId)).toMatchObject({eventCount:1})
})
test('head written but archive missing: later movement recovers prior receipt first',async()=>{
 const {positionId:p}=await open(),input={type:'issue',quantity:'13',key:k()},proto=Object.getPrototypeOf(heads),original=proto.updateOne
 jest.spyOn(proto,'updateOne').mockImplementation(async function(...args){
  const r=await original.apply(this,args)
  if(this.collectionName==='inventory_heads_i1b'&&args[1].$inc?.revision===1){jest.restoreAllMocks();throw Object.assign(Error('lost'),{code:'LOST'})}
  return r
 })
 await expect(repo.move(aid(owner),p,input)).rejects.toMatchObject({code:'LOST'})
 expect(await events.countDocuments({positionId:p})).toBe(1)
 await mongoose.disconnect();await mongoose.connect(mongo.getUri('inventory_i1b_disposable'),{monitorCommands:true});await init()
 await move(p,'receive','5')
 expect(await repo.move(aid(owner),p,input)).toMatchObject({revision:1,replayed:true,balance:{onHand:87,reserved:0,available:87}})
 expect(await repo.audit(aid(owner),p)).toMatchObject({eventCount:3,balance:{onHand:92,reserved:0,available:92}})
})
test('archive response loss after insert returns original receipt without second debit',async()=>{
 const {positionId:p}=await open(),input={type:'issue',quantity:'7',key:k()},proto=Object.getPrototypeOf(events),original=proto.insertOne
 jest.spyOn(proto,'insertOne').mockImplementation(async function(...args){
  const r=await original.apply(this,args)
  if(this.collectionName==='inventory_events_i1b'&&args[0].revision===1){jest.restoreAllMocks();throw Object.assign(Error('lost'),{code:'LOST'})}
  return r
 })
 await expect(repo.move(aid(owner),p,input)).rejects.toMatchObject({code:'LOST'})
 expect(await repo.move(aid(owner),p,input)).toMatchObject({revision:1,replayed:true})
 expect(await repo.audit(aid(owner),p)).toMatchObject({eventCount:2,balance:{onHand:93,reserved:0,available:93}})
})
test('full audit detects missing historical event; current projection corruption rejects writes',async()=>{
 const {positionId:p}=await open()
 await move(p,'receive','1');await move(p,'receive','1')
 await events.deleteOne({positionId:p,revision:1})
 await expect(repo.audit(aid(owner),p)).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 await heads.updateOne({_id:p},{$set:{onHand:999}})
 await expect(move(p,'receive','1')).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
})
test('archive revision collision fails closed instead of acknowledging a different receipt',async()=>{
 const {positionId:p}=await open()
 const e=await events.findOne({positionId:p,revision:0})
 await events.updateOne({_id:e._id},{$set:{eventHash:'0'.repeat(64)}})
 await expect(move(p,'receive','1')).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 expect((await heads.findOne({_id:p})).revision).toBe(0)
})
test('journaled head and archive writes and unique index observed',async()=>{
 const writes=[],client=mongoose.connection.getClient(),fn=e=>{if(['insert','update'].includes(e.commandName)&&String(e.command[e.commandName]).startsWith('inventory_'))writes.push(e.command.writeConcern)}
 client.on('commandStarted',fn)
 try{const {positionId:p}=await open();await move(p,'receive','1')}finally{client.off('commandStarted',fn)}
 expect(writes.length).toBeGreaterThanOrEqual(4)
 expect(writes.every(w=>w?.w===1&&w.j===true)).toBe(true)
 expect((await events.indexes()).find(i=>i.name==='position_revision_unique').unique).toBe(true)
})

test('private item and warehouse registration do not create stock or marketplace products',async()=>{
 const input=initial(),actor=aid(owner)
 const before=await mongoose.connection.db.collection('products').countDocuments()
 const item={code:input.itemCode,name:'Private textile',unit:'piece',scale:0}
 const wh={code:'WH-PRIVATE-'+(++seq),name:'Private warehouse',city:'Tangier',address:''}
 await expect(repo.registerItem(actor,item)).resolves.toEqual({...item,replayed:false})
 await expect(repo.registerWarehouse(actor,wh)).resolves.toEqual({...wh,replayed:false})
 expect(await heads.countDocuments({itemCode:item.code,ownerId:actor})).toBe(0)
 expect(await mongoose.connection.db.collection('products').countDocuments()).toBe(before)
 await expect(repo.open(actor,{...input,locationCode:wh.code,quantity:'0'})).resolves.toMatchObject({revision:0,balance:{onHand:0,reserved:0,available:0}})
})
test('unknown and foreign-only item or warehouse cannot create a position',async()=>{
 const actor=aid(owner),foreign=aid(other),input=initial({locationCode:'FOREIGN-WH-'+(++seq)})
 await repo.registerItem(foreign,{code:input.itemCode,name:'Foreign item',unit:'piece',scale:0})
 await repo.registerWarehouse(foreign,{code:input.locationCode,name:'Foreign warehouse',city:'',address:''})
 await expect(repo.open(actor,input)).rejects.toMatchObject({code:expect.stringMatching(/^(ITEM|WAREHOUSE)_NOT_REGISTERED$/)})
 await repo.registerItem(actor,{code:input.itemCode,name:'Own item',unit:'piece',scale:0})
 await expect(repo.open(actor,input)).rejects.toMatchObject({code:'WAREHOUSE_NOT_REGISTERED'})
 expect(await heads.countDocuments({ownerId:actor,itemCode:input.itemCode})).toBe(0)
 await repo.registerWarehouse(actor,{code:input.locationCode,name:'Own warehouse',city:'',address:''})
 await expect(repo.open(actor,input)).resolves.toMatchObject({revision:0})
})
test('one immutable item measurement definition applies across multiple warehouses, with independent balances',async()=>{
 const actor=aid(owner),a=initial({unit:'kg',scale:3,quantity:'10.500'}),b={...a,locationCode:'WH-MEASURE-'+(++seq),key:k(),quantity:'2.250'}
 await register(a);await repo.registerWarehouse(actor,{code:b.locationCode,name:'Second warehouse',city:'',address:''})
 const pa=await repo.open(actor,a)
 await expect(repo.open(actor,{...b,unit:'piece',scale:0,quantity:'2'})).rejects.toMatchObject({code:'ITEM_MEASUREMENT_MISMATCH'})
 await expect(repo.registerItem(actor,{code:a.itemCode,name:'Fixture '+a.itemCode,unit:'kg',scale:2})).rejects.toMatchObject({code:'REGISTRY_CONFLICT'})
 const pb=await repo.open(actor,b)
 expect(pa.positionId).not.toBe(pb.positionId)
 await move(pa.positionId,'issue','0.125')
 expect(await repo.get(actor,pa.positionId)).toMatchObject({unit:'kg',scale:3,onHand:10375})
 expect(await repo.get(actor,pb.positionId)).toMatchObject({unit:'kg',scale:3,onHand:2250})
})
test('twelve concurrent identical registry requests persist exactly one definition',async()=>{
 const actor=aid(owner),item={code:'REG-RACE-'+(++seq),name:'Concurrent private item',unit:'piece',scale:0}
 const results=await Promise.all(Array.from({length:12},()=>repo.registerItem(actor,item)))
 expect(results.filter(r=>!r.replayed)).toHaveLength(1)
 expect(results.every(r=>r.name===item.name)).toBe(true)
 expect(await mongoose.connection.db.collection('inventory_items_i1b').countDocuments({ownerId:actor,code:item.code})).toBe(1)
})
test('conflicting registration races elect one immutable definition',async()=>{
 const actor=aid(owner),wh={code:'WH-RACE-'+(++seq),name:'First',city:'',address:''}
 const r=await Promise.allSettled([repo.registerWarehouse(actor,wh),repo.registerWarehouse(actor,{...wh,name:'Second'})])
 expect(r.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(r.find(x=>x.status==='rejected').reason.code).toBe('REGISTRY_CONFLICT')
})
test('journaled registry creation survives lost acknowledgment and returns the same definition',async()=>{
 const actor=aid(owner),item={code:'REG-LOST-'+(++seq),name:'Lost acknowledgment',unit:'piece',scale:0}
 const coll=mongoose.connection.db.collection('inventory_items_i1b'),proto=Object.getPrototypeOf(coll),original=proto.insertOne
 jest.spyOn(proto,'insertOne').mockImplementationOnce(async function(...args){
  await original.apply(this,args)
  throw Object.assign(Error('lost response'),{code:'LOST'})
 })
 await expect(repo.registerItem(actor,item)).rejects.toMatchObject({code:'LOST'})
 jest.restoreAllMocks()
 await expect(repo.registerItem(actor,item)).resolves.toEqual({...item,replayed:true})
 expect(await coll.countDocuments({ownerId:actor,code:item.code})).toBe(1)
})
test('registry pagination is scoped and validates input, without exposing storage identities',async()=>{
 const actor=aid(owner),foreign=aid(other),prefix='ZZZ-PAGE-'+(++seq)+'-'
 const item={name:'Private',unit:'piece',scale:0}
 for(const suffix of ['A','C','D'])await repo.registerItem(actor,{...item,code:prefix+suffix})
 await repo.registerItem(foreign,{...item,code:prefix+'B'})
 const page=await repo.listItems(actor,prefix.slice(0,-1),2)
 expect(page.rows).toEqual(['A','C'].map(suffix=>({...item,code:prefix+suffix})))
 expect(page.next).toBe(prefix+'C')
 const second=await repo.listItems(actor,page.next,2)
 expect(second.rows).toEqual([{...item,code:prefix+'D'}]);expect(second.next).toBeNull()
 await expect(repo.listItems(actor,'',101)).rejects.toMatchObject({code:'INVALID_PAGE'})
 await expect(repo.listWarehouses(aid(staff))).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(repo.registerItem(aid(staff),{...item,code:'STAFF-X'})).rejects.toMatchObject({code:'FORBIDDEN'})
})
test('malformed codes, ambiguous text, unsupported scale and scope injection are rejected',async()=>{
 const actor=aid(owner),item={code:'REG-VALID-'+(++seq),name:'Valid',unit:'piece',scale:0}
 for(const bad of [{code:'lowercase'},{code:'A.B'},{name:'bad\u202e'},{name:' '},{unit:''}])await expect(repo.registerItem(actor,{...item,...bad})).rejects.toThrow()
 await expect(repo.registerItem(actor,{...item,scale:7})).rejects.toMatchObject({code:'INVALID_SCALE'})
 await expect(repo.registerItem(actor,{...item,ownerId:aid(other)})).rejects.toMatchObject({code:'INVALID_INPUT'})
})
test('missing or changed measurement definition fails closed before new movement',async()=>{
 const input=initial(),{positionId:p}=await open(input)
 const coll=mongoose.connection.db.collection('inventory_items_i1b')
 await coll.updateOne({ownerId:aid(owner),code:input.itemCode},{$set:{'definition.unit':'box'}})
 await expect(move(p,'receive','1')).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 expect((await heads.findOne({_id:p})).revision).toBe(0)
 await coll.updateOne({ownerId:aid(owner),code:input.itemCode},{$set:{'definition.unit':input.unit}})
 await mongoose.connection.db.collection('inventory_warehouses_i1b').deleteOne({ownerId:aid(owner),code:input.locationCode})
 await expect(repo.get(aid(owner),p)).rejects.toMatchObject({code:'WAREHOUSE_NOT_REGISTERED'})
 expect((await heads.findOne({_id:p})).revision).toBe(0)
})

async function employee(u=owner){
 const org=await Organization.findOne({ownerSupplierId:u._id})
 const n=++seq
 const account=await Supplier.create({role:'staff',name:'Stock employee '+n,email:'stock-'+n+'@example.test',password:'fixture',permissions:['manage_products','manage_rfq','all']})
 const m=await Membership.create({organizationId:org._id,userId:account._id,invitedEmail:account.email,role:'staff',status:'active',invitedBy:u._id,acceptedAt:new Date(),permissions:['manage_products','manage_rfq']})
 return {account,m,actor:aid(account)}
}
const grant=(actor,permissions,expectedRevision=0,u=owner)=>repo.setStaffGrant(aid(u),{staffId:actor,permissions,expectedRevision})
const staffMove=(actor,p,type,quantity,extra={})=>repo.move(actor,p,{type,quantity,key:k(),...extra})
test('legacy staff permissions never grant stock access; owner grants view only',async()=>{
 const {actor}=await employee(),{positionId:p}=await open()
 await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(grant(actor,['view'])).resolves.toMatchObject({revision:1,permissions:['view']})
 expect(await repo.get(actor,p)).toMatchObject({onHand:100})
 expect((await repo.history(actor,p)).rows).toHaveLength(1)
 await expect(staffMove(actor,p,'issue','1')).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(repo.audit(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(repo.setStaffGrant(actor,{staffId:actor,permissions:['receive'],expectedRevision:1})).rejects.toMatchObject({code:'FORBIDDEN'})
})
test('individual movement permissions record actual actor; replay key cannot cross actor',async()=>{
 const {actor}=await employee(),{positionId:p}=await open()
 await grant(actor,['receive'])
 const cmd={type:'receive',quantity:'5',key:k()}
 const result=await repo.move(actor,p,cmd)
 expect(result.balance.onHand).toBe(105)
 expect(await repo.move(actor,p,cmd)).toEqual({...result,replayed:true})
 await expect(repo.move(aid(owner),p,cmd)).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
 await expect(staffMove(actor,p,'issue','1')).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 expect((await repo.history(aid(owner),p)).rows[1].actorId).toBe(actor)
 expect(await repo.audit(aid(owner),p)).toMatchObject({eventCount:2,balance:{onHand:105}})
})
test('registration, issue and reconciliation are separate rights; opening and reservation owner-only',async()=>{
 const {actor}=await employee(),input=initial(),{positionId:p}=await open()
 await grant(actor,['register','issue','reconcile'])
 await expect(repo.registerItem(actor,{code:input.itemCode,name:'Staff item',unit:'piece',scale:0})).resolves.toMatchObject({replayed:false})
 await expect(repo.open(actor,input)).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(staffMove(actor,p,'reserve','5',{reservationId:'ORDER-X'})).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(staffMove(actor,p,'receive','1')).rejects.toMatchObject({code:'FORBIDDEN'})
 await staffMove(actor,p,'issue','3')
 await staffMove(actor,p,'reconcile','95')
 expect(await repo.get(aid(owner),p)).toMatchObject({onHand:95})
})
test('foreign owner cannot grant and staff cannot access foreign positions',async()=>{
 const {actor}=await employee(),{positionId:p}=await open(),foreign=await open(initial(),other)
 await expect(grant(actor,['view'],0,other)).rejects.toMatchObject({code:'FORBIDDEN'})
 await grant(actor,['view','receive'])
 await expect(repo.get(actor,foreign.positionId)).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(staffMove(actor,foreign.positionId,'receive','1')).rejects.toMatchObject({code:'NOT_FOUND'})
 expect(await repo.get(actor,p)).toMatchObject({onHand:100})
})
test('revocation and membership changes invalidate grants; delayed grant cannot overwrite revocation',async()=>{
 const {actor,m}=await employee(),{positionId:p}=await open()
 await grant(actor,['view','receive'])
 await grant(actor,[],1)
 await expect(grant(actor,['view'],1)).rejects.toMatchObject({code:'GRANT_REVISION_CONFLICT'})
 await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 await grant(actor,['view'],2)
 m.status='revoked';await m.save()
 await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 m.status='active';await m.save()
 await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 await grant(actor,['view'],3)
 expect(await repo.get(actor,p)).toMatchObject({onHand:100})
 await Supplier.updateOne({_id:actor},{$set:{isActive:false}})
 await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
})
test('concurrent grant revisions elect one winner; unknown rights and all rejected',async()=>{
 const {actor}=await employee()
 await expect(grant(actor,['all'])).rejects.toMatchObject({code:'INVALID_INVENTORY_PERMISSIONS'})
 await expect(grant(actor,['view','view'])).rejects.toMatchObject({code:'INVALID_INVENTORY_PERMISSIONS'})
 const r=await Promise.allSettled([grant(actor,['view']),grant(actor,['receive'])])
 expect(r.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(r.find(x=>x.status==='rejected').reason.code).toBe('GRANT_REVISION_CONFLICT')
})

test('owner manual authorization is mandatory, exact, scoped and single-use',async()=>{
 const {positionId:p}=await open(),otherPosition=await open(),foreign=await open(initial(),other)
 const actor=aid(owner),r='MANUAL-'+(++seq)
 await expect(move(p,'reserve','20',{reservationId:r})).rejects.toMatchObject({code:'RESERVATION_NOT_AUTHORIZED'})
 const a=await repo.authorizeReservation(actor,p,{reservationId:r,quantity:'20'})
 expect(a).toEqual({reservationId:r,positionId:p,quantity:20,replayed:false})
 expect(await repo.authorizeReservation(actor,p,{reservationId:r,quantity:'20'})).toEqual({...a,replayed:true})
 await expect(repo.authorizeReservation(actor,p,{reservationId:r,quantity:'21'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
 await expect(repo.authorizeReservation(actor,otherPosition.positionId,{reservationId:r,quantity:'20'})).rejects.toMatchObject({code:'RESERVATION_NOT_AUTHORIZED'})
 await expect(repo.authorizeReservation(actor,foreign.positionId,{reservationId:r,quantity:'20'})).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(move(p,'reserve','21',{reservationId:r})).rejects.toMatchObject({code:'RESERVATION_QUANTITY_MISMATCH'})
 await expect(move(p,'fulfill','1',{reservationId:r})).rejects.toMatchObject({code:'RESERVATION_NOT_STARTED'})
 await move(p,'reserve','20',{reservationId:r})
 await move(p,'fulfill','12',{reservationId:r})
 await move(p,'release','8',{reservationId:r})
 await expect(move(p,'reserve','20',{reservationId:r})).rejects.toMatchObject({code:'RESERVATION_ALREADY_USED'})
 expect(await repo.audit(actor,p)).toMatchObject({eventCount:4,balance:{onHand:88,reserved:0,available:88}})
})
test('accepted RFQ agreement authorizes one exact, replay-safe reservation',async()=>{
 const input=initial(),actor=aid(owner),{positionId:p}=await open(input),trade=await acceptedTrade({quantity:17})
 await expect(repo.authorizeAcceptedRFQ(actor,p,{rfqId:trade.rfqId,offerId:trade.offerId})).rejects.toMatchObject({code:'ITEM_PRODUCT_NOT_LINKED'})
 const link={itemCode:input.itemCode,productId:aid(trade.product)}
 await expect(repo.linkItemToProduct(actor,link)).resolves.toEqual({...link,unit:'piece',replayed:false})
 await expect(repo.linkItemToProduct(actor,link)).resolves.toEqual({...link,unit:'piece',replayed:true})
 const source={rfqId:trade.rfqId,offerId:trade.offerId}
 await expect(repo.authorizeAcceptedRFQ(actor,p,{...source,quantity:'999'})).rejects.toMatchObject({code:'INVALID_INPUT'})
 const authorization=await repo.authorizeAcceptedRFQ(actor,p,source)
 expect(authorization).toEqual({reservationId:'RFQ-'+trade.rfqId,positionId:p,quantity:17,replayed:false,source:'accepted_rfq'})
 await expect(repo.authorizeAcceptedRFQ(actor,p,source)).resolves.toEqual({...authorization,replayed:true})
 const otherPositionInput={...input,locationCode:'WH-SECOND-'+(++seq),key:k()}
 await register(otherPositionInput)
 const otherPosition=await repo.open(actor,otherPositionInput)
 await expect(repo.authorizeAcceptedRFQ(actor,otherPosition.positionId,source)).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
 await expect(move(p,'reserve','16',{reservationId:authorization.reservationId})).rejects.toMatchObject({code:'RESERVATION_QUANTITY_MISMATCH'})
 await move(p,'reserve','17',{reservationId:authorization.reservationId})
 await expect(move(p,'reserve','17',{reservationId:authorization.reservationId})).rejects.toMatchObject({code:'RESERVATION_ALREADY_USED'})
 await move(p,'fulfill','10',{reservationId:authorization.reservationId})
 await move(p,'release','7',{reservationId:authorization.reservationId})
 expect(await repo.audit(actor,p)).toMatchObject({eventCount:4,balance:{onHand:90,reserved:0,available:90}})
})
test('item product link requires the owner and matching immutable measurement',async()=>{
 const input=initial(),actor=aid(owner)
 await register(input)
 const matching=await Product.create({name:'Link target',supplierId:owner._id,unit:'piece'})
 const wrongUnit=await Product.create({name:'Wrong unit',supplierId:owner._id,unit:'box'})
 const foreign=await Product.create({name:'Foreign product',supplierId:other._id,unit:'piece'})
 await expect(repo.linkItemToProduct(actor,{itemCode:input.itemCode,productId:aid(wrongUnit)})).rejects.toMatchObject({code:'ITEM_MEASUREMENT_MISMATCH'})
 await expect(repo.linkItemToProduct(actor,{itemCode:input.itemCode,productId:aid(foreign)})).rejects.toMatchObject({code:'PRODUCT_NOT_FOUND'})
 await expect(repo.linkItemToProduct(actor,{itemCode:'UNREGISTERED',productId:aid(matching)})).rejects.toMatchObject({code:'ITEM_NOT_REGISTERED'})
 await expect(repo.linkItemToProduct(aid(staff),{itemCode:input.itemCode,productId:aid(matching)})).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(repo.linkItemToProduct(actor,{itemCode:input.itemCode,productId:aid(matching)})).resolves.toMatchObject({productId:aid(matching),replayed:false})
 await expect(repo.linkItemToProduct(actor,{itemCode:input.itemCode,productId:aid(matching)})).resolves.toMatchObject({productId:aid(matching),replayed:true})
 const otherProduct=await Product.create({name:'Second target',supplierId:owner._id,unit:'piece'})
 await expect(repo.linkItemToProduct(actor,{itemCode:input.itemCode,productId:aid(otherProduct)})).rejects.toMatchObject({code:'ITEM_PRODUCT_CONFLICT'})
})
test('accepted RFQ must match the item link and remain fully verified',async()=>{
 const input=initial(),actor=aid(owner),{positionId:p}=await open(input),trade=await acceptedTrade()
 const linkedProduct=await Product.create({name:'Different product',supplierId:owner._id,unit:'piece'})
 await repo.linkItemToProduct(actor,{itemCode:input.itemCode,productId:aid(linkedProduct)})
 await expect(repo.authorizeAcceptedRFQ(actor,p,{rfqId:trade.rfqId,offerId:trade.offerId})).rejects.toMatchObject({code:'RFQ_PRODUCT_MISMATCH'})
 const secondInput=initial(),{positionId:p2}=await open(secondInput)
 await repo.linkItemToProduct(actor,{itemCode:secondInput.itemCode,productId:aid(trade.product)})
 await QuoteRequest.updateOne({_id:trade.rfqId},{$set:{'decision.agreement.quantity':18}})
 await expect(repo.authorizeAcceptedRFQ(actor,p2,{rfqId:trade.rfqId,offerId:trade.offerId})).rejects.toMatchObject({status:409})
 expect(await mongoose.connection.db.collection('inventory_reservation_authorizations_i1c').countDocuments({reservationId:'RFQ-'+trade.rfqId})).toBe(0)
})
test('concurrent different keys cannot reserve the same authorization twice',async()=>{
 const {positionId:p}=await open(),r='RACE-'+(++seq)
 await repo.authorizeReservation(aid(owner),p,{reservationId:r,quantity:'30'})
 const results=await Promise.allSettled(Array.from({length:8},()=>move(p,'reserve','30',{reservationId:r})))
 expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(results.filter(x=>x.status==='rejected').every(x=>x.reason.code==='RESERVATION_ALREADY_USED')).toBe(true)
 expect(await repo.audit(aid(owner),p)).toMatchObject({eventCount:2,balance:{onHand:100,reserved:30,available:70}})
})
test('staff cannot authorize reservations, and foreign company cannot reuse an authorization',async()=>{
 const {actor}=await employee(),{positionId:p}=await open(),foreign=await open(initial(),other),r='SCOPE-'+(++seq)
 await grant(actor,['view','register','receive','issue','reconcile'])
 await expect(repo.authorizeReservation(actor,p,{reservationId:r,quantity:'20'})).rejects.toMatchObject({code:'FORBIDDEN'})
 await repo.authorizeReservation(aid(owner),p,{reservationId:r,quantity:'20'})
 await expect(repo.move(aid(other),foreign.positionId,{type:'reserve',reservationId:r,quantity:'20',key:k()})).rejects.toMatchObject({code:'RESERVATION_NOT_AUTHORIZED'})
 expect(await repo.get(aid(other),foreign.positionId)).toMatchObject({reserved:0})
})
test('authorization registration retries after durable response loss; damaged definition is rejected',async()=>{
 const {positionId:p}=await open(),r='LOST-AUTH-'+(++seq),actor=aid(owner)
 const coll=mongoose.connection.db.collection('inventory_reservation_authorizations_i1c'),proto=Object.getPrototypeOf(coll),original=proto.insertOne
 jest.spyOn(proto,'insertOne').mockImplementation(async function(...args){
  const a=await original.apply(this,args)
  if(this.collectionName==='inventory_reservation_authorizations_i1c'){jest.restoreAllMocks();throw Object.assign(Error('lost'),{code:'LOST'})}
  return a
 })
 await expect(repo.authorizeReservation(actor,p,{reservationId:r,quantity:'20'})).rejects.toMatchObject({code:'LOST'})
 expect(await repo.authorizeReservation(actor,p,{reservationId:r,quantity:'20'})).toMatchObject({replayed:true})
 await move(p,'reserve','20',{reservationId:r})
 await coll.updateOne({positionId:p,reservationId:r},{$set:{quantity:50}})
 await expect(move(p,'release','1',{reservationId:r})).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 await expect(repo.audit(actor,p)).rejects.toMatchObject({code:'CORRUPT_LEDGER'})
 expect((await heads.findOne({_id:p})).revision).toBe(1)
})

test('membership change is serialized with admitted inventory work on the membership document',async()=>{
 const {actor,m}=await employee(),{positionId:p}=await open()
 await grant(actor,['view'])
 let signal,unblock
 const arrived=new Promise(resolve=>{signal=resolve}),held=new Promise(resolve=>{unblock=resolve})
 const proto=Object.getPrototypeOf(heads),original=proto.findOne
 jest.spyOn(proto,'findOne').mockImplementation(async function(...args){
  if(this.collectionName==='inventory_heads_i1b'){signal();await held}
  return original.apply(this,args)
 })
 const operation=repo.get(actor,p)
 try{
  await arrived
  const membershipRow=await Membership.collection.findOne({_id:m._id})
  const grantRow=await grants.findOne({userId:actor})
  expect(membershipRow.inventoryAdmissions).toHaveLength(1)
  expect(membershipRow.inventoryAdmissions[0]).toMatchObject({actorId:actor,right:'view',runtimeGeneration:RUNTIME_GENERATION})
  expect(grantRow.activeAdmissions).toHaveLength(1)
  expect(grantRow.activeAdmissions[0]).toMatchObject({actorId:actor,right:'view',runtimeGeneration:RUNTIME_GENERATION})
  await expect(updateMembershipWhenIdle(Membership,m,{status:'revoked'})).rejects.toMatchObject({code:'STAFF_INVENTORY_BUSY',status:409})
  unblock()
  await expect(operation).resolves.toMatchObject({onHand:100})
  jest.restoreAllMocks()
  const current=await Membership.findById(m._id)
  const revoked=await updateMembershipWhenIdle(Membership,current,{status:'revoked'})
  expect(revoked.status).toBe('revoked')
  expect(revoked.toJSON()).not.toHaveProperty('inventoryAdmissions')
  await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
 }finally{
  unblock()
  jest.restoreAllMocks()
 }
})
test('staff grant history is durable, hash-chained and readable by the company owner',async()=>{
 const {actor}=await employee()
 await grant(actor,['view'])
 expect(await repo.getStaffGrant(aid(owner),actor)).toMatchObject({staffId:actor,permissions:['view'],revision:1,pending:false,activeOperations:0})
 await grant(actor,[],1)
 const first=await repo.listStaffGrantAudit(aid(owner),actor,-1,1)
 expect(first.rows).toHaveLength(1)
 expect(first.rows[0]).toMatchObject({revision:1,actorId:aid(owner),action:'grant',beforePermissions:[],permissions:['view'],status:'applied'})
 expect(first.next).toBe(1)
 const second=await repo.listStaffGrantAudit(aid(owner),actor,first.next,1)
 expect(second.rows[0]).toMatchObject({revision:2,actorId:aid(owner),action:'revoke',beforePermissions:['view'],permissions:[],status:'applied'})
 expect(second.next).toBeNull()
 expect(await repo.getStaffGrant(aid(owner),actor)).toMatchObject({permissions:[],revision:2,pending:false,activeOperations:0})
 await accessEvents.updateOne({userId:actor,revision:1},{$set:{permissions:['receive']}})
 await expect(repo.listStaffGrantAudit(aid(owner),actor)).rejects.toMatchObject({code:'CORRUPT_GRANT_AUDIT'})
})
test('revocation freezes new staff work, waits for admitted work, and resumes a pending drain',async()=>{
 const {actor}=await employee(),{positionId:p}=await open()
 await grant(actor,['receive'])
 let signal,unblock
 const arrived=new Promise(resolve=>{signal=resolve})
 const held=new Promise(resolve=>{unblock=resolve})
 const proto=Object.getPrototypeOf(heads),original=proto.updateOne
 jest.spyOn(proto,'updateOne').mockImplementation(async function(...args){
  if(this.collectionName==='inventory_heads_i1b'&&args[1]?.$inc?.revision===1){signal();await held}
  return original.apply(this,args)
 })
 const operation=repo.move(actor,p,{type:'receive',quantity:'5',key:k()})
 try{
  await arrived
  const revoke=repo.setStaffGrant(aid(owner),{staffId:actor,permissions:[],expectedRevision:1})
  let frozen=false
  for(let i=0;i<100;i++){
   const current=await grants.findOne({userId:actor})
   if(current?.gate==='closing'){frozen=true;break}
   await new Promise(resolve=>setTimeout(resolve,5))
  }
  expect(frozen).toBe(true)
  await expect(repo.move(actor,p,{type:'receive',quantity:'1',key:k()})).rejects.toMatchObject({code:'GRANT_CHANGE_PENDING'})
  const pending=await revoke
  expect(pending).toMatchObject({pending:true,pendingRevision:2,activeOperations:1})
  expect(await repo.getStaffGrant(aid(owner),actor)).toMatchObject({pending:true,activeOperations:1,pendingChange:{revision:2,permissions:[],status:'draining'}})
  unblock()
  expect(await operation).toMatchObject({balance:{onHand:105}})
  expect(await repo.setStaffGrant(aid(owner),{staffId:actor,permissions:[],expectedRevision:1})).toMatchObject({revision:2,pending:false})
  expect(await repo.getStaffGrant(aid(owner),actor)).toMatchObject({permissions:[],revision:2,pending:false,activeOperations:0})
  await expect(repo.get(actor,p)).rejects.toMatchObject({code:'FORBIDDEN'})
  expect((await repo.history(aid(owner),p)).rows[1].actorId).toBe(actor)
 }finally{
  unblock()
  jest.restoreAllMocks()
 }
})
test('grant acknowledgement loss is recoverable from the durable audit intent',async()=>{
 const {actor}=await employee()
 await grant(actor,['view'])
 const proto=Object.getPrototypeOf(grants),original=proto.updateOne
 jest.spyOn(proto,'updateOne').mockImplementation(async function(...args){
  const result=await original.apply(this,args)
  if(this.collectionName==='inventory_staff_grants_i1c'&&args[1]?.$set?.lastAuditId){
   jest.restoreAllMocks()
   throw Object.assign(Error('lost grant response'),{code:'LOST'})
  }
  return result
 })
 await expect(grant(actor,['receive','view'],1)).rejects.toMatchObject({code:'LOST'})
 expect(await repo.getStaffGrant(aid(owner),actor)).toMatchObject({permissions:['receive','view'],revision:2,pending:true,pendingChange:{revision:2,status:'draining'}})
 jest.restoreAllMocks()
 await expect(grant(actor,['receive','view'],1)).resolves.toMatchObject({revision:2,replayed:true,pending:false})
 expect(await repo.getStaffGrant(aid(owner),actor)).toMatchObject({permissions:['receive','view'],revision:2,pending:false})
 expect(await repo.listStaffGrantAudit(aid(owner),actor)).toMatchObject({rows:[{revision:1,status:'applied'},{revision:2,status:'applied'}]})
})
