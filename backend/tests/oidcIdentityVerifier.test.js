const jwt=require('jsonwebtoken')
const {generateKeyPairSync}=require('node:crypto')
const {createOidcIdentityVerifier}=require('../services/oidcIdentityVerifier')
const now=1800000000,nonce='a'.repeat(43)
const t1='11111111-1111-1111-1111-111111111111',t2='22222222-2222-2222-2222-222222222222'
const msClient='33333333-3333-3333-3333-333333333333',appleClient='ma.synthetic.jomla.web'
const msIssuer=t=>'https://login.microsoftonline.com/'+t+'/v2.0'
const appleIssuer='https://appleid.apple.com'
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const foreign=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture',use:'sig',alg:'RS256'}
const claims=provider=>({iss:provider==='apple'?appleIssuer:msIssuer(t1),aud:provider==='apple'?appleClient:msClient,sub:'opaque-subject',nonce,iat:now-10,exp:now+1800,...(provider==='microsoft'?{tid:t1,ver:'2.0'}:{})})
const sign=(provider,patch={},key=privateKey,header={})=>jwt.sign({...claims(provider),...patch},key,{algorithm:'RS256',keyid:'fixture',header})
const verifier=(provider,options={})=>createOidcIdentityVerifier({provider,clientId:provider==='apple'?appleClient:msClient,allowedTenants:[t1,t2],resolveKey:async()=>({...jwk,...(provider==='microsoft'?{issuer:msIssuer('{tenantid}')}:{})}),clock:()=>now,...options})
describe.each(['apple','microsoft'])('%s isolated verifier',provider=>{
 test('returns only verified provider issuer subject, ignores role and email',async()=>{
   const result=await verifier(provider)(sign(provider,{email:'fixture@example.test',role:'admin'}),nonce)
   expect(result).toEqual({provider,issuer:claims(provider).iss,subject:'opaque-subject'})
   expect(Object.isFrozen(result)).toBe(true)
 })
 test.each([
 ['wrong audience',{aud:'wrong'}],['multiple audience',{aud:['wrong','another']}],
 ['wrong issuer',{iss:'https://untrusted.example'}],['wrong nonce',{nonce:'b'.repeat(43)}],
 ['expired',{exp:now}],['future issuance',{iat:now+100}],['stale issuance',{iat:now-301}],
 ['future not-before',{nbf:now+10}],['bad subject',{sub:''}],['wrong authorized party',{azp:'wrong'}]
 ])('rejects %s',async(_name,patch)=>{await expect(verifier(provider)(sign(provider,patch),nonce)).rejects.toMatchObject({status:401})})
 test('rejects foreign signature',async()=>{await expect(verifier(provider)(sign(provider,{},foreign),nonce)).rejects.toMatchObject({status:401})})
 test('rejects token-controlled key URL without consulting resolver',async()=>{
   const resolveKey=jest.fn()
   await expect(verifier(provider,{resolveKey})(sign(provider,{},privateKey,{jku:'https://untrusted.example/keys'}),nonce)).rejects.toMatchObject({status:401})
   expect(resolveKey).not.toHaveBeenCalled()
 })
 test('fails closed if trusted resolver unavailable',async()=>{await expect(verifier(provider,{resolveKey:async()=>{throw Error('private')}})(sign(provider),nonce)).rejects.toMatchObject({status:503,message:'OIDC_PROOF_UNAVAILABLE'})})
 test('rejects unknown kid',async()=>{await expect(verifier(provider,{resolveKey:async()=>null})(sign(provider),nonce)).rejects.toMatchObject({status:401})})
 test('rejects a nonce missing from server context',async()=>{await expect(verifier(provider)(sign(provider),undefined)).rejects.toMatchObject({status:401})})
})
test('Microsoft rejects tenant not explicitly configured',async()=>{await expect(verifier('microsoft',{allowedTenants:[t2]})(sign('microsoft'),nonce)).rejects.toMatchObject({status:401})})
test('Microsoft rejects inconsistent signed tenant',async()=>{await expect(verifier('microsoft')(sign('microsoft',{tid:t2}),nonce)).rejects.toMatchObject({status:401})})
test('Microsoft rejects a signing key restricted to another tenant',async()=>{await expect(verifier('microsoft',{resolveKey:async()=>({...jwk,issuer:msIssuer(t2)})})(sign('microsoft'),nonce)).rejects.toMatchObject({status:401})})
test('Microsoft rejects missing signing key issuer',async()=>{await expect(verifier('microsoft',{resolveKey:async()=>jwk})(sign('microsoft'),nonce)).rejects.toMatchObject({status:401})})
test('Microsoft identities with identical subjects remain scoped to different tenants',async()=>{
 const verify=verifier('microsoft')
 expect(await verify(sign('microsoft'),nonce)).not.toEqual(await verify(sign('microsoft',{tid:t2,iss:msIssuer(t2)}),nonce))
})
test('Microsoft requires explicit allowed tenant configuration',()=>{expect(()=>verifier('microsoft',{allowedTenants:[]})).toThrow('OIDC_PROOF_UNAVAILABLE')})
test('Microsoft rejects v1 tokens',async()=>{await expect(verifier('microsoft')(sign('microsoft',{ver:'1.0'}),nonce)).rejects.toMatchObject({status:401})})
test('Apple and Microsoft cannot share account identity proof',async()=>{await expect(verifier('apple')(sign('microsoft'),nonce)).rejects.toMatchObject({status:401})})

