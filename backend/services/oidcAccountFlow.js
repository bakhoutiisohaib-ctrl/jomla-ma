// Internal existing-account pilot. Never mount directly as a public callback.
// Browser/session context must come from a trusted server adapter.
const Supplier=require('../models/Supplier')
const AuditLog=require('../models/AuditLog')
const bcrypt=require('bcryptjs')
const {createHash}=require('node:crypto')
const {generateToken}=require('../middleware/auth')
const {auditedChange}=require('../utils/audit')
const {indexMatches}=require('./externalIdentity')
const {createOidcAuthorizationFlow}=require('./oidcAuthorizationFlow')
const ACTION='ACCOUNT_EXTERNAL_IDENTITY_LINKED',UNKNOWN='OIDC_LINK_OUTCOME_UNKNOWN'
const FIELDS=Object.freeze({apple:['authAppleIdentityHash','authAppleLinkAuditId'],microsoft:['authMicrosoftIdentityHash','authMicrosoftLinkAuditId']})
const INDEXES=Object.entries(FIELDS).map(([provider,[field]])=>({name:'external_identity_'+provider+'_v1',key:{[field]:1},unique:true,partialFilterExpression:{[field]:{$type:'string'}},collation:{locale:'simple'}}))
const fail=(code,status)=>Object.assign(Error(code),{code,status})
const denied=()=>fail('OIDC_ACCOUNT_UNAVAILABLE',401)
const reauth=()=>fail('OIDC_REAUTH_REQUIRED',403)
const unavailable=()=>fail('OIDC_ACCOUNT_FLOW_UNAVAILABLE',503)
const conflict=()=>fail('OIDC_IDENTITY_CONFLICT',409)
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(o,k))
const validId=s=>typeof s==='string'&&/^[a-f0-9]{24}(?![\s\S])/.test(s)
const validVersion=v=>Number.isSafeInteger(v)&&v>=0
const version=r=>r.tokenVersion===undefined?0:r.tokenVersion
const eligible=r=>r&&r.isActive===true&&['buyer','supplier'].includes(r.role)&&validVersion(version(r))
function scope(browserSecret,session){
 if(!exact(session,['id','tokenVersion'])||!validId(session.id)||!validVersion(session.tokenVersion))throw reauth()
 return {intent:'link',browserSecret,accountId:session.id,tokenVersion:session.tokenVersion}
}
async function requireIndexes(){
 let indexes
 try{indexes=await Supplier.collection.indexes({maxTimeMS:5000})}catch{throw unavailable()}
 if(!INDEXES.every(spec=>indexes.some(i=>indexMatches(i,spec))))throw unavailable()
}
async function auditClear(id){
 if(await AuditLog.exists({action:ACTION,targetType:'Supplier',targetId:id,$or:[{phase:'pending'},{phase:'failed',failure:{$in:[UNKNOWN,'GOOGLE_LINK_OUTCOME_UNKNOWN','PHONE_LINK_OUTCOME_UNKNOWN']}}]}).read('primary').maxTimeMS(5000))throw unavailable()
}
function createOidcAccountFlow(options={}){
 const {provider,clientId}=options
 if(!Object.prototype.hasOwnProperty.call(FIELDS,provider))throw unavailable()
 const [field,receipt]=FIELDS[provider],flow=createOidcAuthorizationFlow(options)
 // Client identifier is included because subjects are application-scoped.
 const hash=proof=>createHash('sha256').update(JSON.stringify([provider,clientId,proof.issuer,proof.subject])).digest('hex')
 const selection='_id role isActive profilePending +tokenVersion +'+field+' +'+receipt
 async function current(id,password=false){
   const r=await Supplier.findById(id).select(selection+(password?' +password':'')).read('primary').maxTimeMS(5000).lean()
   return eligible(r)?r:null
 }
 async function requireSession(ctx,password=false){
   const r=await current(ctx.accountId,password)
   if(!r||version(r)!==ctx.tokenVersion)throw reauth()
   return r
 }
 async function beginLogin(browserSecret){
   await requireIndexes()
   return flow.begin({intent:'login',browserSecret})
 }
 async function beginLink(browserSecret,session){
   const ctx=scope(browserSecret,session),r=await requireSession(ctx)
   await requireIndexes();await auditClear(r._id)
   if(r[field]!==undefined||r[receipt]!==undefined)throw conflict()
   return flow.begin(ctx)
 }
 async function completeLink(input){
   if(!exact(input,['state','code','browserSecret','session','password']))throw reauth()
   const ctx=scope(input.browserSecret,input.session)
   if(typeof input.password!=='string'||!input.password||Buffer.byteLength(input.password,'utf8')>72)throw reauth()
   const r=await requireSession(ctx)
   await requireIndexes();await auditClear(r._id)
   const proof=await flow.complete({state:input.state,code:input.code,context:ctx}),key=hash(proof)
   const fresh=await requireSession(ctx,true)
   if(fresh.role!==r.role||typeof fresh.password!=='string'||!await bcrypt.compare(input.password,fresh.password))throw reauth()
   if(fresh[field]!==undefined||fresh[receipt]!==undefined)throw conflict()
   await requireIndexes();await auditClear(r._id)
   const {result}=await auditedChange({action:ACTION,targetType:'Supplier',targetId:r._id,actor:{id:r._id,role:r.role},details:{provider}},async event=>{
     let result
     try{
       const filter={_id:r._id,role:r.role,isActive:true,password:fresh.password,[field]:{$exists:false},[receipt]:{$exists:false},
         ...(ctx.tokenVersion===0?{$or:[{tokenVersion:0},{tokenVersion:{$exists:false}}]}:{tokenVersion:ctx.tokenVersion})}
       result=await Supplier.updateOne(filter,{$set:{[field]:key,[receipt]:String(event._id)}},{runValidators:true,collation:{locale:'simple'},writeConcern:{w:'majority',j:true},maxTimeMS:5000})
     }catch(e){if(e?.code===11000)throw conflict();throw fail(UNKNOWN,503)}
     if(!result.acknowledged)throw fail(UNKNOWN,503)
     if(result.matchedCount!==1)throw conflict()
     return {id:String(r._id),provider,linked:true}
   })
   return result
 }
 async function completeLogin(input){
   if(!exact(input,['state','code','browserSecret']))throw denied()
   await requireIndexes()
   const key=hash(await flow.complete({state:input.state,code:input.code,context:{intent:'login',browserSecret:input.browserSecret}}))
   const row=await Supplier.findOne({[field]:key}).collation({locale:'simple'}).select(selection).read('primary').maxTimeMS(5000).lean()
   if(!eligible(row)||row[field]!==key||!validId(row[receipt]))throw denied()
   await auditClear(row._id)
   const event=await AuditLog.findOne({_id:row[receipt],action:ACTION,targetType:'Supplier',targetId:row._id,phase:'completed','details.provider':provider,'performedBy.id':row._id}).read('primary').maxTimeMS(5000).lean()
   if(!event||event.action!==ACTION||event.targetType!=='Supplier'||event.phase!=='completed'||event.details?.provider!==provider||String(event.targetId)!==String(row._id)||String(event.performedBy?.id)!==String(row._id))throw denied()
   await requireIndexes();await auditClear(row._id)
   const last=await current(row._id)
   if(!last||last.role!==row.role||version(last)!==version(row)||last[field]!==key||last[receipt]!==row[receipt])throw denied()
   return {token:generateToken(last),account:{id:String(last._id),role:last.role,profilePending:Boolean(last.profilePending)}}
 }
 return Object.freeze({beginLogin,beginLink,completeLogin,completeLink})
}
module.exports={INDEXES,createOidcAccountFlow,ACTION,UNKNOWN}
