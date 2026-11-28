const {generateKeyPairSync,randomBytes}=require('node:crypto')
const jwt=require('jsonwebtoken')
const {JWKS_URL,MAX_BYTES,REFRESH_MS,createGoogleKeyResolver}=require('../services/googleKeyResolver')
const {createGoogleVerifier}=require('../services/googleIdentityVerifier')
const pair=()=>generateKeyPairSync('rsa',{modulusLength:2048})
const a=pair(),b=pair()
const key=(p,kid)=>({...p.publicKey.export({format:'jwk'}),kid,alg:'RS256',use:'sig'})
const A=key(a,'key-a'),B=key(b,'key-b')
const response=(keys=[A],headers={},options={})=>{
 const r=new Response(JSON.stringify({keys}),{status:200,headers:{'content-type':'application/json','cache-control':'public, max-age=3600',...headers},...options})
 Object.defineProperty(r,'url',{value:JWKS_URL});return r
}
let time,fetchImpl,resolve
beforeEach(()=>{time=1000;fetchImpl=jest.fn(async()=>response());resolve=createGoogleKeyResolver({fetchImpl,clock:()=>time})})
test('fixed origin, GET, no redirects or credentials, caches known key',async()=>{
 expect(await resolve('key-a')).toEqual(A);expect(await resolve('key-a')).toEqual(A)
 expect(fetchImpl).toHaveBeenCalledTimes(1)
 expect(fetchImpl).toHaveBeenCalledWith(JWKS_URL,expect.objectContaining({method:'GET',redirect:'error',credentials:'omit',signal:expect.anything()}))
})
test('unknown-kid flood is bounded and concurrent refresh is shared',async()=>{
 await resolve('key-a')
 await Promise.all(Array.from({length:30},(_,i)=>resolve('unknown-'+i)))
 expect(fetchImpl).toHaveBeenCalledTimes(1)
 time+=REFRESH_MS;fetchImpl.mockImplementation(async()=>response([A,B]))
 const results=await Promise.all(Array.from({length:20},()=>resolve('key-b')))
 expect(results.every(k=>k.kid==='key-b')).toBe(true);expect(fetchImpl).toHaveBeenCalledTimes(2)
})
test('expiry plus rotation replaces cache; removed key not retained',async()=>{
 fetchImpl.mockImplementationOnce(async()=>response([A],{'cache-control':'max-age=60','age':'10'}))
 await resolve('key-a');time+=49999;await resolve('key-a');expect(fetchImpl).toHaveBeenCalledTimes(1)
 time++;fetchImpl.mockImplementation(async()=>response([B]))
 expect(await resolve('key-a')).toBeNull();expect(await resolve('key-b')).toEqual(B)
})
test('maximum local cache age one hour',async()=>{
 fetchImpl.mockImplementation(async()=>response([A],{'cache-control':'max-age=999999'}))
 await resolve('key-a');time+=3600000;await resolve('key-a');expect(fetchImpl).toHaveBeenCalledTimes(2)
})
test.each(['no-store, max-age=3600','no-cache, max-age=3600','max-age=0','max-age=100, max-age=200','public'])('non-cacheable response %s not reused',async cc=>{
 fetchImpl.mockImplementation(async()=>response([A],{'cache-control':cc}))
 expect(await resolve('key-a')).toEqual(A)
 await expect(resolve('key-a')).rejects.toMatchObject({status:503});expect(fetchImpl).toHaveBeenCalledTimes(1)
})
test('expired keys never reused during outage; retry storm bounded',async()=>{
 fetchImpl.mockImplementationOnce(async()=>response([A],{'cache-control':'max-age=60'}))
 await resolve('key-a');time+=60000;fetchImpl.mockRejectedValue(Error('network detail'))
 await expect(resolve('key-a')).rejects.toMatchObject({status:503,message:'GOOGLE_KEYS_UNAVAILABLE'})
 await expect(resolve('key-a')).rejects.toMatchObject({status:503});expect(fetchImpl).toHaveBeenCalledTimes(2)
 time+=REFRESH_MS;fetchImpl.mockImplementation(async()=>response([B]));expect(await resolve('key-b')).toEqual(B)
})
test('known still-fresh key usable if unknown-key refresh fails',async()=>{
 await resolve('key-a');time+=REFRESH_MS;fetchImpl.mockRejectedValue(Error('network'))
 await expect(resolve('unknown')).rejects.toMatchObject({status:503})
 expect(await resolve('key-a')).toEqual(A)
})
test.each([[],[A,A],[{...A,alg:'HS256'}],[{...A,n:'bad'}],[{...A,d:'private'}],[{...A,kid:'x\n'}],Array(33).fill(A)].map(keys=>({keys})))('invalid key set rejected',async ({keys})=>{
 fetchImpl.mockImplementation(async()=>response(keys));await expect(resolve('key-a')).rejects.toMatchObject({status:503})
})
test('HTTP status, redirect, wrong origin and content type rejected',async()=>{
 for(const r of [response([A],{},{status:302}),response([A],{'content-type':'text/html'}),response()]){
  if(r.status===200&&r.headers.get('content-type')==='application/json')Object.defineProperty(r,'redirected',{value:true})
  const f=createGoogleKeyResolver({fetchImpl:async()=>r,clock:()=>time});await expect(f('key-a')).rejects.toMatchObject({status:503})
 }
})
test('declared and streamed body size bounded',async()=>{
 fetchImpl.mockImplementationOnce(async()=>response([A],{'content-length':String(MAX_BYTES+1)}))
 await expect(resolve('key-a')).rejects.toMatchObject({status:503})
 time+=REFRESH_MS
 fetchImpl.mockImplementationOnce(async()=>{const r=new Response('x'.repeat(MAX_BYTES+1),{headers:{'content-type':'application/json'}});Object.defineProperty(r,'url',{value:JWKS_URL});return r})
 await expect(resolve('key-a')).rejects.toMatchObject({status:503})
})
test('malformed kid does not trigger network',async()=>{expect(await resolve('https://attacker.test')).toBeNull();expect(fetchImpl).not.toHaveBeenCalled()})
test('actual RSA token verifier integrates with rotated resolver',async()=>{
 const nonce=randomBytes(32).toString('base64url'),clientId='synthetic.apps.googleusercontent.com',now=1780000000
 const verify=createGoogleVerifier({clientId,resolveKey:resolve,clock:()=>now})
 const token=(p,kid)=>jwt.sign({iss:'https://accounts.google.com',aud:clientId,sub:'subject',nonce,iat:now,exp:now+3600},p.privateKey,{algorithm:'RS256',keyid:kid})
 expect(await verify(token(a,'key-a'),nonce)).toEqual({provider:'google',subject:'subject'})
 time+=REFRESH_MS;fetchImpl.mockImplementation(async()=>response([B]))
 expect(await verify(token(b,'key-b'),nonce)).toEqual({provider:'google',subject:'subject'})
 await expect(verify(token(a,'key-a'),nonce)).rejects.toMatchObject({status:401})
})

test('aborted or timed-out transport is not accepted',async()=>{
 fetchImpl.mockImplementation(async(_url,{signal})=>{await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))})
 await expect(resolve('key-a')).rejects.toMatchObject({status:503})
 expect(fetchImpl).toHaveBeenCalledTimes(1)
},10000)
test('wrong final URL rejected even if response claims no redirect',async()=>{
 fetchImpl.mockImplementation(async()=>{const r=new Response(JSON.stringify({keys:[A]}),{headers:{'content-type':'application/json'}});Object.defineProperty(r,'url',{value:'https://attacker.test/certs'});return r})
 await expect(resolve('key-a')).rejects.toMatchObject({status:503})
})
