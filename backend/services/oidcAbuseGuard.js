'use strict'
// Shared conservative fixed UTC-window budget. Reservations are never refunded.
// Both providers and all worker processes must share this collection and key.
const {createHmac}=require('node:crypto')
const {ipScope}=require('./phoneAbuseGuard')
const COLLECTION='oidc_abuse_counters_v1',TTL_INDEX='oidc_abuse_expiry_v1'
const WINDOW=900000,RETENTION=86400000
const LIMITS=Object.freeze({begin:Object.freeze({global:60,ip:8}),callback:Object.freeze({global:120,ip:20}),complete:Object.freeze({global:120,ip:20})})
const fail=(status=503)=>Object.assign(Error(status===429?'OIDC_RATE_LIMITED':'OIDC_ABUSE_UNAVAILABLE'),{status})
function ttlMatches(i){return i?.name===TTL_INDEX&&i.expireAfterSeconds===0&&Object.keys(i.key||{}).length===1&&i.key.expiresAt===1&&!i.unique&&!i.sparse&&!i.hidden&&!i.partialFilterExpression&&(!i.collation||i.collation.locale==='simple')}
function createOidcAbuseGuard({collection,key,clock=Date.now}={}){
 if(collection?.collectionName!==COLLECTION||!Buffer.isBuffer(key)||key.length!==32||typeof clock!=='function')throw fail()
 const secret=Buffer.from(key)
 const write={writeConcern:{w:'majority',j:true,wtimeoutMS:5000},maxTimeMS:5000,collation:{locale:'simple'}}
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<=0||t>8640000000000000-2*RETENTION)throw fail();return t}
 async function reserve(action,kind,subject,start,limit){
  const _id=createHmac('sha256',secret).update(JSON.stringify(['jomla-oidc-abuse-v1',action,kind,subject,start])).digest('hex')
  const expiresAt=new Date(start+WINDOW+RETENTION)
  const filter={_id,version:1,expiresAt,count:{$gte:1,$lt:limit},$expr:{$and:[{$eq:[{$type:'$version'},'int']},{$eq:[{$type:'$count'},'int']},{$eq:[{$type:'$expiresAt'},'date']}]}}
  async function increment(){
   const r=await collection.updateOne(filter,{$inc:{count:1}},write)
   if(r.acknowledged!==true||r.upsertedCount!==0||![0,1].includes(r.matchedCount)||r.modifiedCount!==r.matchedCount)throw fail()
   return r.matchedCount===1
  }
  if(await increment())return
  try{
   const r=await collection.insertOne({_id,version:1,expiresAt,count:1},{writeConcern:write.writeConcern})
   if(r.acknowledged!==true||r.insertedId!==_id)throw fail()
  }catch(e){
   if(e?.code!==11000)throw e
   // Competing insert or exhausted/malformed row: never reset it.
   if(!await increment())throw fail(429)
  }
 }
 return async function guard({action,ip}={}){
  try{
   if(!Object.hasOwn(LIMITS,action))throw fail()
   const address=ipScope(ip),start=Math.floor(now()/WINDOW)*WINDOW
   const indexes=await collection.indexes({maxTimeMS:5000,readPreference:'primary'})
   if(!indexes.some(ttlMatches)||indexes.some(i=>Object.hasOwn(i,'expireAfterSeconds')&&!ttlMatches(i)))throw fail()
   const limits=LIMITS[action]
   // Global first bounds new IP rows even if a later reservation fails.
   await reserve(action,'global','all',start,limits.global)
   await reserve(action,'ip',address,start,limits.ip)
   if(Math.floor(now()/WINDOW)*WINDOW!==start)throw fail()
  }catch(e){throw fail(e?.status===429?429:503)}
 }
}
module.exports={COLLECTION,TTL_INDEX,WINDOW,RETENTION,LIMITS,ttlMatches,createOidcAbuseGuard}
