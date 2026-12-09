'use strict'

// I1B.1 experimental, isolated repository. No app import or migration.
// A bounded head carries the last committed event. Its archive must be
// journaled before any later CAS can replace it. Helpers may race safely.
const {createHash,randomUUID}=require('node:crypto')
const Product=require('../models/Product')
const QuoteRequest=require('../models/QuoteRequest')
const {resolve:resolveTrade}=require('./tradeConfirmation')
const {agreementHash}=require('./commercialAgreement')
const {parseQuantity,stockBalance,transitionStock}=require('../utils/inventoryQuantities')
const {createInventoryRegistry}=require('./inventoryRegistry')
const {createInventoryAccess}=require('./inventoryAccess')
const WC={w:1,j:true,wtimeout:10000}
const TYPES=['receive','issue','reserve','release','fulfill','reconcile']
const SCOPED=['reserve','release','fulfill']
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function fail(code){throw Object.assign(new Error(code),{code})}
function check(ok){if(!ok)fail('CORRUPT_LEDGER')}
function token(v,pattern,err){if(typeof v!=='string'||!pattern.test(v))fail(err);return v}
const id=v=>token(v,/^[a-f0-9]{24}$/,'INVALID_ID')
const code=v=>token(v,/^[A-Za-z0-9_-]{1,64}$/,'INVALID_CODE')
const key=v=>token(v,/^[A-Za-z0-9_-]{16,80}$/,'INVALID_KEY')
const digest=v=>token(v,/^[a-f0-9]{64}$/,'INVALID_DIGEST')
function shape(v,fields){if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==fields.length||!fields.every(k=>Object.hasOwn(v,k)))fail('INVALID_INPUT')}
function unit(v){if(typeof v!=='string'||v.length<1||v.length>32||v!==v.trim()||/[\x00-\x1f\x7f]/.test(v))fail('INVALID_UNIT');return v}
const receiptId=(p,k)=>hash([p,k])
const eventPayload=e=>[e.positionId,e.ownerId,e.organizationId,e.revision,e.key,e.actorId,e.at,e.command,e.before,e.after,e.remaining,e.previousHash]
function makeEvent(s,actorId,p,revision,k,command,before,after,remaining,previousHash){
 const e={_id:receiptId(p,k),positionId:p,...s,revision,key:k,actorId,at:new Date().toISOString(),command,before,after,remaining,previousHash}
 return {...e,eventHash:hash(eventPayload(e))}
}
function verifyEvent(e,h){
 try{
  check(e&&e.positionId===h._id&&e.ownerId===h.ownerId&&e.organizationId===h.organizationId&&id(e.actorId)===e.actorId)
  check(e._id===receiptId(h._id,key(e.key))&&Number.isSafeInteger(e.revision)&&e.revision>=0&&Number.isFinite(Date.parse(e.at)))
  check(digest(e.eventHash)===hash(eventPayload(e)))
  check(same(e.before,stockBalance(e.before.onHand,e.before.reserved))&&same(e.after,stockBalance(e.after.onHand,e.after.reserved)))
  const c=e.command,scoped=SCOPED.includes(c.type)
  check(Number.isSafeInteger(c.quantity)&&c.quantity>=0)
  if(e.revision===0){check(c.type==='opening'&&Object.keys(c).length===2&&e.previousHash===null&&e.remaining===null&&same(e.before,stockBalance(0,0))&&same(e.after,stockBalance(c.quantity,0)))}
  else{
   digest(e.previousHash);check(TYPES.includes(c.type)&&Object.keys(c).length===(scoped?3:2))
   if(scoped){code(c.reservationId);check(Number.isSafeInteger(e.remaining)&&e.remaining>=0&&e.remaining<=e.after.reserved)}
   else check(e.remaining===null)
  }
 }catch(err){if(err.code==='CORRUPT_LEDGER')throw err;fail('CORRUPT_LEDGER')}
}
function verifyHead(h){
 try{
  check(h.version===2&&h._id===hash([id(h.ownerId),id(h.organizationId),code(h.itemCode),code(h.locationCode)]))
  unit(h.unit);check(Number.isInteger(h.scale)&&h.scale>=0&&h.scale<=6)
  verifyEvent(h.last,h)
  check(h.revision===h.last.revision&&h.onHand===h.last.after.onHand&&h.reserved===h.last.after.reserved)
 }catch(err){if(err.code==='CORRUPT_LEDGER')throw err;fail('CORRUPT_LEDGER')}
}
const result=(h,e,replayed)=>({positionId:h._id,revision:e.revision,balance:e.after,replayed})
async function createInventoryLedgerRepository({connection,Supplier,Organization,Membership,runtimeGeneration=process.env.PILOT_RUNTIME_GENERATION||(process.env.NODE_ENV==='production'?null:randomUUID())}){
 if(typeof runtimeGeneration!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(runtimeGeneration))fail('INVENTORY_RUNTIME_GENERATION_REQUIRED')
 const access=createInventoryAccess({connection,Supplier,Organization,Membership,runtimeGeneration})
 await access.init()
 const {scope,check:checkAccess}=access
 const heads=connection.db.collection('inventory_heads_i1b')
 const events=connection.db.collection('inventory_events_i1b')
 const registry=createInventoryRegistry(connection)
 const authorizations=connection.db.collection('inventory_reservation_authorizations_i1c')
 const itemProductLinks=connection.db.collection('inventory_item_product_links_i1c')
 await registry.init()
 await itemProductLinks.createIndex({ownerId:1,organizationId:1,itemCode:1},{unique:true,name:'inventory_item_product_unique',writeConcern:WC})
 // _id is the permanent idempotency identity. Unique revision prevents forks.
 await events.createIndex({positionId:1,revision:1},{unique:true,name:'position_revision_unique',writeConcern:WC})
 await events.createIndex({positionId:1,'command.reservationId':1,revision:-1},{name:'position_reservation_history',writeConcern:WC})
 const filter=(s,p)=>({...s,_id:digest(p)})
 const authorizationId=(s,r)=>hash([s.ownerId,s.organizationId,r])
 const authorizationPayload=a=>{
  const base=[a._id,a.ownerId,a.organizationId,a.positionId,a.reservationId,a.quantity,a.source,a.actorId,a.createdAt]
  return a.version===1?base:[...base,a.sourceRef]
 }
 const itemProductLinkId=(s,itemCode)=>hash([s.ownerId,s.organizationId,'item_product',itemCode])
 const itemProductLinkPayload=l=>[l._id,l.ownerId,l.organizationId,l.itemCode,l.productId,l.unit,l.actorId,l.createdAt]
 function verifyItemProductLink(link,s,itemCode){
  try{
   if(!link||link.version!==1||link._id!==itemProductLinkId(s,itemCode)||link.ownerId!==s.ownerId||link.organizationId!==s.organizationId||link.itemCode!==itemCode)fail('CORRUPT_REGISTRY')
   id(link.productId);id(link.actorId);unit(link.unit)
   if(!Number.isFinite(Date.parse(link.createdAt))||link.definitionHash!==hash(itemProductLinkPayload(link)))fail('CORRUPT_REGISTRY')
   return link
  }catch{fail('CORRUPT_REGISTRY')}
 }
 async function itemProductLink(s,itemCode){
  const link=await itemProductLinks.findOne({...s,_id:itemProductLinkId(s,itemCode)})
  if(!link)fail('ITEM_PRODUCT_NOT_LINKED')
  return verifyItemProductLink(link,s,itemCode)
 }
 async function authorization(s,h,r){
  const a=await authorizations.findOne({...s,_id:authorizationId(s,r)})
  if(!a||a.positionId!==h._id)fail('RESERVATION_NOT_AUTHORIZED')
  const baseValid=a.reservationId===r&&a.actorId===s.ownerId&&Number.isSafeInteger(a.quantity)&&a.quantity>0&&Number.isFinite(Date.parse(a.createdAt))&&a.definitionHash===hash(authorizationPayload(a))
  if(a.version===1)check(baseValid&&a.source==='owner_manual')
  else if(a.version===2){
   const ref=a.sourceRef,refKeys=['kind','rfqId','offerId','decisionId','agreementHash','productId']
   check(baseValid&&a.source==='accepted_rfq'&&ref&&Object.getPrototypeOf(ref)===Object.prototype&&Object.keys(ref).length===refKeys.length&&refKeys.every(k=>Object.hasOwn(ref,k)))
   check(ref.kind==='rfq'&&typeof ref.rfqId==='string'&&/^[a-f0-9]{24}$/.test(ref.rfqId)&&
    typeof ref.offerId==='string'&&/^[a-f0-9]{24}$/.test(ref.offerId)&&typeof ref.decisionId==='string'&&/^[a-f0-9]{24}$/.test(ref.decisionId)&&
    typeof ref.productId==='string'&&/^[a-f0-9]{24}$/.test(ref.productId)&&typeof ref.agreementHash==='string'&&/^[a-f0-9]{64}$/.test(ref.agreementHash)&&r==='RFQ-'+ref.rfqId)
   const link=await itemProductLink(s,h.itemCode)
   check(link.productId===ref.productId&&link.unit===h.unit)
  }else check(false)
  return a
 }
 async function authorizeReservation(actorId,p,input){
  const s=await scope(actorId)
  shape(input,['reservationId','quantity'])
  const r=code(input.reservationId),h=await load(s,p),q=parseQuantity(input.quantity,h.scale)
  if(!q)fail('INVALID_QUANTITY')
  const a={_id:authorizationId(s,r),...s,version:1,positionId:p,reservationId:r,quantity:q,source:'owner_manual',actorId,createdAt:new Date().toISOString()}
  a.definitionHash=hash(authorizationPayload(a))
  await access.check(actorId,'owner',s)
  try{await authorizations.insertOne(a,{writeConcern:WC});return {reservationId:r,positionId:p,quantity:q,replayed:false}}
  catch(e){if(e.code!==11000)throw e}
  const prior=await authorization(s,h,r)
  if(prior.quantity!==q)fail('IDEMPOTENCY_CONFLICT')
  const ack=await authorizations.updateOne({...s,_id:a._id,definitionHash:prior.definitionHash},{$set:{replayFence:randomUUID()}},{writeConcern:WC})
  if(ack.matchedCount!==1)fail('CORRUPT_LEDGER')
  return {reservationId:r,positionId:p,quantity:q,replayed:true}
 }
 async function linkItemToProduct(actorId,input){
  const s=await scope(actorId)
  shape(input,['itemCode','productId'])
  const itemCode=code(input.itemCode),productId=id(input.productId)
  await checkAccess(actorId,'owner',s)
  const item=await registry.get(s,'item',itemCode)
  const product=await Product.findOne({_id:productId,supplierId:s.ownerId}).select('_id unit').lean()
  if(!product)fail('PRODUCT_NOT_FOUND')
  const productUnit=unit(product.unit)
  if(item.unit!==productUnit)fail('ITEM_MEASUREMENT_MISMATCH')
  const link={_id:itemProductLinkId(s,itemCode),...s,version:1,itemCode,productId,unit:productUnit,actorId,createdAt:new Date().toISOString()}
  link.definitionHash=hash(itemProductLinkPayload(link))
  try{
   await itemProductLinks.insertOne(link,{writeConcern:WC})
   return {itemCode,productId,unit:productUnit,replayed:false}
  }catch(err){if(err.code!==11000)throw err}
  const prior=await itemProductLink(s,itemCode)
  if(prior.productId!==productId||prior.unit!==productUnit)fail('ITEM_PRODUCT_CONFLICT')
  const ack=await itemProductLinks.updateOne({...s,_id:link._id,definitionHash:prior.definitionHash},{$set:{replayFence:randomUUID()}},{writeConcern:WC})
  if(ack.matchedCount!==1)fail('CORRUPT_REGISTRY')
  return {itemCode,productId,unit:productUnit,replayed:true}
 }
 async function authorizeAcceptedRFQ(actorId,p,input){
  const s=await scope(actorId)
  shape(input,['rfqId','offerId'])
  const rfqId=id(input.rfqId),offerId=id(input.offerId),h=await load(s,p)
  await checkAccess(actorId,'owner',s)
  const link=await itemProductLink(s,h.itemCode)
  if(link.unit!==h.unit)fail('ITEM_MEASUREMENT_MISMATCH')
  const trade=await resolveTrade('rfq',rfqId,offerId,{role:'supplier',id:actorId})
  const identity=trade.identity
  if(String(identity.supplierId)!==s.ownerId)fail('RFQ_SUPPLIER_MISMATCH')
  if(String(identity.productId)!==link.productId)fail('RFQ_PRODUCT_MISMATCH')
  const rfq=await QuoteRequest.findOne({_id:rfqId,supplierId:s.ownerId,productId:link.productId}).select('_id supplierId productId quantity status currentOfferId decision').lean()
  const decision=rfq?.decision,agreement=decision?.agreement
  if(!rfq||rfq.status!=='accepted'||decision?.version!==1||decision.phase!=='completed'||decision.action!=='accept'||
    String(rfq.currentOfferId)!==offerId||String(decision.offerId)!==offerId||String(decision.id)!==String(identity.decisionId)||
    String(decision.agreementHash)!==String(identity.decisionHash)||agreementHash(agreement)!==identity.decisionHash||
    String(agreement?.product?.id)!==link.productId||agreement?.unit!==link.unit||agreement?.product?.unit!==link.unit||
    agreement?.offerId!==offerId||agreement?.quantity!==rfq.quantity||!Number.isSafeInteger(agreement?.quantity)||agreement.quantity<1){
   fail('RFQ_AGREEMENT_MISMATCH')
  }
  const quantity=parseQuantity(String(agreement.quantity),h.scale)
  if(!quantity)fail('INVALID_QUANTITY')
  const reservationId='RFQ-'+rfqId
  const sourceRef={kind:'rfq',rfqId,offerId,decisionId:String(identity.decisionId),agreementHash:identity.decisionHash,productId:link.productId}
  const existing=await authorizations.findOne({...s,_id:authorizationId(s,reservationId)})
  if(existing){
   if(existing.positionId!==h._id)fail('IDEMPOTENCY_CONFLICT')
   const prior=await authorization(s,h,reservationId)
   if(prior.quantity!==quantity||!same(prior.sourceRef,sourceRef))fail('IDEMPOTENCY_CONFLICT')
   await checkAccess(actorId,'owner',s)
   const ack=await authorizations.updateOne({...s,_id:prior._id,definitionHash:prior.definitionHash},{$set:{replayFence:randomUUID()}},{writeConcern:WC})
   if(ack.matchedCount!==1)fail('CORRUPT_LEDGER')
   return {reservationId,positionId:h._id,quantity,replayed:true,source:'accepted_rfq'}
  }
  const a={_id:authorizationId(s,reservationId),...s,version:2,positionId:h._id,reservationId,quantity,source:'accepted_rfq',sourceRef,actorId,createdAt:new Date().toISOString()}
  a.definitionHash=hash(authorizationPayload(a))
  await checkAccess(actorId,'owner',s)
  try{
   await authorizations.insertOne(a,{writeConcern:WC})
   return {reservationId,positionId:h._id,quantity,replayed:false,source:'accepted_rfq'}
  }catch(err){if(err.code!==11000)throw err}
  const prior=await authorizations.findOne({...s,_id:a._id})
  if(!prior||prior.positionId!==h._id)fail('IDEMPOTENCY_CONFLICT')
  const verified=await authorization(s,h,reservationId)
  if(verified.quantity!==quantity||!same(verified.sourceRef,sourceRef))fail('IDEMPOTENCY_CONFLICT')
  const ack=await authorizations.updateOne({...s,_id:a._id,definitionHash:verified.definitionHash},{$set:{replayFence:randomUUID()}},{writeConcern:WC})
  if(ack.matchedCount!==1)fail('CORRUPT_LEDGER')
  return {reservationId,positionId:h._id,quantity,replayed:true,source:'accepted_rfq'}
 }
 const eventFilter=h=>({positionId:h._id,ownerId:h.ownerId,organizationId:h.organizationId})
 async function fence(h){
  const ack=await heads.updateOne(filter(hScope(h),h._id),{$set:{replayFence:randomUUID()}},{writeConcern:WC})
  if(ack.matchedCount!==1)fail('NOT_FOUND')
 }
 const hScope=h=>({ownerId:h.ownerId,organizationId:h.organizationId})
 async function archive(h){
  verifyHead(h)
  try{await events.insertOne(h.last,{writeConcern:WC})}
  catch(err){
   if(err.code!==11000)throw err
   const existing=await events.findOne({...eventFilter(h),_id:h.last._id})
   // A revision collision with a different receipt is corruption, not success.
   check(existing&&same(existing,h.last))
   await fence(h)
  }
 }
 async function load(s,p){
  const h=await heads.findOne(filter(s,p))
  if(!h)fail('NOT_FOUND')
  verifyHead(h)
  const item=await registry.resolve(s,h.itemCode,h.locationCode)
  check(h.unit===item.unit&&h.scale===item.scale)
  await archive(h)
  return h
 }
 async function open(actorId,input){
  const s=await scope(actorId)
  shape(input,['itemCode','locationCode','unit','scale','quantity','key'])
  const itemCode=code(input.itemCode),locationCode=code(input.locationCode),u=unit(input.unit),scale=input.scale,k=key(input.key)
  const item=await registry.resolve(s,itemCode,locationCode)
  if(u!==item.unit||scale!==item.scale)fail('ITEM_MEASUREMENT_MISMATCH')
  const q=parseQuantity(input.quantity,item.scale),p=hash([s.ownerId,s.organizationId,itemCode,locationCode])
  const command={type:'opening',quantity:q},after=stockBalance(q,0)
  const last=makeEvent(s,actorId,p,0,k,command,stockBalance(0,0),after,null,null)
  const h={_id:p,...s,version:2,itemCode,locationCode,unit:u,scale,revision:0,onHand:q,reserved:0,last}
  await access.check(actorId,'owner',s)
  try{await heads.insertOne(h,{writeConcern:WC})}
  catch(err){
   if(err.code!==11000)throw err
   const prior=await load(s,p)
   const e=await events.findOne({...eventFilter(prior),revision:0})
   verifyEvent(e,prior)
   if(e.key!==k)fail('POSITION_EXISTS')
   if(prior.unit!==u||prior.scale!==scale||!same(e.command,command))fail('IDEMPOTENCY_CONFLICT')
   await fence(prior)
   return result(prior,e,true)
  }
  await archive(h)
  return result(h,last,false)
 }
 async function get(actorId,p){
  const s=await scope(actorId,'view'),release=await access.admit(actorId,'view',s)
  try{
   const h=await load(s,p)
   await access.check(actorId,'view',s)
   return {positionId:p,itemCode:h.itemCode,locationCode:h.locationCode,unit:h.unit,scale:h.scale,revision:h.revision,...stockBalance(h.onHand,h.reserved)}
  }finally{await release()}
 }
 async function move(actorId,p,input){
  if(!input||!TYPES.includes(input.type))fail('INVALID_COMMAND')
  const right=SCOPED.includes(input.type)?'owner':input.type
  const s=await scope(actorId,right)
  const scoped=SCOPED.includes(input.type)
  shape(input,scoped?['type','quantity','key','reservationId']:['type','quantity','key'])
  const k=key(input.key)
  const release=await access.admit(actorId,right,s)
  try{
  for(let attempt=0;attempt<32;attempt++){
   const h=await load(s,p)
   const quantity=parseQuantity(input.quantity,h.scale)
   const command={type:input.type,quantity,...(scoped?{reservationId:code(input.reservationId)}:{})}
   const approved=scoped?await authorization(s,h,command.reservationId):null
   const prior=await events.findOne({...eventFilter(h),_id:receiptId(p,k)})
   if(prior){
    verifyEvent(prior,h)
    if(prior.revision>h.revision)continue
    if(prior.actorId!==actorId||!same(prior.command,command))fail('IDEMPOTENCY_CONFLICT')
    await access.check(actorId,right,s)
    await fence(h)
    return result(h,prior,true)
   }
   let remaining
   if(scoped){
    const previous=await events.findOne({...eventFilter(h),'command.reservationId':command.reservationId,revision:{$lte:h.revision}},{sort:{revision:-1}})
    if(previous){verifyEvent(previous,h);remaining=previous.remaining}else remaining=0
    if(command.type==='reserve'){
     if(previous)fail('RESERVATION_ALREADY_USED')
     if(quantity!==approved.quantity)fail('RESERVATION_QUANTITY_MISMATCH')
    }else if(!previous)fail('RESERVATION_NOT_STARTED')
   }
   const t=transitionStock(h,{type:command.type,quantity,...(scoped?{reservationRemaining:remaining}:{})})
   if(!Number.isSafeInteger(h.revision+1))fail('REVISION_OVERFLOW')
   const last=makeEvent(s,actorId,p,h.revision+1,k,command,t.before,t.after,scoped?t.reservationRemaining:null,h.last.eventHash)
   await access.check(actorId,right,s)
   const ack=await heads.updateOne({...filter(s,p),revision:h.revision,'last.eventHash':h.last.eventHash},{$set:{last,onHand:t.after.onHand,reserved:t.after.reserved},$inc:{revision:1}},{writeConcern:WC})
   if(ack.matchedCount!==1)continue
   const updated={...h,last,revision:last.revision,onHand:t.after.onHand,reserved:t.after.reserved}
   await archive(updated)
   return result(updated,last,false)
  }
  fail('RETRY_CONTENTION')
  }finally{await release()}
 }
 async function audit(actorId,p){
  const h=await load(await scope(actorId),p)
  let balance=stockBalance(0,0),revision=-1,previousHash=null
  const reservations=new Map()
  const cursor=events.find({...eventFilter(h),revision:{$lte:h.revision}}).sort({revision:1})
  try{
   for await(const e of cursor){
    verifyEvent(e,h)
    check(e.revision===revision+1&&e.previousHash===previousHash&&same(e.before,balance))
    if(e.revision===0)balance=stockBalance(e.command.quantity,0)
    else{
     const c=e.command,scoped=SCOPED.includes(c.type)
     let t
     try{t=transitionStock(balance,{type:c.type,quantity:c.quantity,...(scoped?{reservationRemaining:reservations.get(c.reservationId)||0}:{})})}catch{fail('CORRUPT_LEDGER')}
     if(scoped){
      let approved
      try{approved=await authorization(hScope(h),h,c.reservationId)}catch{fail('CORRUPT_LEDGER')}
      if(c.type==='reserve'){check(!reservations.has(c.reservationId)&&c.quantity===approved.quantity)}
      else check(reservations.has(c.reservationId))
      check(t.reservationRemaining===e.remaining)
      // Keep zero entries to detect an attempt to reopen a completed reservation.
      reservations.set(c.reservationId,e.remaining)
     }
     balance=t.after
    }
    check(same(balance,e.after));revision=e.revision;previousHash=e.eventHash
   }
  }finally{await cursor.close()}
  check(revision===h.revision&&previousHash===h.last.eventHash&&same(balance,h.last.after))
  check([...reservations.values()].reduce((a,b)=>a+b,0)===balance.reserved)
  return {positionId:p,revision,eventCount:revision+1,balance}
 }
 async function listItems(actorId,after,limit){
  const s=await scope(actorId,'view'),release=await access.admit(actorId,'view',s)
  try{return await registry.list(s,'item',after,limit)}finally{await release()}
 }
 async function listWarehouses(actorId,after,limit){
  const s=await scope(actorId,'view'),release=await access.admit(actorId,'view',s)
  try{return await registry.list(s,'warehouse',after,limit)}finally{await release()}
 }
 async function history(actorId,p,after=-1,limit=50){
  if(!Number.isSafeInteger(after)||after< -1||!Number.isInteger(limit)||limit<1||limit>100)fail('INVALID_PAGE')
  const s=await scope(actorId,'view'),release=await access.admit(actorId,'view',s)
  try{
   const h=await load(s,p)
   const rows=await events.find({...eventFilter(h),revision:{$gt:after,$lte:h.revision}}).sort({revision:1}).limit(limit+1).toArray()
   rows.forEach(e=>verifyEvent(e,h))
   const page=rows.slice(0,limit)
   await access.check(actorId,'view',s)
   return {snapshotRevision:h.revision,rows:page.map(({revision,actorId,at,command,before,after})=>({revision,actorId,at,command,before,after})),next:rows.length>limit?page.at(-1).revision:null}
  }finally{await release()}
 }
 return {open,get,move,audit,history,authorizeReservation,linkItemToProduct,authorizeAcceptedRFQ,
  setStaffGrant:access.setGrant,
  getStaffGrant:access.getStaffGrant,
  listStaffGrantAudit:access.listStaffGrantAudit,
  registerItem:async(actorId,input)=>{
   const s=await scope(actorId,'register'),release=await access.admit(actorId,'register',s)
   try{return await registry.register(s,'item',input)}finally{await release()}
  },
  registerWarehouse:async(actorId,input)=>registry.register(await scope(actorId),'warehouse',input),
  listItems,
  listWarehouses}
}
module.exports={createInventoryLedgerRepository}
