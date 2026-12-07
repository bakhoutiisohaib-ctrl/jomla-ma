'use strict'
const {createHash}=require('node:crypto')
const WC={w:1,j:true,wtimeout:10000}
const RIGHTS=['view','register','receive','issue','reconcile']
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
function fail(code){throw Object.assign(Error(code),{code})}
function id(v){if(typeof v!=='string'||!/^[a-f0-9]{24}$/.test(v))fail('INVALID_ID');return v}
function permissions(v){if(!Array.isArray(v)||v.length>RIGHTS.length||new Set(v).size!==v.length||v.some(p=>!RIGHTS.includes(p)))fail('INVALID_INVENTORY_PERMISSIONS');return [...v].sort()}
function stamp(m){return hash([String(m._id),String(m.userId),String(m.organizationId),m.__v??0,m.updatedAt?.toISOString(),m.acceptedAt?.toISOString(),m.permissions])}
function createInventoryAccess({connection,Supplier,Organization,Membership}){
 if(!connection?.db||[Supplier,Organization,Membership].some(m=>m?.db!==connection))fail('INVALID_CONNECTION')
 const grants=connection.db.collection('inventory_staff_grants_i1c')
 const account=actorId=>Supplier.findOne({_id:actorId,isActive:{$ne:false}}).select('role').lean()
 const membership=actorId=>Membership.findOne({userId:actorId,role:'staff',status:'active'}).lean()
 const grantId=(s,m)=>hash([s.ownerId,s.organizationId,String(m._id),String(m.userId)])
 const ownScope=async(actorId)=>{
  const org=await Organization.findOne({ownerSupplierId:actorId}).select('_id').lean()
  if(!org)fail('ORGANIZATION_REQUIRED')
  return {ownerId:actorId,organizationId:String(org._id)}
 }
 async function scope(actorId,right='owner'){
  actorId=id(actorId)
  const a=await account(actorId)
  if(a?.role==='supplier')return ownScope(actorId)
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
  return s
 }
 async function check(actorId,right,expected){
  const s=await scope(actorId,right)
  if(s.ownerId!==expected.ownerId||s.organizationId!==expected.organizationId)fail('FORBIDDEN')
 }
 // Internal owner command, CAS expected revision prevents delayed grants from
 // silently undoing a later revocation. Empty permissions revoke inventory.
 async function setGrant(actorId,input){
  const s=await scope(actorId)
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==3||!['staffId','permissions','expectedRevision'].every(k=>Object.hasOwn(input,k)))fail('INVALID_INPUT')
  const userId=id(input.staffId),rights=permissions(input.permissions),revision=input.expectedRevision
  if(!Number.isSafeInteger(revision)||revision<0||revision===Number.MAX_SAFE_INTEGER)fail('INVALID_REVISION')
  if((await account(userId))?.role!=='staff')fail('FORBIDDEN')
  const m=await membership(userId)
  if(!m||String(m.organizationId)!==s.organizationId)fail('FORBIDDEN')
  const _id=grantId(s,m),data={...s,memberId:String(m._id),userId,membershipStamp:stamp(m),permissions:rights,revision:revision+1}
  await check(actorId,'owner',s)
  if(revision===0){
   try{await grants.insertOne({_id,...data},{writeConcern:WC})}
   catch(e){if(e.code===11000)fail('GRANT_REVISION_CONFLICT');throw e}
  }else{
   const ack=await grants.updateOne({_id,...s,revision},{$set:data},{writeConcern:WC})
   if(ack.matchedCount!==1)fail('GRANT_REVISION_CONFLICT')
  }
  return {staffId:userId,permissions:rights,revision:revision+1}
 }
 return {scope,check,setGrant}
}
module.exports={createInventoryAccess}
