'use strict'

// I1A: isolated owner-only storage adapter. Not mounted in the application.
// All mutations for one position use a single MongoDB document and a revision CAS.
const {createHash,randomUUID}=require('node:crypto')
const {parseQuantity,stockBalance,transitionStock}=require('../utils/inventoryQuantities')
const LIMIT=256
const writeConcern={w:1,j:true,wtimeout:10000}
const types=['receive','issue','reserve','release','fulfill','reconcile']
const reservationTypes=['reserve','release','fulfill']
function fail(code){throw Object.assign(new Error(code),{code})}
function id(v){if(typeof v!=='string'||!/^[a-f0-9]{24}$/.test(v))fail('INVALID_ID');return v}
function code(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(v))fail('INVALID_CODE');return v}
function key(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{16,80}$/.test(v))fail('INVALID_KEY');return v}
function shape(v,fields){if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==fields.length||!fields.every(k=>Object.hasOwn(v,k)))fail('INVALID_INPUT')}
function unit(v){if(typeof v!=='string'||v.length<1||v.length>32||v!==v.trim()||/[\x00-\x1f\x7f]/.test(v))fail('INVALID_UNIT');return v}
function hash(v){return createHash('sha256').update(JSON.stringify(v)).digest('hex')}
function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function ensure(v){if(!v)fail('CORRUPT_LEDGER')}
function validQty(v){return Number.isSafeInteger(v)&&v>=0}
function view(d){return {positionId:d._id,itemCode:d.itemCode,locationCode:d.locationCode,unit:d.unit,scale:d.scale,revision:d.revision,...stockBalance(d.onHand,d.reserved)}}
function receipt(d,e,replayed){return {positionId:d._id,revision:e.revision,balance:e.after,replayed}}
function verify(d){
 try{
  ensure(d.version===1&&typeof d._id==='string'&&d._id===hash([d.ownerId,d.organizationId,d.itemCode,d.locationCode]))
  id(d.ownerId);id(d.organizationId);code(d.itemCode);code(d.locationCode);unit(d.unit)
  ensure(Number.isInteger(d.scale)&&d.scale>=0&&d.scale<=6&&Array.isArray(d.events)&&d.events.length>0&&d.events.length<=LIMIT&&d.revision===d.events.length-1)
  let balance=stockBalance(0,0);const reservations=new Map(),keys=new Set()
  for(let i=0;i<d.events.length;i++){
   const e=d.events[i],c=e.command
   ensure(e.revision===i&&e.actorId===d.ownerId&&typeof e.at==='string'&&Number.isFinite(Date.parse(e.at)))
   key(e.key);ensure(!keys.has(e.key));keys.add(e.key)
   ensure(c&&validQty(c.quantity)&&same(e.before,balance))
   if(i===0){ensure(c.type==='opening'&&Object.keys(c).length===2);balance=stockBalance(c.quantity,0)}
   else{
    ensure(types.includes(c.type))
    const scoped=reservationTypes.includes(c.type)
    ensure(Object.keys(c).length===(scoped?3:2))
    let result
    if(scoped){code(c.reservationId);result=transitionStock(balance,{type:c.type,quantity:c.quantity,reservationRemaining:reservations.get(c.reservationId)||0});reservations.set(c.reservationId,result.reservationRemaining)}
    else result=transitionStock(balance,c)
    balance=result.after
   }
   ensure(same(e.after,balance))
  }
  ensure(d.onHand===balance.onHand&&d.reserved===balance.reserved)
  ensure([...reservations.values()].reduce((a,b)=>a+b,0)===balance.reserved)
  return reservations
 }catch(e){if(e.code==='CORRUPT_LEDGER')throw e;fail('CORRUPT_LEDGER')}
}
function createInventoryPositionRepository({connection,Supplier,Organization}){
 if(!connection?.db||Supplier?.db!==connection||Organization?.db!==connection)fail('INVALID_CONNECTION')
 const collection=connection.db.collection('inventory_positions_i1a')
 async function scope(actorId){
  actorId=id(actorId)
  const account=await Supplier.findOne({_id:actorId,role:'supplier',isActive:{$ne:false}}).select('_id').lean()
  if(!account)fail('FORBIDDEN')
  const organization=await Organization.findOne({ownerSupplierId:actorId}).select('_id').lean()
  if(!organization)fail('ORGANIZATION_REQUIRED')
  return {ownerId:actorId,organizationId:String(organization._id)}
 }
 function filter(s,positionId){if(typeof positionId!=='string'||!/^[a-f0-9]{64}$/.test(positionId))fail('INVALID_POSITION');return {...s,_id:positionId}}
 async function load(s,positionId){const d=await collection.findOne(filter(s,positionId));if(!d)fail('NOT_FOUND');verify(d);return d}
 async function replay(s,d,e,command){
  if(!same(e.command,command))fail('IDEMPOTENCY_CONFLICT')
  // A real journaled write, not a no-op read, fences a previous ambiguous write.
  const ack=await collection.updateOne(filter(s,d._id),{$set:{replayFence:randomUUID()}},{writeConcern})
  if(ack.matchedCount!==1)fail('NOT_FOUND')
  return receipt(d,e,true)
 }
 async function open(actorId,input){
  const s=await scope(actorId)
  shape(input,['itemCode','locationCode','unit','scale','quantity','key'])
  const itemCode=code(input.itemCode),locationCode=code(input.locationCode),u=unit(input.unit),scale=input.scale,k=key(input.key)
  const quantity=parseQuantity(input.quantity,scale),command={type:'opening',quantity}
  const _id=hash([s.ownerId,s.organizationId,itemCode,locationCode])
  const after=stockBalance(quantity,0),event={revision:0,key:k,actorId:s.ownerId,at:new Date().toISOString(),command,before:stockBalance(0,0),after}
  const d={_id,...s,version:1,itemCode,locationCode,unit:u,scale,revision:0,onHand:quantity,reserved:0,events:[event]}
  try{await collection.insertOne(d,{writeConcern});return receipt(d,event,false)}
  catch(e){if(e.code!==11000)throw e}
  const existing=await load(s,_id)
  if(existing.events[0].key!==k)fail('POSITION_EXISTS')
  if(existing.unit!==u||existing.scale!==scale)fail('IDEMPOTENCY_CONFLICT')
  return replay(s,existing,existing.events[0],command)
 }
 async function get(actorId,positionId){return view(await load(await scope(actorId),positionId))}
 async function history(actorId,positionId){const d=await load(await scope(actorId),positionId);return d.events.map(({revision,actorId,at,command,before,after})=>({revision,actorId,at,command,before,after}))}
 async function move(actorId,positionId,input){
  const s=await scope(actorId)
  if(!input||!types.includes(input.type))fail('INVALID_COMMAND')
  const scoped=reservationTypes.includes(input.type)
  shape(input,scoped?['type','quantity','key','reservationId']:['type','quantity','key'])
  const k=key(input.key)
  for(let attempt=0;attempt<32;attempt++){
   const d=await load(s,positionId),reservations=verify(d)
   const quantity=parseQuantity(input.quantity,d.scale)
   const command={type:input.type,quantity,...(scoped?{reservationId:code(input.reservationId)}:{})}
   const prior=d.events.find(e=>e.key===k)
   if(prior)return replay(s,d,prior,command)
   if(d.events.length>=LIMIT)fail('LEDGER_CAPACITY')
   const t=transitionStock(d,{type:command.type,quantity,...(scoped?{reservationRemaining:reservations.get(command.reservationId)||0}:{})})
   const event={revision:d.revision+1,key:k,actorId:s.ownerId,at:new Date().toISOString(),command,before:t.before,after:t.after}
   const ack=await collection.updateOne({...filter(s,d._id),revision:d.revision},{$set:{onHand:t.after.onHand,reserved:t.after.reserved},$inc:{revision:1},$push:{events:event}},{writeConcern})
   if(ack.matchedCount===1)return receipt(d,event,false)
  }
  fail('RETRY_CONTENTION')
 }
 return {open,get,history,move}
}
module.exports={createInventoryPositionRepository,LIMIT}
