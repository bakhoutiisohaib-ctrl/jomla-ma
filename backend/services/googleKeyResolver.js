// Fixed Google OIDC JWKS origin. No token, user data, or caller URL is sent.
const {createPublicKey}=require('node:crypto')
const JWKS_URL='https://www.googleapis.com/oauth2/v3/certs'
const MAX_BYTES=65536,MAX_KEYS=32,MAX_AGE=3600,REFRESH_MS=30000,TIMEOUT_MS=5000
const kidPattern=/^[A-Za-z0-9_-]{1,128}(?![\s\S])/
const b64=/^[A-Za-z0-9_-]+(?![\s\S])/
const unavailable=()=>Object.assign(new Error('GOOGLE_KEYS_UNAVAILABLE'),{status:503,code:'GOOGLE_KEYS_UNAVAILABLE'})
function lifetime(headers){
 const cc=headers.get('cache-control')||''
 const directives=cc.split(',').map(x=>x.trim().toLowerCase())
 if(directives.some(x=>/^(no-cache|no-store)(?:=|$)/.test(x)))return 0
 const max=directives.filter(x=>/^max-age(?:\s*=|$)/.test(x))
 if(max.length!==1)return 0
 const match=/^max-age\s*=\s*"?([0-9]{1,10})"?$/.exec(max[0])
 if(!match)return 0
 const age=headers.get('age')||'0'
 if(!/^[0-9]{1,10}$/.test(age))return 0
 return Math.max(0,Math.min(MAX_AGE,Number(match[1])-Number(age)))*1000
}
function parseKeys(data){
 if(!data||!Array.isArray(data.keys)||!data.keys.length||data.keys.length>MAX_KEYS)throw unavailable()
 const keys=new Map()
 for(const k of data.keys){
   if(!k||typeof k.kid!=='string'||!kidPattern.test(k.kid)||keys.has(k.kid)||
     k.kty!=='RSA'||(k.alg!==undefined&&k.alg!=='RS256')||(k.use!==undefined&&k.use!=='sig')||
     (k.key_ops!==undefined&&(!Array.isArray(k.key_ops)||!k.key_ops.includes('verify')))||
     typeof k.n!=='string'||k.n.length>1024||!b64.test(k.n)||typeof k.e!=='string'||k.e.length>16||!b64.test(k.e))throw unavailable()
   if(['d','p','q','dp','dq','qi','oth'].some(f=>Object.prototype.hasOwnProperty.call(k,f)))throw unavailable()
   const pub=createPublicKey({key:{kty:'RSA',n:k.n,e:k.e},format:'jwk'})
   if(pub.asymmetricKeyType!=='rsa'||pub.asymmetricKeyDetails.modulusLength<2048)throw unavailable()
   keys.set(k.kid,Object.freeze({kid:k.kid,kty:'RSA',alg:'RS256',use:'sig',n:k.n,e:k.e}))
 }
 return keys
}
function createGoogleKeyResolver({fetchImpl=globalThis.fetch,clock=()=>Number(process.hrtime.bigint()/1000000n)}={}){
 if(typeof fetchImpl!=='function'||typeof clock!=='function')throw unavailable()
 let cache=null,inFlight=null,nextAttempt=-Infinity,lastFailure=false,lastTime=-Infinity
 function now(){
   const t=clock()
   if(!Number.isSafeInteger(t)||t<0||t<lastTime)throw unavailable()
   lastTime=t;return t
 }
 async function download(){
   const started=now(),signal=AbortSignal.timeout(TIMEOUT_MS)
   let response,reader
   try{
     response=await fetchImpl(JWKS_URL,{method:'GET',redirect:'error',credentials:'omit',headers:{Accept:'application/json'},signal})
     if(response.status!==200||response.redirected||response.url!==JWKS_URL||
       !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')||!response.body)throw unavailable()
     const declared=response.headers.get('content-length')
     if(declared!==null&&(!/^[0-9]+$/.test(declared)||Number(declared)>MAX_BYTES))throw unavailable()
     reader=response.body.getReader()
     const parts=[];let size=0
     while(true){
       const {done,value}=await reader.read()
       if(done)break
       size+=value.byteLength;if(size>MAX_BYTES)throw unavailable()
       parts.push(Buffer.from(value))
     }
     const keys=parseKeys(JSON.parse(Buffer.concat(parts,size).toString('utf8')))
     const ttl=lifetime(response.headers)
     const completed=now()
     if(signal.aborted)throw unavailable()
     return {keys,expiresAt:Math.max(completed,started+ttl)}
   }catch{throw unavailable()}
   finally{
     try{if(reader){void reader.cancel().catch(()=>{});reader.releaseLock()}else if(response?.body)void response.body.cancel().catch(()=>{})}catch{}
   }
 }
 async function refresh(){
   if(inFlight)return inFlight
   const started=now()
   if(started<nextAttempt)throw unavailable()
   nextAttempt=started+REFRESH_MS
   inFlight=(async()=>{
     try{const fresh=await download();cache=fresh;lastFailure=false;return fresh}
     catch{lastFailure=true;throw unavailable()}
   })()
   try{return await inFlight}finally{inFlight=null}
 }
 return async function resolveKey(kid){
   if(typeof kid!=='string'||!kidPattern.test(kid))return null
   const t=now()
   if(cache&&t<cache.expiresAt&&cache.keys.has(kid))return cache.keys.get(kid)
   if(inFlight){const fresh=await inFlight;return fresh.keys.get(kid)||null}
   if(t<nextAttempt){
     if(lastFailure||!cache||t>=cache.expiresAt)throw unavailable()
     return null
   }
   const fresh=await refresh()
   return fresh.keys.get(kid)||null
 }
}
module.exports={JWKS_URL,MAX_BYTES,REFRESH_MS,createGoogleKeyResolver}
