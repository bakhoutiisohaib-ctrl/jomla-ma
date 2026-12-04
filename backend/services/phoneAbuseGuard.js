'use strict'
// Fixed UTC windows; reservations are never refunded. Conservative pilot
// limits, not a claim of consecutive-failure/NIST compliance.
const {createHmac}=require('node:crypto')
const {isIP}=require('node:net')
const {normalizePhone}=require('./phoneChallenges')
const COLLECTION='phone_abuse_counters_v1',TTL_INDEX='phone_abuse_expiry_v1'
const DAY=86400000,SHORT=900000
const unavailable=()=>Object.assign(Error('PHONE_ABUSE_UNAVAILABLE'),{status:503})
const limited=()=>Object.assign(Error('PHONE_RATE_LIMITED'),{status:429})
const part=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const accountPattern=/^[a-f0-9]{24}(?![\s\S])/
function ipScope(ip){
 if(typeof ip!=='string'||ip.length>64||ip.includes('%'))throw unavailable()
 if(isIP(ip)===4)return ip
 if(isIP(ip)!==6)throw unavailable()
 const canonical=new URL('http://['+ip+']/').hostname.slice(1,-1)
 const [left,right]=canonical.split('::')
 const a=left?left.split(':'):[],b=right?right.split(':'):[]
 const words=right===undefined?a:[...a,...Array(8-a.length-b.length).fill('0'),...b]
 if(words.length!==8)throw unavailable()
 const n=words.map(x=>parseInt(x,16))
 if(n.slice(0,5).every(x=>x===0)&&n[5]===65535)return [n[6]>>8,n[6]&255,n[7]>>8,n[7]&255].join('.')
 return n.slice(0,4).map(x=>x.toString(16)).join(':')+'::/64'
}
function ttlMatches(i){return i.name===TTL_INDEX&&i.expireAfterSeconds===0&&Object.keys(i.key||{}).length===1&&i.key.expiresAt===1&&!i.unique&&!i.sparse&&!i.partialFilterExpression}
function createPhoneAbuseGuard({collection,key,clock=Date.now}={}){
 if(collection?.collectionName!==COLLECTION||!Buffer.isBuffer(key)||key.length!==32||typeof clock!=='function')throw unavailable()
 const secret=Buffer.from(key)
 const digest=(...v)=>createHmac('sha256',secret).update(JSON.stringify(v)).digest('hex')
 const writes={writeConcern:{w:'majority',j:true},maxTimeMS:5000,collation:{locale:'simple'}}
 async function reserve(kind,subject,window,limit,t){
   const start=Math.floor(t/window)*window,expiresAt=new Date(start+window+DAY)
   const _id=digest('v1',kind,subject,start)
   const filter={_id,version:1,expiresAt,count:{$type:'int',$gte:0,$lt:limit}}
   let r
   try{
     try{r=await collection.updateOne(filter,{$inc:{count:1},$setOnInsert:{version:1,expiresAt}},{...writes,upsert:true})}
     catch(e){if(e?.code!==11000)throw e;r=await collection.updateOne(filter,{$inc:{count:1}},{...writes,upsert:false})}
     if(!r.acknowledged)throw unavailable()
     if(r.matchedCount+r.upsertedCount!==1)throw limited()
     if(r.modifiedCount+r.upsertedCount!==1)throw unavailable()
   }catch(e){if(e?.status===429)throw limited();throw unavailable()}
 }
 return async function guard({ip,browserSecret,phone,accountId,begin}={}){
   const subject=normalizePhone(phone),address=ipScope(ip)
   if(typeof begin!=='boolean'||typeof browserSecret!=='string'||!part.test(browserSecret)||
      (accountId!==undefined&&(typeof accountId!=='string'||!accountPattern.test(accountId))))throw unavailable()
   const t=clock()
   if(!Number.isSafeInteger(t)||t<=0||t>8640000000000000-3*DAY)throw unavailable()
   let indexes
   try{indexes=await collection.indexes({maxTimeMS:5000})}catch{throw unavailable()}
   if(!indexes.some(ttlMatches))throw unavailable()
   const action=begin?'issue':'complete'
   // Global reservation first limits cardinality, including partial failures.
   await reserve(action+':global','all',SHORT,begin?60:120,t)
   await reserve(action+':ip',address,SHORT,begin?8:20,t)
   await reserve(action+':browser',browserSecret,DAY,begin?6:20,t)
   await reserve(action+':phone',subject,DAY,begin?4:10,t)
   if(accountId!==undefined)await reserve(action+':account',accountId,DAY,begin?4:10,t)
 }
}
module.exports={COLLECTION,TTL_INDEX,DAY,SHORT,ipScope,ttlMatches,createPhoneAbuseGuard}
