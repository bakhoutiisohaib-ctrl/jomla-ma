// Internal phone auth, existing accounts only. No default sender.
const Supplier=require('../models/Supplier')
const AuditLog=require('../models/AuditLog')
const {generateToken}=require('../middleware/auth')
const {auditedChange}=require('../utils/audit')
const identity=require('./externalIdentity')
const {createPhoneChallenges}=require('./phoneChallenges')
const ACTION='ACCOUNT_EXTERNAL_IDENTITY_LINKED',UNKNOWN='PHONE_LINK_OUTCOME_UNKNOWN'
const fail=(code,status)=>Object.assign(Error(code),{code,status})
const denied=()=>fail('PHONE_ACCOUNT_UNAVAILABLE',401)
const reauth=()=>fail('PHONE_REAUTH_REQUIRED',403)
const unavailable=()=>fail('PHONE_ACCOUNT_FLOW_UNAVAILABLE',503)
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(o,k))
function scope(browserSecret,session){
 if(!exact(session,['id','tokenVersion'])||typeof session.id!=='string'||! /^[a-f0-9]{24}(?![\s\S])/.test(session.id)||!Number.isSafeInteger(session.tokenVersion)||session.tokenVersion<0)throw reauth()
 return {intent:'link',browserSecret,accountId:session.id,tokenVersion:session.tokenVersion}
}
async function current(id){
 const row=await Supplier.findById(id).select('_id role isActive profilePending +tokenVersion +authPhoneE164 +authPhoneLinkAuditId').read('primary').maxTimeMS(5000).lean()
 if(!row||row.isActive!==true||!['buyer','supplier'].includes(row.role)||(row.tokenVersion!==undefined&&(!Number.isSafeInteger(row.tokenVersion)||row.tokenVersion<0)))return null
 return row
}
async function requireSession(ctx){
 const row=await current(ctx.accountId)
 if(!row||(row.tokenVersion||0)!==ctx.tokenVersion)throw reauth()
 return row
}
async function auditClear(id){
 if(await AuditLog.exists({action:ACTION,targetType:'Supplier',targetId:id,$or:[{phase:'pending'},{phase:'failed',failure:{$in:[UNKNOWN,'GOOGLE_LINK_OUTCOME_UNKNOWN','OIDC_LINK_OUTCOME_UNKNOWN']}}]}).read('primary').maxTimeMS(5000))throw unavailable()
}
const safe=new Map([['EXTERNAL_REAUTH_REQUIRED',403],['EXTERNAL_IDENTITY_CONFLICT',409],['EXTERNAL_IDENTITY_RETRY',409],['EXTERNAL_IDENTITY_UNAVAILABLE',503],['EXTERNAL_IDENTITY_INVALID',400]])
function createPhoneAccountFlow(options){
 const challenges=createPhoneChallenges(options)
 async function beginLogin(browserSecret,phone){
   await identity.requireIndexes()
   return challenges.issue({phone,context:{intent:'login',browserSecret}})
 }
 async function beginLink(browserSecret,session,phone){
   const ctx=scope(browserSecret,session),row=await requireSession(ctx)
   await identity.requireIndexes();await auditClear(row._id)
   return challenges.issue({phone,context:ctx})
 }
 async function completeLogin(input){
   if(!exact(input,['id','phone','code','browserSecret']))throw denied()
   const {id,phone,code,browserSecret}=input
   const proof=await challenges.consume({id,phone,code,context:{intent:'login',browserSecret}})
   const linked=await identity.findLinkedAccount(proof)
   if(!linked)throw denied()
   await auditClear(linked.id)
   const row=await current(linked.id)
   if(!row||row.role!==linked.role||(row.tokenVersion||0)!==linked.tokenVersion||row.authPhoneE164!==proof.subject||typeof row.authPhoneLinkAuditId!=='string'||! /^[a-f0-9]{24}(?![\s\S])/.test(row.authPhoneLinkAuditId))throw denied()
   const event=await AuditLog.findOne({_id:row.authPhoneLinkAuditId,action:ACTION,targetType:'Supplier',targetId:row._id,phase:'completed','details.provider':'phone','performedBy.id':row._id}).read('primary').maxTimeMS(5000).lean()
   if(!event||event.action!==ACTION||event.targetType!=='Supplier'||event.phase!=='completed'||event.details?.provider!=='phone'||String(event.targetId)!==String(row._id)||String(event.performedBy?.id)!==String(row._id))throw denied()
   const final=await current(row._id)
   if(!final||final.role!==row.role||(final.tokenVersion||0)!==(row.tokenVersion||0)||final.authPhoneE164!==proof.subject||final.authPhoneLinkAuditId!==row.authPhoneLinkAuditId)throw denied()
   return {token:generateToken(final),account:{id:String(final._id),role:final.role,profilePending:Boolean(final.profilePending)}}
 }
 async function completeLink(input){
   if(!exact(input,['id','phone','code','browserSecret','session','password']))throw reauth()
   const {id,phone,code,browserSecret,session,password}=input,ctx=scope(browserSecret,session)
   if(typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>72)throw reauth()
   const row=await requireSession(ctx)
   await identity.requireIndexes();await auditClear(row._id)
   const proof=await challenges.consume({id,phone,code,context:ctx})
   const {result}=await auditedChange({action:ACTION,targetType:'Supplier',targetId:row._id,actor:{id:row._id,role:row.role},details:{provider:'phone'}},async event=>{
     try{return await identity.bindToExistingAccount({id:ctx.accountId,tokenVersion:ctx.tokenVersion,password,proof,auditId:String(event._id)})}
     catch(e){if(safe.has(e?.code))throw fail(e.code,safe.get(e.code));throw fail(UNKNOWN,503)}
   })
   return result
 }
 return Object.freeze({beginLogin,beginLink,completeLogin,completeLink})
}
module.exports={createPhoneAccountFlow}
