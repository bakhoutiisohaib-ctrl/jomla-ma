'use strict'
const {createHash,randomUUID}=require('node:crypto')
const {admitMembershipInventory}=require('./membershipInventoryGate')
const WC={w:1,j:true,wtimeout:10000}
const RIGHTS=['view','register','receive','issue','reconcile']
const MAX_ADMISSIONS=64
const DRAIN_TIMEOUT_MS=1500
const DRAIN_POLL_MS=10
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function fail(code){throw Object.assign(Error(code),{code})}
function id(v){if(typeof v!=='string'||!/^[a-f0-9]{24}$/.test(v))fail('INVALID_ID');return v}
function permissions(v){if(!Array.isArray(v)||v.length>RIGHTS.length||new Set(v).size!==v.length||v.some(p=>!RIGHTS.includes(p)))fail('INVALID_INVENTORY_PERMISSIONS');return [...v].sort()}
function stamp(m){return hash([String(m._id),String(m.userId),String(m.organizationId),m.role,m.status,m.__v??0,m.updatedAt?.toISOString(),m.acceptedAt?.toISOString(),m.permissions])}
function eventId(grant,revision){return hash([grant,revision])}
const eventPayload=e=>[e._id,e.grantId,e.ownerId,e.organizationId,e.memberId,e.userId,e.actorId,e.revision,e.action,e.beforePermissions,e.permissions,e.membershipStamp,e.createdAt,e.previousHash]
function verifyEvent(e){
 if(!e||e._id!==eventId(e.grantId,e.revision)||e.grantId!==hash([e.ownerId,e.organizationId,e.memberId,e.userId]))fail('CORRUPT_GRANT_AUDIT')
 if(!Number.isSafeInteger(e.revision)||e.revision<1||!['grant','update','revoke'].includes(e.action)||!['prepared','draining','applied'].includes(e.status))fail('CORRUPT_GRANT_AUDIT')
 id(e.ownerId);id(e.organizationId);id(e.memberId);id(e.userId);id(e.actorId)
 permissions(e.beforePermissions);permissions(e.permissions)
 if(!/^[a-f0-9]{64}$/.test(e.membershipStamp)||!Number.isFinite(Date.parse(e.createdAt)))fail('CORRUPT_GRANT_AUDIT')
 if(e.previousHash!==null&&!/^[a-f0-9]{64}$/.test(e.previousHash))fail('CORRUPT_GRANT_AUDIT')
 if(e.eventHash!==hash(eventPayload(e)))fail('CORRUPT_GRANT_AUDIT')
 return e
}
function createInventoryAccess({connection,Supplier,Organization,Membership,runtimeGeneration}){
 if(!connection?.db||[Supplier,Organization,Membership].some(m=>m?.db!==connection))fail('INVALID_CONNECTION')
 const grants=connection.db.collection('inventory_staff_grants_i1c')
 const changes=connection.db.collection('inventory_access_events_i1c')
 const account=actorId=>Supplier.findOne({_id:actorId,isActive:{$ne:false}}).select('role').lean()
 const membership=actorId=>Membership.findOne({userId:actorId,role:'staff',status:'active'}).lean()
 const grantId=(s,m)=>hash([s.ownerId,s.organizationId,String(m._id),String(m.userId)])
 async function init(){
  await changes.createIndex({grantId:1,revision:1},{unique:true,name:'inventory_access_grant_revision_unique',writeConcern:WC})
  await changes.createIndex({ownerId:1,organizationId:1,userId:1,revision:-1},{name:'inventory_access_owner_history',writeConcern:WC})
 }
 const ownScope=async(actorId)=>{
  const org=await Organization.findOne({ownerSupplierId:actorId}).select('_id').lean()
  if(!org)fail('ORGANIZATION_REQUIRED')
  return {ownerId:actorId,organizationId:String(org._id)}
 }
 async function context(actorId,right='owner'){
  actorId=id(actorId)
  const a=await account(actorId)
  if(a?.role==='supplier')return {actorId,owner:true,s:await ownScope(actorId)}
  if(a?.role!=='staff'||!RIGHTS.includes(right))fail('FORBIDDEN')
  const m=await membership(actorId)
  if(!m)fail('FORBIDDEN')
  const org=await Organization.findById(m.organizationId).select('ownerSupplierId').lean()
  if(!org)fail('FORBIDDEN')
  const s={ownerId:String(org.ownerSupplierId),organizationId:String(org._id)}
  if((await account(s.ownerId))?.role!=='supplier')fail('FORBIDDEN')
  const g=await grants.findOne({_id:grantId(s,m),...s,memberId:String(m._id),userId:actorId})
  if(!g||g.membershipStamp!==stamp(m)||!Number.isSafeInteger(g.revision)||g.revision<1)fail('FORBIDDEN')
  let rights
  try{rights=permissions(g.permissions)}catch{fail('FORBIDDEN')}
  if(!rights.includes(right))fail('FORBIDDEN')
  return {actorId,owner:false,s,m,g,right}
 }
 async function scope(actorId,right='owner'){return (await context(actorId,right)).s}
 async function check(actorId,right,expected){
  const c=await context(actorId,right),s=c.s
  if(s.ownerId!==expected.ownerId||s.organizationId!==expected.organizationId)fail('FORBIDDEN')
 }
 async function admit(actorId,right,expected){
  const c=await context(actorId,right)
  if(c.s.ownerId!==expected.ownerId||c.s.organizationId!==expected.organizationId)fail('FORBIDDEN')
  if(c.owner)return async()=>{}
  const releaseMembership=await admitMembershipInventory(Membership,c.m,c.actorId,right,runtimeGeneration)
  const admission={id:randomUUID(),actorId:c.actorId,right,runtimeGeneration,admittedAt:new Date().toISOString()}
  try{
   const ack=await grants.updateOne({
    _id:c.g._id,ownerId:c.s.ownerId,organizationId:c.s.organizationId,
    revision:c.g.revision,membershipStamp:c.g.membershipStamp,permissions:right,
    $or:[{gate:'open'},{gate:{$exists:false}}],
    $expr:{$lt:[{$size:{$ifNull:['$activeAdmissions',[]]}},MAX_ADMISSIONS]}
   },{$push:{activeAdmissions:admission}},{writeConcern:WC})
   if(ack.matchedCount!==1){
    const now=await grants.findOne({_id:c.g._id})
    if(now?.gate==='closing')fail('GRANT_CHANGE_PENDING')
    if((now?.activeAdmissions?.length||0)>=MAX_ADMISSIONS)fail('INVENTORY_ACCESS_BUSY')
    fail('FORBIDDEN')
   }
   let released=false
   return async()=>{
    if(released)return
    released=true
    try{
     const result=await grants.updateOne({_id:c.g._id,'activeAdmissions.id':admission.id},{$pull:{activeAdmissions:{id:admission.id}}},{writeConcern:WC})
     if(result.matchedCount!==1){
      const now=await grants.findOne({_id:c.g._id})
      if(now?.activeAdmissions?.some(x=>x.id===admission.id))fail('ACCESS_ADMISSION_RELEASE_FAILED')
     }
    }finally{await releaseMembership()}
   }
  }catch(err){
   await releaseMembership()
   throw err
  }
 }
 async function setStatus(event,status){
  const allowed={prepared:['draining','applied'],draining:['applied'],applied:[]}
  if(!allowed[event.status]?.includes(status))fail('CORRUPT_GRANT_AUDIT')
  const r=await changes.updateOne({_id:event._id,eventHash:event.eventHash,status:event.status},{$set:{status}},{writeConcern:WC})
  if(r.matchedCount!==1){
   const saved=await changes.findOne({_id:event._id,eventHash:event.eventHash})
   if(saved?.status!==status)fail('CORRUPT_GRANT_AUDIT')
  }
  event.status=status
 }
 async function verifyCurrentAudit(g,grant){
  if(!g?.lastAuditId)return
  const e=await changes.findOne({_id:g.lastAuditId})
  if(!e)fail('CORRUPT_GRANT_AUDIT')
  verifyEvent(e)
  if(e.grantId!==grant||e.revision!==g.revision||e.eventHash!==g.lastAuditHash)fail('CORRUPT_GRANT_AUDIT')
 }
 const sameIntent=(a,b)=>['_id','grantId','ownerId','organizationId','memberId','userId','actorId','revision','action','membershipStamp','previousHash'].every(k=>a[k]===b[k])&&JSON.stringify(a.beforePermissions)===JSON.stringify(b.beforePermissions)&&JSON.stringify(a.permissions)===JSON.stringify(b.permissions)
 function grantResult(userId,g,pendingEvent=null){
  let current=[]
  try{current=permissions(g?.permissions||[])}catch{fail('CORRUPT_INVENTORY_GRANT')}
  const active=Array.isArray(g?.activeAdmissions)?g.activeAdmissions.length:0
  const pending=Boolean(g?.gate==='closing'||(pendingEvent&&pendingEvent.status!=='applied'))
  return {
   staffId:userId,permissions:current,revision:g?.revision||0,pending,
   activeOperations:active,
   pendingChange:pendingEvent?{revision:pendingEvent.revision,permissions:pendingEvent.permissions,status:pendingEvent.status}:null
  }
 }
 async function getStaffGrant(actorId,staffId){
  const s=await scope(actorId),userId=id(staffId)
  if((await account(userId))?.role!=='staff')fail('FORBIDDEN')
  const existing=await grants.findOne({ownerId:s.ownerId,organizationId:s.organizationId,userId})
  const member=await Membership.findOne({userId,role:'staff',organizationId:s.organizationId}).select('_id').lean()
  const gId=existing?existing._id:(member?hash([s.ownerId,s.organizationId,String(member._id),userId]):null)
  const revision=existing?.revision||0
  let pendingEvent=null
  if(existing?.gate==='closing')pendingEvent=await changes.findOne({grantId:gId,revision:revision+1,status:{$in:['prepared','draining']}})
  if(!pendingEvent&&existing?.lastAuditId)pendingEvent=await changes.findOne({_id:existing.lastAuditId,status:{$ne:'applied'}})
  if(!pendingEvent&&!existing&&gId)pendingEvent=await changes.findOne({grantId:gId,revision:1,status:{$in:['prepared','draining']}})
  return grantResult(userId,existing,pendingEvent)
 }
 async function listStaffGrantAudit(actorId,staffId,afterRevision=-1,limit=50){
  const s=await scope(actorId),userId=id(staffId)
  if((await account(userId))?.role!=='staff')fail('FORBIDDEN')
  if(!Number.isSafeInteger(afterRevision)||afterRevision< -1||!Number.isInteger(limit)||limit<1||limit>100)fail('INVALID_PAGE')
  const grant=await grants.findOne({ownerId:s.ownerId,organizationId:s.organizationId,userId})
  if(grant)await verifyCurrentAudit(grant,grant._id)
  const member=grant?null:await Membership.findOne({userId,role:'staff',organizationId:s.organizationId}).select('_id').lean()
  const grantKey=grant?grant._id:(member?hash([s.ownerId,s.organizationId,String(member._id),userId]):null)
  if(!grantKey)return {rows:[],next:null}
  const rows=await changes.find({grantId:grantKey,revision:{$gt:afterRevision}}).sort({revision:1}).limit(limit+1).toArray()
  let prior=afterRevision>=0?await changes.findOne({grantId:grantKey,revision:afterRevision}):null
  if(prior)verifyEvent(prior)
  for(const e of rows){
   verifyEvent(e)
   if(prior){if(e.revision<=prior.revision||e.previousHash!==prior.eventHash)fail('CORRUPT_GRANT_AUDIT')}
   else if(e.previousHash!==null)fail('CORRUPT_GRANT_AUDIT')
   prior=e
  }
  const page=rows.slice(0,limit)
  return {rows:page.map(({revision,actorId,action,beforePermissions,permissions,status,createdAt})=>({revision,actorId,action,beforePermissions,permissions,status,createdAt})),next:rows.length>limit?page.at(-1).revision:null}
 }
 // Owner-only revision CAS; the grant document is also the operation-admission gate.
 // A pending drain blocks new staff mutations and can be resumed with the same command.
 async function setGrant(actorId,input){
  const s=await scope(actorId)
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==3||!['staffId','permissions','expectedRevision'].every(k=>Object.hasOwn(input,k)))fail('INVALID_INPUT')
  const userId=id(input.staffId),rights=permissions(input.permissions),revision=input.expectedRevision
  if(!Number.isSafeInteger(revision)||revision<0||revision===Number.MAX_SAFE_INTEGER)fail('INVALID_REVISION')
  if((await account(userId))?.role!=='staff')fail('FORBIDDEN')
  const m=await Membership.findOne({userId,role:'staff',organizationId:s.organizationId}).lean()
  if(!m|| (rights.length&&m.status!=='active'))fail('FORBIDDEN')
  const _id=grantId(s,m),targetRevision=revision+1,stampNow=stamp(m),eventKey=eventId(_id,targetRevision)
  let current=await grants.findOne({_id,...s,memberId:String(m._id),userId})
  let priorEvent=await changes.findOne({_id:eventKey})
  if(priorEvent){
   verifyEvent(priorEvent)
   if(priorEvent.grantId!==_id||priorEvent.ownerId!==s.ownerId||priorEvent.organizationId!==s.organizationId||priorEvent.memberId!==String(m._id)||priorEvent.userId!==userId||priorEvent.actorId!==actorId)fail('CORRUPT_GRANT_AUDIT')
   if(!current&&revision===0&&priorEvent.status==='prepared'&&priorEvent.revision===1){
    // An interrupted first insert can be safely retried with its original event.
   }else if(current?.revision===targetRevision&&current.lastAuditId===eventKey){
    await verifyCurrentAudit(current,_id)
    if(JSON.stringify(current.permissions)!==JSON.stringify(priorEvent.permissions))fail('CORRUPT_GRANT_AUDIT')
    if(priorEvent.permissions.join('|')!==rights.join('|'))fail('GRANT_REVISION_CONFLICT')
    if(priorEvent.status!=='applied')await setStatus(priorEvent,'applied')
    return {staffId:userId,permissions:rights,revision:targetRevision,replayed:true,pending:false}
   }else if(current?.revision!==revision||!current||priorEvent.status==='applied')fail('GRANT_REVISION_CONFLICT')
  }
  if(revision===0&&current)fail('GRANT_REVISION_CONFLICT')
  if(revision>0&&(!current||current.revision!==revision))fail('GRANT_REVISION_CONFLICT')
  if(current)await verifyCurrentAudit(current,_id)
  let before=[]
  if(current){try{before=permissions(current.permissions)}catch{fail('CORRUPT_INVENTORY_GRANT')}}
  const prevHash=current?.lastAuditHash||null
  if(prevHash&&!/^[a-f0-9]{64}$/.test(prevHash))fail('CORRUPT_GRANT_AUDIT')
  const action=rights.length===0?'revoke':before.length===0?'grant':'update'
  const ev={_id:eventKey,grantId:_id,...s,memberId:String(m._id),userId,actorId,revision:targetRevision,action,beforePermissions:before,permissions:rights,membershipStamp:stampNow,createdAt:new Date().toISOString(),previousHash:prevHash,status:'prepared'}
  ev.eventHash=hash(eventPayload(ev))
  if(priorEvent){
   if(!sameIntent(priorEvent,ev))fail('GRANT_REVISION_CONFLICT')
   ev.createdAt=priorEvent.createdAt;ev.previousHash=priorEvent.previousHash;ev.eventHash=priorEvent.eventHash;ev.status=priorEvent.status
  }else{
   try{await changes.insertOne(ev,{writeConcern:WC})}
   catch(err){
    if(err.code!==11000)throw err
    priorEvent=await changes.findOne({_id:eventKey})
    if(!priorEvent)throw err
    verifyEvent(priorEvent)
    if(!sameIntent(priorEvent,ev))fail('GRANT_REVISION_CONFLICT')
    ev.createdAt=priorEvent.createdAt;ev.previousHash=priorEvent.previousHash;ev.eventHash=priorEvent.eventHash;ev.status=priorEvent.status
   }
  }
  if(!current){
   const doc={_id,...s,memberId:String(m._id),userId,membershipStamp:stampNow,permissions:rights,revision:targetRevision,gate:'open',activeAdmissions:[],lastAuditId:eventKey,lastAuditHash:ev.eventHash}
   try{await grants.insertOne(doc,{writeConcern:WC})}
   catch(err){
    if(err.code!==11000)throw err
    current=await grants.findOne({_id})
    if(current?.revision===targetRevision&&current.lastAuditId===eventKey){
     const saved=await changes.findOne({_id:eventKey});verifyEvent(saved)
     if(saved.status!=='applied')await setStatus(saved,'applied')
     return {staffId:userId,permissions:rights,revision:targetRevision,replayed:true,pending:false}
    }
    fail('GRANT_REVISION_CONFLICT')
   }
   await setStatus(ev,'applied')
   return {staffId:userId,permissions:rights,revision:targetRevision,replayed:false,pending:false}
  }
  if(current.revision!==revision)fail('GRANT_REVISION_CONFLICT')
  if(current.gate==='closing'&&current.pendingChange?.eventId!==eventKey)fail('GRANT_CHANGE_PENDING')
  if(current.gate!=='closing'){
   const frozen=await grants.updateOne({
    _id,...s,revision,pendingChange:{$exists:false},
    $or:[{gate:'open'},{gate:{$exists:false}}]
   },{$set:{gate:'closing',pendingChange:{eventId:eventKey,targetRevision,permissions:rights,membershipStamp:stampNow}}},{writeConcern:WC})
   if(frozen.matchedCount!==1){
    current=await grants.findOne({_id})
    if(current?.gate!=='closing'||current.pendingChange?.eventId!==eventKey)fail('GRANT_REVISION_CONFLICT')
   }
  }
  const pending=await changes.findOne({_id:eventKey})
  verifyEvent(pending)
  if(pending.status!=='draining')await setStatus(pending,'draining')
  const until=Date.now()+DRAIN_TIMEOUT_MS
  while(true){
   current=await grants.findOne({_id})
   if(current?.revision===targetRevision&&current.lastAuditId===eventKey){
    const saved=await changes.findOne({_id:eventKey})
    if(saved.status!=='applied')await setStatus(saved,'applied')
    return {staffId:userId,permissions:rights,revision:targetRevision,replayed:true,pending:false}
   }
   if(!current||current.revision!==revision||current.gate!=='closing'||current.pendingChange?.eventId!==eventKey)fail('GRANT_CHANGE_PENDING')
   const active=Array.isArray(current.activeAdmissions)?current.activeAdmissions.length:0
   if(active===0)break
   if(Date.now()>=until)return {staffId:userId,permissions:before,revision,pending:true,pendingRevision:targetRevision,activeOperations:active}
   await sleep(DRAIN_POLL_MS)
  }
  const applied=await grants.updateOne({
   _id,...s,revision,gate:'closing','pendingChange.eventId':eventKey,
   $or:[{activeAdmissions:{$size:0}},{activeAdmissions:{$exists:false}}]
  },{$set:{permissions:rights,revision:targetRevision,membershipStamp:stampNow,gate:'open',lastAuditId:eventKey,lastAuditHash:ev.eventHash},$unset:{pendingChange:''}},{writeConcern:WC})
  if(applied.matchedCount!==1){
   current=await grants.findOne({_id})
   if(current?.revision!==targetRevision||current.lastAuditId!==eventKey)fail('GRANT_CHANGE_PENDING')
  }
  const saved=await changes.findOne({_id:eventKey});verifyEvent(saved)
  if(saved.status!=='applied')await setStatus(saved,'applied')
  return {staffId:userId,permissions:rights,revision:targetRevision,replayed:false,pending:false}
 }
 return {init,scope,check,admit,setGrant,getStaffGrant,listStaffGrantAudit}
}
module.exports={createInventoryAccess}
