require('./helpers/pilotIsolation')
const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes,generateKeyPairSync,createHash}=require('node:crypto')
const jwt=require('jsonwebtoken')
const {COLLECTION,TTL_INDEX,TTL_MS,createOidcAuthorizationFlow}=require('../services/oidcAuthorizationFlow')
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const appleKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
const tenant='11111111-1111-1111-1111-111111111111',msId='22222222-2222-2222-2222-222222222222',appleId='ma.synthetic.jomla.web'
const msIssuer='https://login.microsoftonline.com/'+tenant+'/v2.0'
const redirectUri='https://jomla.example.test/auth/callback'
const random=()=>randomBytes(32).toString('base64url')
let mongo,collection,now,context
const build=(provider,exchange,options={})=>createOidcAuthorizationFlow({provider,clientId:provider==='apple'?appleId:msId,tenant,redirectUri,appleTeamId:'TEAM123456',appleKeyId:'KEY1234567',applePrivateKey:appleKey.privateKey.export({format:'pem',type:'pkcs8'}),microsoftSecret:'synthetic-test-only',collection,resolveKey:async()=>({...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig',...(provider==='microsoft'?{issuer:msIssuer}:{})}),exchange,clock:()=>now,...options})
const sign=(provider,nonce,patch={})=>jwt.sign({iss:provider==='apple'?'https://appleid.apple.com':msIssuer,aud:provider==='apple'?appleId:msId,sub:'fixture-subject',nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+600,...(provider==='microsoft'?{ver:'2.0',tid:tenant}:{}),...patch},privateKey,{algorithm:'RS256',keyid:'test'})
async function setup(provider,options={}){
 let params
 const exchange=jest.fn(async()=>({status:200,idToken:sign(provider,params.get('nonce'))}))
 const flow=build(provider,exchange,options)
 params=new URL((await flow.begin(context)).authorizationUrl).searchParams
 const input={state:params.get('state'),code:'synthetic-code',context}
 return {flow,exchange,params,input}
}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_oidc_challenge_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 collection=await mongoose.connection.db.createCollection(COLLECTION)
 await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{now=Date.now();context={intent:'login',browserSecret:random()};await collection.deleteMany({})})
describe.each(['apple','microsoft'])('%s authorization flow',provider=>{
 test('fixed provider exchange, verified proof and one-use state across service instances',async()=>{
   const {flow,exchange,params,input}=await setup(provider)
   const row=await collection.findOne({})
   expect(row._id).not.toBe(input.state);expect(row.browserHash).not.toBe(context.browserSecret)
   expect(params.get('nonce')).not.toBe(input.state)
   const proof=await flow.complete(input)
   expect(proof).toEqual({provider,issuer:provider==='apple'?'https://appleid.apple.com':msIssuer,subject:'fixture-subject'})
   const request=exchange.mock.calls[0][0],form=new URLSearchParams(request.body)
   expect(request.url).toBe(provider==='apple'?'https://appleid.apple.com/auth/token':'https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/token')
   expect(form.get('redirect_uri')).toBe(redirectUri);expect(form.get('grant_type')).toBe('authorization_code')
   if(provider==='microsoft'){
     expect(params.get('scope')).toBe('openid');expect(params.get('code_challenge_method')).toBe('S256')
     expect(createHash('sha256').update(form.get('code_verifier')).digest('base64url')).toBe(params.get('code_challenge'))
   }else{
     expect(params.get('response_mode')).toBe('form_post');expect(form.has('code_verifier')).toBe(false)
     expect(jwt.verify(form.get('client_secret'),appleKey.publicKey,{algorithms:['ES256'],audience:'https://appleid.apple.com',issuer:'TEAM123456',subject:appleId,clockTimestamp:Math.floor(now/1000)}).exp).toBe(Math.floor(now/1000)+300)
   }
   await expect(build(provider,exchange).complete(input)).rejects.toMatchObject({status:401})
   expect(exchange).toHaveBeenCalledTimes(1)
 })
 test('concurrent consumers contact provider only once',async()=>{
   const {exchange,input}=await setup(provider)
   const results=await Promise.allSettled(Array.from({length:8},()=>build(provider,exchange).complete(input)))
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(exchange).toHaveBeenCalledTimes(1)
 })
 test('wrong browser, intent, account and session cannot consume state',async()=>{
   context={intent:'link',browserSecret:random(),accountId:'a'.repeat(24),tokenVersion:3}
   const {flow,exchange,input}=await setup(provider)
   for(const c of [{...context,browserSecret:random()},{intent:'login',browserSecret:context.browserSecret},{...context,accountId:'b'.repeat(24)},{...context,tokenVersion:4}])await expect(flow.complete({...input,context:c})).rejects.toMatchObject({status:401})
   expect(exchange).not.toHaveBeenCalled();await flow.complete(input)
 })
 test('wrong provider cannot consume challenge',async()=>{
   const {flow,exchange,input}=await setup(provider)
   await expect(build(provider==='apple'?'microsoft':'apple',exchange).complete(input)).rejects.toMatchObject({status:401})
   expect(exchange).not.toHaveBeenCalled();await flow.complete(input)
 })
 test('expired challenge denied before exchange',async()=>{
   const {flow,exchange,input}=await setup(provider);now+=TTL_MS
   await expect(flow.complete(input)).rejects.toMatchObject({status:401});expect(exchange).not.toHaveBeenCalled()
 })
 test('exchange failure burns challenge and sanitizes error',async()=>{
   const {flow,exchange,input}=await setup(provider);exchange.mockRejectedValueOnce(Error('private upstream data'))
   await expect(flow.complete(input)).rejects.toMatchObject({status:503,message:'OIDC_FLOW_UNAVAILABLE'})
   await expect(flow.complete(input)).rejects.toMatchObject({status:401});expect(exchange).toHaveBeenCalledTimes(1)
 })
 test('wrong nonce returned by provider cannot release proof',async()=>{
   const {flow,exchange,input}=await setup(provider);exchange.mockResolvedValueOnce({status:200,idToken:sign(provider,random())})
   await expect(flow.complete(input)).rejects.toMatchObject({status:401});await expect(flow.complete(input)).rejects.toMatchObject({status:401})
 })
 test('expiry during exchange cannot release proof',async()=>{
   const {flow,exchange,input,params}=await setup(provider)
   exchange.mockImplementationOnce(async()=>{const idToken=sign(provider,params.get('nonce'));now+=TTL_MS;return {status:200,idToken}})
   await expect(flow.complete(input)).rejects.toMatchObject({status:401})
 })
 test('ambiguous deletion never contacts provider',async()=>{
   const {exchange,input}=await setup(provider)
   const store={indexes:(...a)=>collection.indexes(...a),findOne:(...a)=>collection.findOne(...a),deleteOne:async(...a)=>{await collection.deleteOne(...a);throw Error('lost acknowledgement')}}
   await expect(build(provider,exchange,{collection:store}).complete(input)).rejects.toMatchObject({status:503});expect(exchange).not.toHaveBeenCalled()
 })
 test('malformed stored scope cannot authorize',async()=>{
   const {flow,exchange,input}=await setup(provider)
   const row=await collection.findOne({});await collection.updateOne({_id:row._id},{$set:{browserHash:[row.browserHash]}})
   await expect(flow.complete(input)).rejects.toMatchObject({status:401});expect(exchange).not.toHaveBeenCalled()
 })
})
test('missing TTL refuses issuance',async()=>{
 await collection.dropIndex(TTL_INDEX)
 try{await expect(build('apple',jest.fn()).begin(context)).rejects.toMatchObject({status:503})}
 finally{await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})}
})
test('invalid config fails before exchange',()=>{
 for(const redirectUri of ['http://jomla.example.test/callback','https://localhost/callback','https://jomla.example.test/callback?next=x'])expect(()=>build('apple',jest.fn(),{redirectUri})).toThrow('OIDC_FLOW_UNAVAILABLE')
 expect(()=>build('microsoft',jest.fn(),{tenant:'common'})).toThrow('OIDC_FLOW_UNAVAILABLE')
 expect(()=>build('apple',undefined)).toThrow('OIDC_FLOW_UNAVAILABLE')
})

describe('Microsoft common authorization',()=>{
 const common={tenant:'common',microsoftCommon:true,resolveKey:async()=>({...publicKey.export({format:'jwk'}),kid:'test',issuer:'https://login.microsoftonline.com/{tenantid}/v2.0'})}
 test.each([tenant,'9188040d-6c67-4c5b-b112-36a304b66dad'])('fixed common endpoints and issuer-bound token for %s',async tid=>{
  const {flow,exchange,input,params}=await setup('microsoft',common)
  exchange.mockResolvedValueOnce({status:200,idToken:sign('microsoft',params.get('nonce'),{tid,iss:'https://login.microsoftonline.com/'+tid+'/v2.0'})})
  expect((await collection.findOne({})).authority).toBe('common')
  expect(await flow.complete(input)).toEqual({provider:'microsoft',issuer:'https://login.microsoftonline.com/'+tid+'/v2.0',subject:'fixture-subject'})
  expect(exchange.mock.calls[0][0].url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/token')
  expect(params.get('code_challenge_method')).toBe('S256')
 })
 test('common and fixed-tenant challenges cannot be consumed across authority modes',async()=>{
  const {flow,exchange,input}=await setup('microsoft',common)
  await expect(build('microsoft',exchange).complete(input)).rejects.toMatchObject({status:401})
  expect(exchange).not.toHaveBeenCalled()
  await flow.complete(input)
  const fixed=await setup('microsoft')
  await expect(build('microsoft',fixed.exchange,common).complete(fixed.input)).rejects.toMatchObject({status:401})
  expect(fixed.exchange).not.toHaveBeenCalled()
 })
 test('rejects ambiguous authority configuration',()=>{
  for(const opts of [{tenant:'common'},{tenant:'organizations',microsoftCommon:true},{tenant,microsoftCommon:true},{tenant:'common',microsoftCommon:'true'}])expect(()=>build('microsoft',jest.fn(),opts)).toThrow('OIDC_FLOW_UNAVAILABLE')
  expect(()=>build('apple',jest.fn(),{tenant:'common',microsoftCommon:true})).toThrow('OIDC_FLOW_UNAVAILABLE')
 })
})

test.each(['apple','microsoft'])('%s broker-owned credential mode sends code and PKCE but no client secret',async provider=>{
 const options={brokerCredentials:true,microsoftSecret:undefined,appleTeamId:undefined,appleKeyId:undefined,applePrivateKey:undefined}
 const {flow,exchange,input,params}=await setup(provider,options)
 expect(await flow.complete(input)).toMatchObject({provider,subject:'fixture-subject'})
 const form=new URLSearchParams(exchange.mock.calls[0][0].body)
 expect(form.has('client_secret')).toBe(false)
 expect([...form.keys()].sort()).toEqual(['client_id','code','grant_type','redirect_uri',...(provider==='microsoft'?['code_verifier']:[])].sort())
 if(provider==='microsoft')expect(createHash('sha256').update(form.get('code_verifier')).digest('base64url')).toBe(params.get('code_challenge'))
 expect(()=>build(provider,exchange,{...options,microsoftSecret:'unexpected'})).toThrow('OIDC_FLOW_UNAVAILABLE')
 expect(()=>build(provider,exchange,{...options,applePrivateKey:'unexpected'})).toThrow('OIDC_FLOW_UNAVAILABLE')
})
