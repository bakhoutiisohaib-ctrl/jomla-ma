// Maintenance-only OIDC receipt recovery. Caller must quiesce account/auth
// writes. Never changes identity bindings or issues a session.
const Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const {indexMatches}=require('./externalIdentity')
const {INDEXES,ACTION,UNKNOWN}=require('./oidcAccountFlow')
const id=/^[a-f0-9]{24}(?![\s\S])/,hash=/^[a-f0-9]{64}(?![\s\S])/
const fields={apple:['authAppleIdentityHash','authAppleLinkAuditId'],microsoft:['authMicrosoftIdentityHash','authMicrosoftLinkAuditId']}
const fail=status=>Object.assign(Error('OIDC_RECOVERY_REVIEW_REQUIRED'),{status})
const outcome=status=>Object.freeze({status})
async function inspect(provider,auditId){
 if(!Object.hasOwn(fields,provider)||typeof auditId!=='string'||!id.test(auditId))throw fail(409)
 try{
  const indexes=await Supplier.collection.indexes({maxTimeMS:5000})
  if(!INDEXES.every(s=>indexes.some(i=>!i.hidden&&indexMatches(i,s))))throw fail(503)
  const e=await AuditLog.findOne({_id:auditId,action:ACTION,targetType:'Supplier','details.provider':provider,$or:[{phase:'pending'},{phase:'failed',failure:UNKNOWN}]}).read('primary').maxTimeMS(5000).lean()
  if(!e)return {result:outcome('NOT_UNRESOLVED')}
  const [field,receipt]=fields[provider],a=await Supplier.findById(e.targetId).select('_id role isActive +tokenVersion +'+field+' +'+receipt).read('primary').maxTimeMS(5000).lean()
  if(!a||a.isActive!==true||!['buyer','supplier'].includes(a.role)||typeof a[field]!=='string'||!hash.test(a[field])||a[receipt]!==auditId||e.action!==ACTION||e.targetType!=='Supplier'||e.details?.provider!==provider||String(e.targetId)!==String(a._id)||String(e.performedBy?.id)!==String(a._id)||e.performedBy?.role!==a.role||!(e.phase==='pending'||(e.phase==='failed'&&e.failure===UNKNOWN))||(a.tokenVersion!==undefined&&(!Number.isSafeInteger(a.tokenVersion)||a.tokenVersion<0)))return {result:outcome('MANUAL_REVIEW')}
  return {result:outcome('RECEIPT_MATCH'),event:e}
 }catch{throw fail(503)}
}
async function inspectOidcLinkRecovery({provider,auditId}={}){return (await inspect(provider,auditId)).result}
async function reconcileOidcLinkRecovery({provider,auditId,maintenanceConfirmed=false}={}){
 if(maintenanceConfirmed!==true)throw fail(409)
 const {result,event:e}=await inspect(provider,auditId)
 if(result.status!=='RECEIPT_MATCH')return result
 try{
  const filter={_id:auditId,action:ACTION,targetType:'Supplier',targetId:e.targetId,'details.provider':provider,'performedBy.id':e.performedBy.id,'performedBy.role':e.performedBy.role,phase:e.phase,...(e.phase==='failed'?{failure:UNKNOWN}:{})}
  const r=await AuditLog.updateOne(filter,{$set:{phase:'completed',completedAt:new Date(),'details.recovery':'receipt-confirmed-v1'},$unset:{failure:''}},{runValidators:true,writeConcern:{w:'majority',j:true},maxTimeMS:5000})
  if(!r.acknowledged)throw fail(503)
  return outcome(r.matchedCount===1?'RECONCILED':'RETRY_REVIEW')
 }catch{throw fail(503)}
}
module.exports={inspectOidcLinkRecovery,reconcileOidcLinkRecovery}
