// Internal persistent one-time Google challenge. No HTTP routes or account issuance.
const {randomBytes,createHash}=require('node:crypto')
const COLLECTION='google_auth_challenges_v1'
const TTL_INDEX='google_challenge_expiry_v1'
const TTL_MS=300000
const pattern=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const valid=v=>typeof v==='string'&&pattern.test(v)
const hash=v=>createHash('sha256').update(v).digest('hex')
const random=()=>randomBytes(32).toString('base64url')
const invalid=()=>Object.assign(new Error('GOOGLE_CHALLENGE_INVALID'),{status:401,code:'GOOGLE_CHALLENGE_INVALID'})
const unavailable=()=>Object.assign(new Error('GOOGLE_CHALLENGE_UNAVAILABLE'),{status:503,code:'GOOGLE_CHALLENGE_UNAVAILABLE'})
const write={writeConcern:{w:'majority',j:true},maxTimeMS:5000}
function scope(context){
 if(!context||typeof context!=='object'||Array.isArray(context)||!valid(context.browserSecret))throw invalid()
 const exact=(keys)=>Object.keys(context).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(context,k))
 if(context.intent==='login'&&exact(['intent','browserSecret']))return {browserHash:hash(context.browserSecret),intent:'login'}
 if(context.intent==='link'&&exact(['intent','browserSecret','accountId','tokenVersion'])&&typeof context.accountId==='string'&&/^[a-f0-9]{24}(?![\s\S])/.test(context.accountId)&&Number.isSafeInteger(context.tokenVersion)&&context.tokenVersion>=0)
   return {browserHash:hash(context.browserSecret),intent:'link',accountId:context.accountId,tokenVersion:context.tokenVersion}
 throw invalid()
}
function createGoogleChallenges({collection,verify,clock=Date.now}={}){
 if(!collection||typeof verify!=='function'||typeof clock!=='function')throw unavailable()
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<=0||t>8640000000000000-TTL_MS)throw unavailable();return new Date(t)}
 async function ready(){
   let indexes;try{indexes=await collection.indexes({maxTimeMS:5000})}catch{throw unavailable()}
   if(!indexes.some(i=>i.name===TTL_INDEX&&i.expireAfterSeconds===0&&i.key?.expiresAt===1&&Object.keys(i.key).length===1&&!i.partialFilterExpression&&!i.sparse))throw unavailable()
 }
 async function issue(context){
   const bound=scope(context);await ready()
   const id=random(),nonce=random(),issuedAt=now(),expiresAt=new Date(issuedAt.getTime()+TTL_MS)
   try{const r=await collection.insertOne({_id:hash(id),...bound,nonce,issuedAt,expiresAt},write);if(!r.acknowledged)throw unavailable()}catch{throw unavailable()}
   return {id,nonce,expiresAt:expiresAt.toISOString()}
 }
 async function consume({id,token,context}={}){
   if(!valid(id)||typeof token!=='string'||!token||token.length>16384)throw invalid()
   const bound=scope(context);await ready()
   const selector={_id:hash(id),...bound}
   let row
   try{row=await collection.findOne({...selector,expiresAt:{$gt:now()}},{readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}})}catch{throw unavailable()}
   if(!row||!valid(row.nonce)||!(row.issuedAt instanceof Date)||!(row.expiresAt instanceof Date)||
     !Number.isFinite(row.issuedAt.getTime())||!Number.isFinite(row.expiresAt.getTime())||row.expiresAt.getTime()-row.issuedAt.getTime()!==TTL_MS||row.issuedAt>now()||
     Object.entries(bound).some(([k,v])=>row[k]!==v))throw invalid()
   const proof=await verify(token,row.nonce)
   if(!proof||proof.provider!=='google'||typeof proof.subject!=='string'||! /^[\x21-\x7e]{1,255}(?![\s\S])/.test(proof.subject))throw invalid()
   // Acknowledged atomic deletion is the sole gate to releasing verified proof.
   // If deletion outcome is ambiguous, never return a proof; start a new challenge.
   let result
   try{result=await collection.deleteOne({...selector,nonce:row.nonce,issuedAt:row.issuedAt,expiresAt:{$eq:row.expiresAt,$gt:now()}},{...write,collation:{locale:'simple'}})}catch{throw unavailable()}
   if(!result.acknowledged)throw unavailable()
   if(result.deletedCount!==1)throw invalid()
   return Object.freeze({provider:'google',subject:proof.subject})
 }
 return Object.freeze({issue,consume})
}
module.exports={COLLECTION,TTL_INDEX,TTL_MS,createGoogleChallenges}
