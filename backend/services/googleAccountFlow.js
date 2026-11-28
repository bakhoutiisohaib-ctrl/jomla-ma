// Internal account integration; not mounted as an HTTP route. The future
// adapter MUST supply browser binding and link session claims from trusted
// server-side authentication, never from request-body account claims.
const Supplier=require('../models/Supplier')
const AuditLog=require('../models/AuditLog')
const {generateToken}=require('../middleware/auth')
const {auditedChange}=require('../utils/audit')
const identity=require('./externalIdentity')
const {createGoogleChallenges}=require('./googleChallenges')
const {createGoogleVerifier}=require('./googleIdentityVerifier')
const {createGoogleKeyResolver}=require('./googleKeyResolver')
const ACTION='ACCOUNT_EXTERNAL_IDENTITY_LINKED'
const UNKNOWN='GOOGLE_LINK_OUTCOME_UNKNOWN'
const sharedResolver=createGoogleKeyResolver()
const fail=(code,status)=>Object.assign(new Error(code),{code,status})
const denied=()=>fail('GOOGLE_ACCOUNT_UNAVAILABLE',401)
const reauth=()=>fail('GOOGLE_REAUTH_REQUIRED',403)
const unavailable=()=>fail('GOOGLE_ACCOUNT_FLOW_UNAVAILABLE',503)
const eligible=['buyer','supplier']
const own=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(o,k))
function linkScope(browserSecret,session){
 if(!own(session,['id','tokenVersion'])||typeof session.id!=='string'||! /^[a-f0-9]{24}(?![\s\S])/.test(session.id)||
   !Number.isSafeInteger(session.tokenVersion)||session.tokenVersion<0)throw reauth()
 return {intent:'link',browserSecret,accountId:session.id,tokenVersion:session.tokenVersion}
}
async function currentAccount(id){
 const row=await Supplier.findById(id).select('_id role isActive profilePending +tokenVersion +authGoogleSubject').read('primary').maxTimeMS(5000).lean()
 if(!row||row.isActive!==true||!eligible.includes(row.role)||
   (row.tokenVersion!==undefined&&(!Number.isSafeInteger(row.tokenVersion)||row.tokenVersion<0)))return null
 return row
}
async function requireSession(context){
 const row=await currentAccount(context.accountId)
 if(!row||(row.tokenVersion||0)!==context.tokenVersion)throw reauth()
 return row
}
async function auditClear(id){
 const unresolved=await AuditLog.exists({action:ACTION,targetType:'Supplier',targetId:id,$or:[
   {phase:'pending'},{phase:'failed',failure:{$in:[UNKNOWN,'PHONE_LINK_OUTCOME_UNKNOWN']}}
 ]}).read('primary').maxTimeMS(5000)
 if(unresolved)throw unavailable()
}
const safeLinkErrors=new Map([
 ['EXTERNAL_REAUTH_REQUIRED',403],['EXTERNAL_IDENTITY_CONFLICT',409],
 ['EXTERNAL_IDENTITY_RETRY',409],['EXTERNAL_IDENTITY_UNAVAILABLE',503],
 ['EXTERNAL_IDENTITY_INVALID',400]
])
function createGoogleAccountFlow({collection,clientId,resolveKey=sharedResolver,clock=Date.now}={}){
 if(!collection||typeof clock!=='function')throw unavailable()
 const verify=createGoogleVerifier({clientId,resolveKey,clock:()=>Math.floor(clock()/1000)})
 const challenges=createGoogleChallenges({collection,verify,clock})
 async function beginLogin(browserSecret){
   await identity.requireIndexes()
   return challenges.issue({intent:'login',browserSecret})
 }
 async function beginLink(browserSecret,session){
   const context=linkScope(browserSecret,session)
   const row=await requireSession(context)
   await identity.requireIndexes();await auditClear(row._id)
   return challenges.issue(context)
 }
 async function completeLogin(input){
   if(!own(input,['id','token','browserSecret']))throw denied()
   const {id,token,browserSecret}=input
   const proof=await challenges.consume({id,token,context:{intent:'login',browserSecret}})
   const linked=await identity.findLinkedAccount(proof)
   if(!linked)throw denied()
   await auditClear(linked.id)
   // Re-read the authoritative account after audit and lookup, fence changes to
   // the binding, role, status and session version. The existing middleware
   // checks tokenVersion again on every subsequent authenticated request.
   const row=await currentAccount(linked.id)
   if(!row||row.role!==linked.role||(row.tokenVersion||0)!==linked.tokenVersion||row.authGoogleSubject!==proof.subject)throw denied()
   return {token:generateToken(row),account:{id:String(row._id),role:row.role,profilePending:Boolean(row.profilePending)}}
 }
 async function completeLink(input){
   if(!own(input,['id','token','browserSecret','session','password']))throw reauth()
   const {id,token,browserSecret,session,password}=input
   const context=linkScope(browserSecret,session)
   if(typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>72)throw reauth()
   const row=await requireSession(context)
   await identity.requireIndexes();await auditClear(row._id)
   const proof=await challenges.consume({id,token,context})
   // Never audit the token, subject, password, or browser secret.
   const {result}=await auditedChange({action:ACTION,targetType:'Supplier',targetId:row._id,
     actor:{id:row._id,role:row.role},details:{provider:'google'}},async(event)=>{
     try{return await identity.bindToExistingAccount({id:context.accountId,tokenVersion:context.tokenVersion,password,proof,auditId:String(event._id)})}
     catch(e){
       if(safeLinkErrors.has(e?.code))throw fail(e.code,safeLinkErrors.get(e.code))
       throw fail(UNKNOWN,503)
     }
   })
   return result
 }
 return Object.freeze({beginLogin,beginLink,completeLogin,completeLink})
}
module.exports={ACTION,UNKNOWN,createGoogleAccountFlow}
