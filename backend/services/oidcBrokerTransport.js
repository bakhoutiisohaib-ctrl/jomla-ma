// Broker-side OIDC transport candidate. NOT an API route or an isolation boundary.
// Inject fetch only in the dedicated broker process; never wire this in API startup.
const {createPublicKey}=require('node:crypto')
const MAX_BYTES=65536,TIMEOUT=5000,REFRESH=30000,PILOT_SPACING=10000,PILOT_WINDOW=60000
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?![\s\S])/
const kidPattern=/^[A-Za-z0-9_-]{1,128}(?![\s\S])/
const b64=/^[A-Za-z0-9_-]+(?![\s\S])/
const unavailable=()=>Object.assign(Error('OIDC_TRANSPORT_UNAVAILABLE'),{code:'OIDC_TRANSPORT_UNAVAILABLE',status:503})
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
function createOidcBrokerTransport({provider,tenant,microsoftCommon=false,clientId,redirectUri,fetchImpl,appleCapacityPilot=false,pilotGuard,clock=()=>Number(process.hrtime.bigint()/1000000n)}={}){
 const ms=provider==='microsoft'
 if(typeof microsoftCommon!=='boolean'||(microsoftCommon&&(!ms||tenant!=='common')))throw unavailable()
 if(pilotGuard!==undefined&&(!appleCapacityPilot||!pilotGuard||typeof pilotGuard.begin!=='function'))throw unavailable()
 if(typeof appleCapacityPilot!=='boolean'||(appleCapacityPilot&&provider!=='apple'))throw unavailable()
 if(!['apple','microsoft'].includes(provider)||typeof fetchImpl!=='function'||typeof clock!=='function'||typeof clientId!=='string'||(ms?((!microsoftCommon&&(typeof tenant!=='string'||!uuid.test(tenant)))||!uuid.test(clientId)):(!/^[A-Za-z0-9.-]{1,255}(?![\s\S])/.test(clientId)||tenant!==undefined)))throw unavailable()
 let redirect
 try{redirect=new URL(redirectUri)}catch{throw unavailable()}
 if(redirect.protocol!=='https:'||redirect.href!==redirectUri||redirect.username||redirect.password||redirect.search||redirect.hash)throw unavailable()
 const root=ms?'https://login.microsoftonline.com/'+tenant:'https://appleid.apple.com'
 const tokenUrl=root+(ms?'/oauth2/v2.0/token':'/auth/token')
 const keysUrl=root+(ms?'/discovery/v2.0/keys':'/auth/keys')
 let last=-1,cache=null,inFlight=null,next=0
 const attempts=[]
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<last||t<0)throw unavailable();last=t;return t}
 // Disabled by default. The pilot is a bounded capacity experiment, not
 // approval for a live provider quota. Start cold after every new instance.
 if(appleCapacityPilot)next=now()+PILOT_WINDOW
 function admit(t){
  if(appleCapacityPilot){
   while(attempts.length&&attempts[0]<=t-PILOT_WINDOW)attempts.shift()
   if(attempts.length>=6)throw unavailable()
   attempts.push(t)
  }
  next=t+REFRESH
 }
 // Respect upstream overload hints for the disabled-by-default pilot.
 // Use server Date when supplied; without a trustworthy date, fail closed
 // rather than shorten an absolute Retry-After using a skewed local clock.
 function overloadDelay(headers){
  const raw=headers.get('retry-after')
  if(raw===null)return REFRESH
  if(/^[0-9]+(?![\s\S])/.test(raw)){
   const ms=Number(raw)*1000
   return Number.isSafeInteger(ms)?Math.max(REFRESH,ms):Infinity
  }
  const format=/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [0-9]{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/
  const date=headers.get('date')||''
  if(!format.test(raw)||!format.test(date))return Infinity
  const until=Date.parse(raw),base=Date.parse(date)
  if(!Number.isFinite(until)||!Number.isFinite(base)||new Date(until).toUTCString()!==raw||new Date(base).toUTCString()!==date)return Infinity
  return Math.max(REFRESH,until-base)
 }
 async function json(url,body){
  const signal=AbortSignal.timeout(TIMEOUT)
  let response,reader
  try{
   response=await fetchImpl(url,{method:body===undefined?'GET':'POST',redirect:'error',credentials:'omit',cache:'no-store',signal,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/x-www-form-urlencoded'})},...(body===undefined?{}:{body})})
   if(appleCapacityPilot&&url===keysUrl&&!response.redirected&&response.url===url&&[429,503].includes(response.status)){
    const deadline=now()+overloadDelay(response.headers)
    next=Math.max(next,Number.isSafeInteger(deadline)?deadline:Infinity)
   }
   if(response.status!==200||response.redirected||response.url!==url||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')||!response.body)throw unavailable()
   const declared=response.headers.get('content-length')
   if(declared!==null&&(!/^[0-9]+(?![\s\S])/.test(declared)||Number(declared)>MAX_BYTES))throw unavailable()
   reader=response.body.getReader();let size=0;const parts=[]
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)throw unavailable();parts.push(Buffer.from(value))}
   if(signal.aborted)throw unavailable()
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,size)))
   if(!data||typeof data!=='object'||Array.isArray(data))throw unavailable()
   return {data,headers:response.headers}
  }catch{throw unavailable()}finally{
   try{if(reader){void reader.cancel().catch(()=>{});reader.releaseLock()}else if(response?.body)void response.body.cancel().catch(()=>{})}catch{}
  }
 }
 async function exchange(input){
  if(!exact(input,['url','body','timeoutMs','maxBytes'])||input.url!==tokenUrl||input.timeoutMs!==TIMEOUT||input.maxBytes!==MAX_BYTES||typeof input.body!=='string'||input.body.length>32768)throw unavailable()
  const p=new URLSearchParams(input.body)
  const fields=['client_id','client_secret','grant_type','code','redirect_uri',...(ms?['code_verifier']:[])]
  if([...p].length!==fields.length||fields.some(f=>p.getAll(f).length!==1)||p.get('client_id')!==clientId||p.get('redirect_uri')!==redirectUri||p.get('grant_type')!=='authorization_code'||!/^[\x21-\x7e]{1,4096}(?![\s\S])/.test(p.get('code')||'')||!/^[\x21-\x7e]{1,4096}(?![\s\S])/.test(p.get('client_secret')||'')||(ms&&!/^[A-Za-z0-9_-]{43}(?![\s\S])/.test(p.get('code_verifier')||'')))throw unavailable()
  const {data}=await json(tokenUrl,p.toString())
  if(typeof data.id_token!=='string'||data.id_token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![\s\S])/.test(data.id_token)||Object.hasOwn(data,'error'))throw unavailable()
  return Object.freeze({status:200,idToken:data.id_token})
 }
 function parseKeys(data){
  if(!Array.isArray(data.keys)||!data.keys.length||data.keys.length>32)throw unavailable()
  const keys=new Map()
  for(const k of data.keys){
   if(!k||typeof k.kid!=='string'||!kidPattern.test(k.kid)||keys.has(k.kid)||k.kty!=='RSA'||(k.alg!==undefined&&k.alg!=='RS256')||(k.use!==undefined&&k.use!=='sig')||(k.key_ops!==undefined&&(!Array.isArray(k.key_ops)||!k.key_ops.includes('verify')))||typeof k.n!=='string'||k.n.length>1024||!b64.test(k.n)||typeof k.e!=='string'||k.e.length>16||!b64.test(k.e)||['d','p','q','dp','dq','qi','oth'].some(f=>Object.hasOwn(k,f)))throw unavailable()
   if(ms&&k.issuer!=='https://login.microsoftonline.com/{tenantid}/v2.0'){
    const prefix='https://login.microsoftonline.com/',suffix='/v2.0'
    if(typeof k.issuer!=='string'||!k.issuer.startsWith(prefix)||!k.issuer.endsWith(suffix)||!uuid.test(k.issuer.slice(prefix.length,-suffix.length))||(!microsoftCommon&&k.issuer!==root+suffix))throw unavailable()
   }
   const key=createPublicKey({key:{kty:'RSA',n:k.n,e:k.e},format:'jwk'})
   if(key.asymmetricKeyDetails.modulusLength<2048)throw unavailable()
   keys.set(k.kid,Object.freeze({kid:k.kid,kty:'RSA',alg:'RS256',use:'sig',n:k.n,e:k.e,...(ms?{issuer:k.issuer}:{})}))
  }
  return keys
 }
 function ttl(headers){
  const cc=(headers.get('cache-control')||'').toLowerCase().split(',').map(s=>s.trim())
  if(cc.some(x=>/^(no-store|no-cache)(?:=|$)/.test(x)))return 0
  const max=cc.filter(x=>/^max-age(?:\s*=|$)/.test(x))
  const m=max.length===1&&/^max-age\s*=\s*([0-9]{1,10})(?![\s\S])/.exec(max[0])
  const age=headers.get('age')||'0'
  return m&&/^[0-9]{1,10}(?![\s\S])/.test(age)?Math.max(0,Math.min(3600,Number(m[1])-Number(age)))*1000:0
 }
 async function resolveKey(kid){
  if(typeof kid!=='string'||!kidPattern.test(kid))return null
  const t=now()
  if(cache&&t<cache.expires&&cache.keys.has(kid))return cache.keys.get(kid)
  // An uncacheable response belongs only to the initiating request.
  // Concurrent waiters must not reuse it.
  if(inFlight){
   const fresh=await inFlight
   if(!fresh.shareable||now()>=fresh.expires)throw unavailable()
   return fresh.keys.get(kid)||null
  }
  if(t<next){if(!cache||t>=cache.expires)throw unavailable();return null}
  admit(t)
  let finish
  try{if(pilotGuard)finish=pilotGuard.begin(t)}catch{throw unavailable()}
  cache=null
  inFlight=(async()=>{
   try{
    const {data,headers}=await json(keysUrl)
    const keys=parseKeys(data),expires=t+ttl(headers),shareable=now()<expires
    const fresh={keys,expires,shareable}
    if(shareable)cache=fresh
    if(appleCapacityPilot){
     const completed=now()
     next=keys.has(kid)&&!shareable?completed+PILOT_SPACING:completed+REFRESH
    }
    if(finish){const save=finish;finish=null;save(next,now())}
    return fresh
   }catch{cache=null;if(appleCapacityPilot)next=Math.max(next,now()+REFRESH);if(finish){const save=finish;finish=null;try{save(next,now())}catch{next=Infinity}}else if(pilotGuard)next=Infinity;throw unavailable()}
  })()
  try{return (await inFlight).keys.get(kid)||null}finally{inFlight=null}
 }
 return Object.freeze({exchange,resolveKey})
}
module.exports={createOidcBrokerTransport}
