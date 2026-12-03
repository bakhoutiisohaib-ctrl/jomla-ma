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
function setup(provider='apple',fn,clock=()=>0){
 const microsoft=provider==='microsoft'
 const id=microsoft?tenant:clientId,root=microsoft?ms:apple
 const fetchImpl=jest.fn(fn||((url)=>Promise.resolve(response(url,{id_token:'a.b.c',access_token:'discard'}))))
 const broker=createOidcBrokerTransport({provider,...(microsoft?{tenant}:{}),clientId:id,redirectUri,fetchImpl,clock})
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