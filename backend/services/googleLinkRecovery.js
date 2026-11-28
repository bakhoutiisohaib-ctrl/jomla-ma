// Internal maintenance-only reconciliation. Never creates/reassigns an identity,
// changes an account, or issues a session. Caller must quiesce auth/account writes.
const Supplier=require('../models/Supplier')
const AuditLog=require('../models/AuditLog')
const {requireIndexes}=require('./externalIdentity')
const {ACTION,UNKNOWN}=require('./googleAccountFlow')
const idPattern=/^[a-f0-9]{24}(?![\s\S])/
const subjectPattern=/^[\x21-\x7e]{1,255}(?![\s\S])/
const validId=x=>typeof x==='string'&&idPattern.test(x)
const pending={$or:[{phase:'pending'},{phase:'failed',failure:UNKNOWN}]}
const conflict=()=>Object.assign(Error('GOOGLE_RECOVERY_REVIEW_REQUIRED'),{status:409,code:'GOOGLE_RECOVERY_REVIEW_REQUIRED'})
const unavailable=()=>Object.assign(Error('GOOGLE_RECOVERY_UNAVAILABLE'),{status:503,code:'GOOGLE_RECOVERY_UNAVAILABLE'})
function outcome(status){return Object.freeze({status})}
async function inspect(auditId){
 if(!validId(auditId))throw conflict()
 await requireIndexes()
 const event=await AuditLog.findOne({_id:auditId,action:ACTION,targetType:'Supplier','details.provider':'google',...pending}).read('primary').maxTimeMS(5000).lean()
 if(!event)return {result:outcome('NOT_UNRESOLVED')}
 if(event.action!==ACTION||event.targetType!=='Supplier'||
   !(event.phase==='pending'||(event.phase==='failed'&&event.failure===UNKNOWN))||
   !validId(String(event.targetId)))return {result:outcome('MANUAL_REVIEW')}
 const account=await Supplier.findById(event.targetId).select('_id role isActive +authGoogleSubject +authGoogleLinkAuditId +tokenVersion').read('primary').maxTimeMS(5000).lean()
 if(!account||account.isActive!==true||!['buyer','supplier'].includes(account.role)||
    typeof account.authGoogleSubject!=='string'||!subjectPattern.test(account.authGoogleSubject)||
    (account.tokenVersion!==undefined&&(!Number.isSafeInteger(account.tokenVersion)||account.tokenVersion<0))||
    account.authGoogleLinkAuditId!==auditId||event.details?.provider!=='google'||
    String(event.performedBy?.id)!==String(account._id)||event.performedBy?.role!==account.role)
   return {result:outcome('MANUAL_REVIEW')}
 // Existing unique index and exact marker identify a committed binding. No inference
 // from email, time proximity, or mere presence of a Google subject.
 return {result:outcome('RECEIPT_MATCH'),event}
}
async function inspectGoogleLinkRecovery(auditId){return (await inspect(auditId)).result}
async function reconcileGoogleLinkRecovery({auditId,maintenanceConfirmed=false}={}){
 if(maintenanceConfirmed!==true)throw conflict()
 const {result,event}=await inspect(auditId)
 if(result.status!=='RECEIPT_MATCH')return result
 const filter={_id:auditId,action:ACTION,targetType:'Supplier',targetId:event.targetId,
   'details.provider':'google','performedBy.id':event.performedBy.id,'performedBy.role':event.performedBy.role,phase:event.phase}
 if(event.phase==='failed')filter.failure=UNKNOWN
 let write
 try{
   write=await AuditLog.updateOne(filter,{$set:{phase:'completed',completedAt:new Date(),'details.recovery':'receipt-confirmed-v1'},$unset:{failure:''}},
     {runValidators:true,writeConcern:{w:'majority',j:true},maxTimeMS:5000})
 }catch{throw unavailable()}
 if(!write.acknowledged)throw unavailable()
 if(write.matchedCount!==1)return outcome('RETRY_REVIEW')
 return outcome('RECONCILED')
}
module.exports={inspectGoogleLinkRecovery,reconcileGoogleLinkRecovery}
