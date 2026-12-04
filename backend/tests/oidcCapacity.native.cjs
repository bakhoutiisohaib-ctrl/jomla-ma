// Real local Unix sockets, synthetic upstream and simulated monotonic time only.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {randomBytes,generateKeyPairSync}=require('node:crypto')
const {createOidcBrokerTransport}=require('../services/oidcBrokerTransport')
const {createOidcIpcBroker,createOidcIpcClient}=require('../services/oidcIpc')
test('Apple pilot: bounded requests over real Unix IPC and provider overload backoff',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'oidc-capacity-'))
 const socketPath=path.join(dir,'s'),key=randomBytes(32),provider='apple'
 const jwk={...generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256',use:'sig'}
 let t=0,calls=0,overload=false
 const transport=createOidcBrokerTransport({provider,clientId:'lab.invalid',redirectUri:'https://example.test/callback',appleCapacityPilot:true,clock:()=>t,fetchImpl:async(url,options)=>{
  assert.equal(url,'https://appleid.apple.com/auth/keys');assert.equal(options.method,'GET');calls++
  const r=new Response(JSON.stringify(overload?{}:{keys:[jwk]}),{status:overload?429:200,headers:{'content-type':'application/json','cache-control':'no-store',...(overload?{'retry-after':'120'}:{})}})
  Object.defineProperty(r,'url',{value:url});return r
 }})
 const broker=createOidcIpcBroker({socketPath,key,provider,transport})
 try{
  await broker.start()
  const c=createOidcIpcClient({socketPath,key,provider})
  const denied=()=>assert.rejects(c.resolveKey('fixture'),{code:'OIDC_IPC_UNAVAILABLE'})
  await denied();assert.equal(calls,0)
  for(let i=0;i<6;i++){
   t=60000+i*10000
   const results=await Promise.allSettled(Array.from({length:8},()=>c.resolveKey('fixture')))
   const ok=results.filter(r=>r.status==='fulfilled')
   assert.equal(ok.length,1);assert.equal(ok[0].value.n,jwk.n)
   assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='OIDC_IPC_UNAVAILABLE').length,7)
   assert.equal(calls,i+1)
  }
  t=119999;await denied();assert.equal(calls,6)
  t=120000;overload=true;await denied();assert.equal(calls,7)
  t=239999;overload=false;await denied();assert.equal(calls,7)
  t=240000;assert.equal((await c.resolveKey('fixture')).n,jwk.n);assert.equal(calls,8)
  console.log('Six fresh lookups, 42 concurrent refusals; 120-second upstream backoff verified')
 }finally{await broker.close();await fs.rmdir(dir)}
})
