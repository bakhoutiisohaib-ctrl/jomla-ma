// Internal SMS challenge engine. No public route or default delivery provider.
const {randomBytes,randomInt,createHmac,timingSafeEqual}=require('node:crypto')
const COLLECTION='phone_auth_challenges_v1',TTL_INDEX='phone_challenge_retention_v1'
const TTL_MS=300000,RETENTION_MS=900000,MAX_ATTEMPTS=5
const part=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const idPattern=/^[a-f0-9]{24}(?![\s\S])/
const hex=/^[a-f0-9]{64}(?![\s\S])/
const invalid=()=>Object.assign(Error('PHONE_PROOF_INVALID'),{status:401,code:'PHONE_PROOF_INVALID'})
const unavailable=()=>Object.assign(Error('PHONE_PROOF_UNAVAILABLE'),{status:503,code:'PHONE_PROOF_UNAVAILABLE'})
const limited=()=>Object.assign(Error('PHONE_RATE_LIMITED'),{status:429,code:'PHONE_RATE_LIMITED'})
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(o,k))
function normalizePhone(value){
 if(typeof value!=='string'||value.length>32||! /^[+0-9 -]+(?![\s\S])/.test(value))throw invalid()
 const v=value.replace(/[ -]/g,'')
 const canonical=/^0[67][0-9]{8}(?![\s\S])/.test(v)?'+212'+v.slice(1):v
 if(!/^\+212[67][0-9]{8}(?![\s\S])/.test(canonical))throw invalid()
 return canonical
}
function createPhoneChallenges({collection,key,deliver,clock=Date.now}={}){
 if(!collection||!Buffer.isBuffer(key)||key.length<32||typeof deliver!=='function'||typeof clock!=='function')throw unavailable()
 const secret=Buffer.from(key)
 const h=(...parts)=>createHmac('sha256',secret).update(JSON.stringify(parts)).digest('hex')
 const now=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<=0||n>8640000000000000-RETENTION_MS)throw unavailable();return n}
 const writes={writeConcern:{w:'majority',j:true},maxTimeMS:5000,collation:{locale:'simple'}}
 async function ready(){
   let ix;try{ix=await collection.indexes({maxTimeMS:5000})}catch{throw unavailable()}
   if(!ix.some(i=>i.name===TTL_INDEX&&i.expireAfterSeconds===0&&i.key?.retentionUntil===1&&Object.keys(i.key).length===1&&!i.sparse&&!i.unique&&!i.partialFilterExpression))throw unavailable()
 }
 function scope(context){
   if(!context||typeof context.browserSecret!=='string'||!part.test(context.browserSecret))throw invalid()
   if(context.intent==='login'&&exact(context,['intent','browserSecret']))return h('scope',context.intent,context.browserSecret)
   if(context.intent==='link'&&exact(context,['intent','browserSecret','accountId','tokenVersion'])&&typeof context.accountId==='string'&&idPattern.test(context.accountId)&&Number.isSafeInteger(context.tokenVersion)&&context.tokenVersion>=0)return h('scope',context.intent,context.browserSecret,context.accountId,context.tokenVersion)
   throw invalid()
 }
 async function issue({phone,context}={}){
   const subject=normalizePhone(phone),scopeHash=scope(context)
   await ready()
   const t=now(),id=randomBytes(32).toString('base64url'),code=String(randomInt(1000000)).padStart(6,'0')
   const row={_id:h('phone',subject),challengeHash:h('challenge',id),scopeHash,codeHash:h('code',id,code),issuedAt:new Date(t),expiresAt:new Date(t+TTL_MS),retentionUntil:new Date(t+RETENTION_MS),attempts:0,state:'sending'}
   // One issuance per number per 15 minutes, across browsers and service instances.
   // No upsert replacement of a live record, even after successful consumption.
   try{
     const r=await collection.replaceOne({_id:row._id,retentionUntil:{$lte:new Date(t)}},row,{...writes,upsert:true})
     if(!r.acknowledged||r.matchedCount+r.upsertedCount!==1)throw unavailable()
   }catch(e){if(e?.code===11000)throw limited();throw unavailable()}
   const signal=AbortSignal.timeout(5000)
   try{
     const sent=await Promise.race([
       Promise.resolve().then(()=>deliver({phone:subject,code,signal})),
       new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(unavailable()),{once:true}))
     ])
     if(signal.aborted||sent?.accepted!==true)throw unavailable()
     const r=await collection.updateOne({_id:row._id,challengeHash:row.challengeHash,state:'sending',expiresAt:{$gt:new Date(now())}},{$set:{state:'ready'}},writes)
     if(!r.acknowledged||r.matchedCount!==1)throw unavailable()
   }catch{throw unavailable()}
   return {id,expiresAt:row.expiresAt.toISOString()}
 }
 async function consume({phone,id,code,context}={}){
   const subject=normalizePhone(phone),scopeHash=scope(context)
   if(typeof id!=='string'||!part.test(id)||typeof code!=='string'||!/^[0-9]{6}(?![\s\S])/.test(code))throw invalid()
   await ready()
   const selector={_id:h('phone',subject),challengeHash:h('challenge',id),scopeHash,state:'ready'}
   for(let i=0;i<MAX_ATTEMPTS+1;i++){
     let row
     try{row=await collection.findOne({...selector,expiresAt:{$gt:new Date(now())},attempts:{$lt:MAX_ATTEMPTS}},{readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}})}catch{throw unavailable()}
     if(!row||row._id!==selector._id||row.challengeHash!==selector.challengeHash||row.scopeHash!==scopeHash||row.state!=='ready'||!Number.isInteger(row.attempts)||row.attempts<0||row.attempts>=MAX_ATTEMPTS||typeof row.codeHash!=='string'||!hex.test(row.codeHash)||!(row.issuedAt instanceof Date)||!(row.expiresAt instanceof Date)||!(row.retentionUntil instanceof Date)||row.expiresAt-row.issuedAt!==TTL_MS||row.retentionUntil-row.issuedAt!==RETENTION_MS||row.issuedAt>new Date(now()))throw invalid()
     const match=timingSafeEqual(Buffer.from(row.codeHash,'hex'),Buffer.from(h('code',id,code),'hex'))
     let r
     try{r=await collection.updateOne({...selector,attempts:row.attempts,codeHash:row.codeHash,expiresAt:{$eq:row.expiresAt,$gt:new Date(now())}},{$inc:{attempts:1},...(match?{$set:{state:'consumed'},$unset:{codeHash:''}}:{})},writes)}catch{throw unavailable()}
     if(!r.acknowledged)throw unavailable()
     if(r.matchedCount!==1)continue
     if(!match)throw invalid()
     return Object.freeze({provider:'phone',subject})
   }
   throw invalid()
 }
 return Object.freeze({issue,consume})
}
module.exports={COLLECTION,TTL_INDEX,TTL_MS,RETENTION_MS,MAX_ATTEMPTS,normalizePhone,createPhoneChallenges}