describe.each(['apple','microsoft'])('%s reject-only preflight',provider=>{
 test.each([
  {aud:'wrong'},{aud:[provider]},{iss:'https://untrusted.example'},{nonce:'b'.repeat(43)},
  {exp:now},{iat:now+100},{iat:now-301},{nbf:now+10},{sub:''},{azp:'wrong'}
 ])('rejects %j without consuming upstream key budget',async patch=>{
  const resolveKey=jest.fn()
  await expect(verifier(provider,{resolveKey})(sign(provider,patch),nonce)).rejects.toMatchObject({status:401})
  expect(resolveKey).not.toHaveBeenCalled()
 })
 test('plausible foreign signature still reaches resolver and is refused',async()=>{
  const resolveKey=jest.fn(async()=>({...jwk,...(provider==='microsoft'?{issuer:msIssuer(t1)}:{})}))
  await expect(verifier(provider,{resolveKey})(sign(provider,{},foreign),nonce)).rejects.toMatchObject({status:401})
  expect(resolveKey).toHaveBeenCalledTimes(1)
 })
 test('valid before lookup but expired afterward still fails',async()=>{
  let t=now
  const resolveKey=jest.fn(async()=>{t=now+20;return {...jwk,...(provider==='microsoft'?{issuer:msIssuer(t1)}:{})}})
  await expect(verifier(provider,{resolveKey,clock:()=>t})(sign(provider,{exp:now+10}),nonce)).rejects.toMatchObject({status:401})
  expect(resolveKey).toHaveBeenCalledTimes(1)
 })
})
test('Microsoft invalid tenant or version does not spend key budget',async()=>{
 const resolveKey=jest.fn(),verify=verifier('microsoft',{resolveKey})
 for(const patch of [{tid:'44444444-4444-4444-4444-444444444444'},{tid:t2},{ver:'1.0'}]){
  await expect(verify(sign('microsoft',patch),nonce)).rejects.toMatchObject({status:401})
 }
 expect(resolveKey).not.toHaveBeenCalled()
})
test('Apple invalid burst leaves one fresh no-store lookup available to a valid proof',async()=>{
 const {createOidcBrokerTransport}=require('../services/oidcBrokerTransport')
 const fetchImpl=jest.fn(async url=>{
  const r=new Response(JSON.stringify({keys:[jwk]}),{headers:{'content-type':'application/json','cache-control':'no-store'}})
  Object.defineProperty(r,'url',{value:url})
  return r
 })
 const transport=createOidcBrokerTransport({provider:'apple',clientId:appleClient,redirectUri:'https://example.test/callback',fetchImpl,clock:()=>0})
 const verify=verifier('apple',{resolveKey:transport.resolveKey})
 const bad=sign('apple',{nonce:'b'.repeat(43)})
 const results=await Promise.allSettled(Array.from({length:100},()=>verify(bad,nonce)))
 expect(results.every(r=>r.status==='rejected'&&r.reason.status===401)).toBe(true)
 expect(fetchImpl).not.toHaveBeenCalled()
 expect(await verify(sign('apple'),nonce)).toEqual({provider:'apple',issuer:appleIssuer,subject:'opaque-subject'})
 expect(fetchImpl).toHaveBeenCalledTimes(1)
 await expect(verify(sign('apple'),nonce)).rejects.toMatchObject({status:503})
 expect(fetchImpl).toHaveBeenCalledTimes(1)
})
describe('explicit Microsoft common authority',()=>{
 const personal='9188040d-6c67-4c5b-b112-36a304b66dad'
 const common=options=>verifier('microsoft',{allowedTenants:undefined,microsoftCommon:true,...options})
 test.each([t1,t2,personal])('accepts correctly signed issuer-scoped identity %s',async tid=>{
  const resolveKey=jest.fn(async()=>({...jwk,issuer:msIssuer(tid===personal?personal:'{tenantid}')}))
  expect(await common({resolveKey})(sign('microsoft',{tid,iss:msIssuer(tid)}),nonce)).toEqual({provider:'microsoft',issuer:msIssuer(tid),subject:'opaque-subject'})
  expect(resolveKey).toHaveBeenCalledWith('fixture')
 })
 test.each([{tid:'common',iss:msIssuer('common')},{tid:t2},{iss:'https://example.test/'+t1+'/v2.0'},{iss:msIssuer(t1)+'/'},{ver:'1.0'},{aud:'wrong'}])('rejects inconsistent claims before key lookup %j',async patch=>{
  const resolveKey=jest.fn()
  await expect(common({resolveKey})(sign('microsoft',patch),nonce)).rejects.toMatchObject({status:401})
  expect(resolveKey).not.toHaveBeenCalled()
 })
 test('rejects a valid signature made using a key restricted to another tenant',async()=>{
  await expect(common({resolveKey:async()=>({...jwk,issuer:msIssuer(personal)})})(sign('microsoft'),nonce)).rejects.toMatchObject({status:401})
 })
 test('requires signature even with plausible common claims',async()=>{
  await expect(common()(sign('microsoft',{},foreign),nonce)).rejects.toMatchObject({status:401})
 })
 test('same subject in two issuers does not become one identity',async()=>{
  const v=common()
  expect(await v(sign('microsoft'),nonce)).not.toEqual(await v(sign('microsoft',{tid:t2,iss:msIssuer(t2)}),nonce))
 })
 test('common mode explicitly selected without conflicting allowlist',()=>{
  expect(()=>verifier('microsoft',{microsoftCommon:true})).toThrow('OIDC_PROOF_UNAVAILABLE')
  expect(()=>verifier('apple',{microsoftCommon:true,allowedTenants:undefined})).toThrow('OIDC_PROOF_UNAVAILABLE')
  expect(()=>verifier('microsoft',{microsoftCommon:'true'})).toThrow('OIDC_PROOF_UNAVAILABLE')
 })
})
