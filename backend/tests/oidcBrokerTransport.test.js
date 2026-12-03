const {generateKeyPairSync}=require('node:crypto')
const {createOidcBrokerTransport}=require('../services/oidcBrokerTransport')
const tenant='12345678-1234-1234-1234-123456789abc',clientId='abc.example',redirectUri='https://example.test/callback'
const apple='https://appleid.apple.com',ms='https://login.microsoftonline.com/'+tenant
const pub=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({format:'jwk'})
const jwk={...pub,kid:'test',use:'sig',alg:'RS256'}
function response(url,data,opts={}){
 const r=new Response(JSON.stringify(data),{headers:{'content-type':'application/json','cache-control':'max-age=60',...opts.headers},status:opts.status||200})
 Object.defineProperty(r,'url',{value:opts.url||url})
 Object.defineProperty(r,'redirected',{value:!!opts.redirected})
 return r
}
function setup(provider='apple',fn,clock=()=>0,options={}){
 const microsoft=provider==='microsoft'
 const id=microsoft?tenant:clientId,root=microsoft?ms:apple
 const fetchImpl=jest.fn(fn||((url)=>Promise.resolve(response(url,{id_token:'a.b.c',access_token:'discard'}))))
 const broker=createOidcBrokerTransport({provider,...(microsoft?{tenant}:{}),clientId:id,redirectUri,fetchImpl,clock,...options})
 const input={url:root+(microsoft?'/oauth2/v2.0/token':'/auth/token'),body:new URLSearchParams({client_id:id,client_secret:'synthetic',grant_type:'authorization_code',code:'code',redirect_uri:redirectUri,...(microsoft?{code_verifier:'a'.repeat(43)}:{})}).toString(),timeoutMs:5000,maxBytes:65536}
 return {broker,fetchImpl,input}
}
test.each(['apple','microsoft'])('%s fixed token endpoint and minimal response',async p=>{
 const {broker,fetchImpl,input}=setup(p)
 expect(await broker.exchange(input)).toEqual({status:200,idToken:'a.b.c'})
 expect(fetchImpl).toHaveBeenCalledTimes(1)
 expect(fetchImpl.mock.calls[0][0]).toBe(input.url)
 expect(fetchImpl.mock.calls[0][1]).toMatchObject({redirect:'error',credentials:'omit',method:'POST'})
})
test.each([['url','https://example.test'],['timeoutMs',6000],['maxBytes',65537],['body','grant_type=refresh_token']])('refuses altered %s before network',async(k,v)=>{
 const {broker,fetchImpl,input}=setup()
 await expect(broker.exchange({...input,[k]:v})).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).not.toHaveBeenCalled()
})
test.each(['&code=duplicate','&scope=email','&client_secret=another'])('refuses extra form %s',async extra=>{
 const {broker,fetchImpl,input}=setup()
 await expect(broker.exchange({...input,body:input.body+extra})).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).not.toHaveBeenCalled()
})
test.each([{status:400},{redirected:true},{url:'https://example.test'},{headers:{'content-type':'text/html'}},{headers:{'content-length':'65537'}}])('refuses invalid HTTP response %j',async opts=>{
 const {broker,fetchImpl,input}=setup('apple',url=>response(url,{id_token:'a.b.c'},opts))
 await expect(broker.exchange(input)).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
test('stream size cap',async()=>{
 const {broker,input}=setup('apple',url=>response(url,{id_token:'a.b.c',padding:'x'.repeat(65536)}))
 await expect(broker.exchange(input)).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
})
test('sanitized error and no retry',async()=>{
 const {broker,fetchImpl,input}=setup('apple',()=>{throw Error('private synthetic secret')})
 await expect(broker.exchange(input)).rejects.toThrow(/^OIDC_TRANSPORT_UNAVAILABLE$/)
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
test.each(['apple','microsoft'])('%s fixed JWKS endpoint, coalescing, and cache',async p=>{
 const {broker,fetchImpl}=setup(p,url=>response(url,{keys:[{...jwk,...(p==='microsoft'?{issuer:ms+'/v2.0'}:{})}]}))
 const keys=await Promise.all([broker.resolveKey('test'),broker.resolveKey('test')])
 expect(keys[0]).toEqual(keys[1]);expect(await broker.resolveKey('test')).toEqual(keys[0])
 expect(fetchImpl).toHaveBeenCalledTimes(1)
 expect(fetchImpl.mock.calls[0][0]).toBe(p==='microsoft'?ms+'/discovery/v2.0/keys':apple+'/auth/keys')
 expect(await broker.resolveKey('other')).toBeNull()
})
test.each([[jwk,jwk],[{...jwk,d:'secret'}],[{...jwk,alg:'HS256'}],[{...jwk,n:'bad'}]].map(keys=>[keys]))('rejects invalid key set %#',async keys=>{
 const {broker}=setup('apple',url=>response(url,{keys}))
 await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
})
test('Microsoft foreign issuer rejected',async()=>{
 const {broker}=setup('microsoft',url=>response(url,{keys:[{...jwk,issuer:'https://example.test'}]}))
 await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
})
test('expiry, failed refresh, and no stale fallback',async()=>{
 let t=0,fail=false
 const {broker,fetchImpl}=setup('apple',url=>fail?response(url,{}, {status:500}):response(url,{keys:[jwk]}),()=>t)
 await broker.resolveKey('test');t=61000;fail=true
 await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).toHaveBeenCalledTimes(2)
})
test('no implicit network implementation',()=>{
 expect(()=>createOidcBrokerTransport({provider:'apple',clientId,redirectUri})).toThrow('OIDC_TRANSPORT_UNAVAILABLE')
})

test('rejects newline in code and key ID',async()=>{
 const {broker,fetchImpl,input}=setup()
 const p=new URLSearchParams(input.body);p.set('code','code\n')
 await expect(broker.exchange({...input,body:p.toString()})).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(await broker.resolveKey('test\n')).toBeNull()
 expect(fetchImpl).not.toHaveBeenCalled()
})
test('uncacheable key is not reused',async()=>{
 const {broker,fetchImpl}=setup('apple',url=>response(url,{keys:[jwk]},{headers:{'cache-control':'no-store'}}))
 await broker.resolveKey('test')
 await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
test.each(['no-store','no-cache','max-age=0',''])('uncacheable concurrent requests cannot share %s',async cc=>{
 let release
 const {broker,fetchImpl}=setup('apple',url=>new Promise(r=>{release=()=>r(response(url,{keys:[jwk]},{headers:{'cache-control':cc}}))}))
 const first=broker.resolveKey('test'),second=broker.resolveKey('test')
 const both=Promise.allSettled([first,second]);release()
 const [a,b]=await both
 expect(a).toMatchObject({status:'fulfilled',value:jwk})
 expect(b.status).toBe('rejected')
 expect(b.reason.code).toBe('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
test('no-store fresh lookup after unchanged throttle, changed key observed',async()=>{
 let t=0,rotated=false
 const {broker,fetchImpl}=setup('apple',url=>response(url,{keys:[{...jwk,kid:rotated?'new':'test'}]},{headers:{'cache-control':'no-store'}}),()=>t)
 expect((await broker.resolveKey('test')).kid).toBe('test')
 rotated=true;t=29999
 await expect(broker.resolveKey('new')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 t=30000
 expect((await broker.resolveKey('new')).kid).toBe('new')
 expect(fetchImpl).toHaveBeenCalledTimes(2)
})
test('response expiring while in flight is not shared or retained',async()=>{
 let t=0,release
 const {broker,fetchImpl}=setup('apple',url=>new Promise(r=>{release=()=>r(response(url,{keys:[jwk]},{headers:{'cache-control':'max-age=1'}}))}),()=>t)
 const first=broker.resolveKey('test'),second=broker.resolveKey('test')
 const both=Promise.allSettled([first,second]);t=1500;release()
 const [a,b]=await both
 expect(a.status).toBe('fulfilled');expect(b.status).toBe('rejected')
 await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
test('unknown no-store key gives null only to initiating request',async()=>{
 const {broker,fetchImpl}=setup('apple',url=>response(url,{keys:[jwk]},{headers:{'cache-control':'no-store'}}))
 const [a,b]=await Promise.allSettled([broker.resolveKey('unknown'),broker.resolveKey('test')])
 expect(a).toEqual({status:'fulfilled',value:null});expect(b.status).toBe('rejected')
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
describe('explicit Apple capacity pilot (mocked upstream, not live quota)',()=>{
 const enabled={appleCapacityPilot:true}
 const noStore=(url,keys=[jwk])=>response(url,{keys},{headers:{'cache-control':'no-store'}})
 test('default remains 30 seconds, opt-in only and Apple only',async()=>{
  const {broker,fetchImpl}=setup('apple',url=>noStore(url),()=>0)
  await broker.resolveKey('test')
  await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(()=>setup('microsoft',undefined,()=>0,enabled)).toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(()=>setup('apple',undefined,()=>0,{appleCapacityPilot:'true'})).toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 })
 test('cold start refuses requests for a full minute, including new instance',async()=>{
  let t=0
  const f=()=>setup('apple',url=>noStore(url),()=>t,enabled)
  const a=f();t=59999
  await expect(a.broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(a.fetchImpl).not.toHaveBeenCalled()
  t=60000;await a.broker.resolveKey('test')
  const b=f();await expect(b.broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(b.fetchImpl).not.toHaveBeenCalled()
 })
 test('six fresh lookups per minute and no reuse or extra fetch under burst',async()=>{
  let t=0
  const {broker,fetchImpl}=setup('apple',url=>noStore(url),()=>t,enabled)
  for(let i=0;i<6;i++){
   t=60000+i*10000
   const result=await Promise.allSettled(Array.from({length:20},()=>broker.resolveKey('test')))
   expect(result.filter(x=>x.status==='fulfilled')).toHaveLength(1)
   expect(result.filter(x=>x.status==='rejected')).toHaveLength(19)
   expect(fetchImpl).toHaveBeenCalledTimes(i+1)
   t+=9999
   await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  }
  t=120000
  expect((await broker.resolveKey('test')).kid).toBe('test')
  expect(fetchImpl).toHaveBeenCalledTimes(7)
 })
 test.each(['unknown','http-error','malformed'])('%s invokes full cooldown',async kind=>{
  let t=0,bad=true
  const {broker,fetchImpl}=setup('apple',url=>bad?(kind==='unknown'?noStore(url,[{...jwk,kid:'other'}]):kind==='http-error'?response(url,{}, {status:429}):noStore(url,[{...jwk,n:'bad'}])):noStore(url),()=>t,enabled)
  t=60000
  if(kind==='unknown')expect(await broker.resolveKey('test')).toBeNull()
  else await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  bad=false;t=89999
  await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  t=90000;expect((await broker.resolveKey('test')).kid).toBe('test')
  expect(fetchImpl).toHaveBeenCalledTimes(2)
 })
 test('minimum spacing starts after response completion',async()=>{
  let t=0
  const {broker,fetchImpl}=setup('apple',url=>{t+=2000;return noStore(url)},()=>t,enabled)
  t=60000;await broker.resolveKey('test')
  t=71999;await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  t=72000;await broker.resolveKey('test');expect(fetchImpl).toHaveBeenCalledTimes(2)
 })
})
describe('Apple pilot provider backoff',()=>{
 test.each([
  [429,{'retry-after':'120'},120000],
  [503,{'retry-after':'Thu, 03 Dec 2026 14:02:00 GMT','date':'Thu, 03 Dec 2026 14:00:00 GMT'},120000],
  [429,{'retry-after':'0'},30000],
  [503,{},30000]
 ])('honors %s Retry-After without automatic retry',async(status,headers,delay)=>{
  let t=0,overloaded=true
  const {broker,fetchImpl}=setup('apple',url=>overloaded?response(url,{}, {status,headers}):response(url,{keys:[jwk]},{headers:{'cache-control':'no-store'}}),()=>t,{appleCapacityPilot:true})
  t=60000;await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  overloaded=false;t+=delay-1
  await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  t++;expect((await broker.resolveKey('test')).kid).toBe('test')
  expect(fetchImpl).toHaveBeenCalledTimes(2)
 })
 test.each(['999999999999999999999999','Thu, 03 Dec 2026 14:02:00 GMT','invalid'])('ambiguous overload hint fails closed: %s',async raw=>{
  let t=0
  const {broker,fetchImpl}=setup('apple',url=>response(url,{}, {status:429,headers:{'retry-after':raw}}),()=>t,{appleCapacityPilot:true})
  t=60000;await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  t+=86400000;await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
 })
})
describe('Microsoft explicit common transport',()=>{
 const root='https://login.microsoftonline.com/common',personal='https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0'
 const build=fn=>setup('microsoft',fn,()=>0,{tenant:'common',microsoftCommon:true})
 test('accepts fixed common endpoint and mixed provider key scopes',async()=>{
  const {broker,fetchImpl}=build(url=>response(url,{keys:[{...jwk,issuer:'https://login.microsoftonline.com/{tenantid}/v2.0'},{...jwk,kid:'personal',issuer:personal}]}))
  expect((await broker.resolveKey('test')).issuer).toBe('https://login.microsoftonline.com/{tenantid}/v2.0')
  expect((await broker.resolveKey('personal')).issuer).toBe(personal)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][0]).toBe(root+'/discovery/v2.0/keys')
 })
 test('token exchange only through fixed common destination',async()=>{
  const {broker,input,fetchImpl}=build()
  await expect(broker.exchange(input)).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(await broker.exchange({...input,url:root+'/oauth2/v2.0/token'})).toEqual({status:200,idToken:'a.b.c'})
 })
 test.each(['https://example.test/'+tenant+'/v2.0',root+'/v2.0',personal+'/',personal+'?x=1'])('rejects invalid key issuer %s',async issuer=>{
  const {broker}=build(url=>response(url,{keys:[{...jwk,issuer}]}))
  await expect(broker.resolveKey('test')).rejects.toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 })
 test('common mode is opt-in and cannot configure arbitrary authority',()=>{
  for(const opts of [{tenant:'common'},{tenant,microsoftCommon:true},{tenant:'https://example.test',microsoftCommon:true},{tenant:'common',microsoftCommon:'true'}])expect(()=>setup('microsoft',undefined,()=>0,opts)).toThrow('OIDC_TRANSPORT_UNAVAILABLE')
 })
})

describe('broker-only credentials',()=>{
 const {createOidcCredentialBrokerTransport}=require('../services/oidcCredentialBroker')
 const jwt=require('jsonwebtoken'),ec=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),wall=Date.now()
 function credentialFixture(provider){
  const m=provider==='microsoft',id=m?tenant:clientId,root=m?'https://login.microsoftonline.com/common':apple
  const credential=m?{secret:'synthetic+secret&percent%'}:{teamId:'TEAM123456',keyId:'KEY1234567',privateKey:ec.privateKey.export({type:'pkcs8',format:'pem'})}
  const fetchImpl=jest.fn(async url=>response(url,{id_token:'a.b.c',access_token:'discard'}))
  const config={provider,clientId:id,...(m?{tenant:'common',microsoftCommon:true}:{}),redirectUri,fetchImpl,credential,clock:()=>0,wallClock:()=>wall}
  const broker=createOidcCredentialBrokerTransport(config)
  const input={url:root+(m?'/oauth2/v2.0/token':'/auth/token'),body:new URLSearchParams({client_id:id,grant_type:'authorization_code',code:'code',redirect_uri:redirectUri,...(m?{code_verifier:'a'.repeat(43)}:{})}).toString(),timeoutMs:5000,maxBytes:65536}
  return {broker,fetchImpl,input,config,credential}
 }
 test.each(['apple','microsoft'])('%s adds private credential only inside broker; returns ID token only',async provider=>{
  const {broker,fetchImpl,input,credential}=credentialFixture(provider)
  expect(await broker.exchange(input)).toEqual({status:200,idToken:'a.b.c'})
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const p=new URLSearchParams(fetchImpl.mock.calls[0][1].body)
  expect(new URLSearchParams(input.body).has('client_secret')).toBe(false)
  expect(p.get('code')).toBe('code')
  if(provider==='microsoft'){expect(p.get('client_secret')).toBe(credential.secret);expect(p.get('code_verifier')).toBe('a'.repeat(43))}
  else{
   const proof=jwt.verify(p.get('client_secret'),ec.publicKey,{algorithms:['ES256'],audience:'https://appleid.apple.com',issuer:'TEAM123456',subject:clientId,clockTimestamp:Math.floor(wall/1000)})
   expect(proof.exp-proof.iat).toBe(300);expect(jwt.decode(p.get('client_secret'),{complete:true}).header.kid).toBe('KEY1234567')
  }
 })
 test.each(['apple','microsoft'])('%s refuses API-supplied secret, duplicate fields, wrong endpoint and redirect',async provider=>{
  const {broker,fetchImpl,input}=credentialFixture(provider)
  for(const patch of [{body:input.body+'&client_secret=unexpected'},{body:input.body+'&code=duplicate'},{url:'https://example.test/token'},{body:input.body.replace(encodeURIComponent(redirectUri),encodeURIComponent('https://evil.test/callback'))}])await expect(broker.exchange({...input,...patch})).rejects.toMatchObject({status:503,message:'OIDC_CREDENTIAL_BROKER_UNAVAILABLE'})
  expect(fetchImpl).not.toHaveBeenCalled()
 })
 test('wrong provider credential shape and signing curve rejected',()=>{
  const {config}=credentialFixture('apple')
  expect(()=>createOidcCredentialBrokerTransport({...config,credential:{secret:'bad'}})).toThrow()
  expect(()=>createOidcCredentialBrokerTransport({...config,credential:{...config.credential,privateKey:generateKeyPairSync('ec',{namedCurve:'secp384r1'}).privateKey.export({type:'pkcs8',format:'pem'})}})).toThrow()
 })
 test('invalid Apple wall clock prevents token request',async()=>{
  const {config,input,fetchImpl}=credentialFixture('apple')
  await expect(createOidcCredentialBrokerTransport({...config,wallClock:()=>NaN}).exchange(input)).rejects.toMatchObject({status:503})
  expect(fetchImpl).not.toHaveBeenCalled()
 })
})
