require('./helpers/pilotIsolation')
const express=require('express'),request=require('supertest'),mongoose=require('mongoose'),jwt=require('jsonwebtoken'),bcrypt=require('bcryptjs')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {generateKeyPairSync,randomBytes}=require('node:crypto')
const Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const {generateToken}=require('../middleware/auth')
const {createOidcAuthRouter}=require('../routes/oidcAuth')
const {COLLECTION,TTL_INDEX,createOidcHandoff}=require('../services/oidcHandoff')
const {COLLECTION:AUTH_COLLECTION,TTL_INDEX:AUTH_TTL}=require('../services/oidcAuthorizationFlow')
const {INDEXES,createOidcAccountFlow}=require('../services/oidcAccountFlow')
const origin='https://jomla.example.test',host='jomla.example.test',client='22222222-2222-2222-2222-222222222222'
const tenant='9188040d-6c67-4c5b-b112-36a304b66dad',password='Synthetic-callback-password!'
const rsa=generateKeyPairSync('rsa',{modulusLength:2048}),ec=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
const cookieKey=randomBytes(32),handoffKey=randomBytes(32)
let mongo,collection,authCollection,now,seq=0
const authPath=p=>'/api/auth/oidc/'+p
const cookies=r=>(r.headers['set-cookie']||[]).filter(x=>!x.includes('Expires=Thu, 01 Jan 1970')).map(x=>x.split(';')[0])
const pick=(r,suffix)=>cookies(r).find(x=>x.split('=')[0].endsWith('-'+suffix))
const rand=()=>randomBytes(32).toString('base64url')
function build(provider,opts={}){
 const ms=provider==='microsoft',clientId=ms?client:'ma.synthetic.jomla.web'
 let nonce
 const exchange=jest.fn(async()=>({status:200,idToken:jwt.sign({iss:ms?'https://login.microsoftonline.com/'+tenant+'/v2.0':'https://appleid.apple.com',aud:clientId,sub:'test-subject',nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+600,...(ms?{tid:tenant,ver:'2.0'}:{})},rsa.privateKey,{algorithm:'RS256',keyid:'test'})}))
 const actual=createOidcAccountFlow({provider,clientId,...(ms?{tenant:'common',microsoftCommon:true}:{}),redirectUri:origin+authPath(provider)+'/callback',appleTeamId:'TEAM123456',appleKeyId:'KEY1234567',applePrivateKey:ec.privateKey.export({format:'pem',type:'pkcs8'}),microsoftSecret:'synthetic-only',collection:authCollection,resolveKey:async()=>({...rsa.publicKey.export({format:'jwk'}),kid:'test',...(ms?{issuer:'https://login.microsoftonline.com/{tenantid}/v2.0'}:{})}),exchange,clock:()=>now})
 const capture=async f=>{const r=await f;nonce=new URL(r.authorizationUrl).searchParams.get('nonce');return r}
 const flow={...actual,beginLogin:s=>capture(actual.beginLogin(s)),beginLink:(s,a)=>capture(actual.beginLink(s,a))}
 const app=express();app.set('trust proxy',1)
 app.use(authPath(provider),createOidcAuthRouter({enabled:true,provider,origin,flow,collection,cookieKey,handoffKey,clock:()=>now,...opts}))
 const send=(method,path)=>request(app)[method](authPath(provider)+path).set('Host',host).set('X-Forwarded-Proto','https')
 const post=(path,body={},ck=[],token)=>{let r=send('post',path).set('Origin',origin).set('x-jomla-auth-intent','oidc-v1').set('Cookie',ck.join('; '));if(token)r=r.set('Authorization','Bearer '+token);return r.send(body)}
 async function start(intent='login',token){
  const r=await post('/'+intent+'/begin',{},[],token);expect(r.status).toBe(200)
  const state=new URL(r.body.authorizationUrl).searchParams.get('state')
  return {r,state,first:pick(r,'browser'),returned:pick(r,'return')}
 }
 const callback=(state,ck,fields={code:'synthetic-code'})=>{
  const form=new URLSearchParams({state,...fields}).toString()
  return (ms?send('get','/callback?'+form):send('post','/callback').type('form').send(form)).set('Cookie',ck||'')
 }
 return {app,send,post,start,callback,exchange,flow}
}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_oidc_callback_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 await Supplier.createCollection();await Supplier.collection.createIndex({email:1},{unique:true})
 for(const {key,...opts} of INDEXES)await Supplier.collection.createIndex(key,opts)
 collection=await mongoose.connection.db.createCollection(COLLECTION);await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
 authCollection=await mongoose.connection.db.createCollection(AUTH_COLLECTION);await authCollection.createIndex({expiresAt:1},{name:AUTH_TTL,expireAfterSeconds:0})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{now=Date.now();await collection.deleteMany({});await authCollection.deleteMany({});await Supplier.deleteMany({});await AuditLog.deleteMany({})})
describe.each(['apple','microsoft'])('%s callback HTTP candidate',provider=>{
 test('actual link and login with encrypted handoff, no code or token in redirect',async()=>{
  const u=await Supplier.create({name:'Synthetic',email:'callback-'+ ++seq+'@example.test',password:await bcrypt.hash(password,4),role:'buyer'})
  const b=build(provider),token=generateToken(u)
  const link=await b.start('link',token)
  expect(link.r.headers['set-cookie'].find(x=>x.startsWith('__Host-jomla-'+provider+'-browser='))).toMatch(/HttpOnly; Secure; SameSite=Strict/)
  expect(link.r.headers['set-cookie'].find(x=>x.startsWith('__Host-jomla-'+provider+'-return='))).toMatch(provider==='apple'?/SameSite=None/:/SameSite=Lax/)
  const ret=await b.callback(link.state,link.returned)
  expect(ret.status).toBe(303);expect(ret.headers.location).toBe('/auth/oidc/complete');expect(ret.headers['cache-control']).toContain('no-store');expect(ret.headers['referrer-policy']).toBe('no-referrer')
  expect(b.exchange).not.toHaveBeenCalled()
  const row=await collection.findOne({})
  expect(row.phase).toBe('returned');expect(row.ciphertext).toBeTruthy();expect(JSON.stringify(row)).not.toContain('synthetic-code');expect(JSON.stringify(row)).not.toContain(link.state)
  const ck=[link.first,pick(ret,'handoff')]
  expect((await b.post('/link/complete',{password},ck,token)).body).toEqual({id:String(u._id),provider,linked:true})
  expect(b.exchange).toHaveBeenCalledTimes(1)
  expect((await b.post('/link/complete',{password},ck,token)).status).toBe(403)
  const login=await b.start()
  const back=await b.callback(login.state,login.returned,provider==='microsoft'?{code:'synthetic-code',session_state:'fixture'}:{code:'synthetic-code'})
  const result=await b.post('/login/complete',{},[login.first,pick(back,'handoff')])
  expect(result.status).toBe(200);expect(result.body.account.id).toBe(String(u._id));expect(result.body.token).toBeTruthy()
  expect(await collection.countDocuments()).toBe(0)
 })
 test('missing/wrong return cookie or wrong state cannot store code',async()=>{
  const b=build(provider),a=await b.start(),other=await b.start()
  expect((await b.callback(a.state,'')).status).toBe(403)
  expect((await b.callback(a.state,other.returned)).status).toBe(403)
  expect((await b.callback(rand(),a.returned)).status).toBe(403)
  expect(await collection.countDocuments({phase:'returned'})).toBe(0);expect(b.exchange).not.toHaveBeenCalled()
 })
 test('duplicate callback, wrong browser, wrong intent and concurrent completion fail closed',async()=>{
  const b=build(provider),a=await b.start(),other=await b.start()
  const r=await Promise.all([b.callback(a.state,a.returned),b.callback(a.state,a.returned)])
  expect(r.map(x=>x.status).sort()).toEqual([303,403])
  const hand=pick(r.find(x=>x.status===303),'handoff')
  expect((await b.post('/login/complete',{},[other.first,hand])).status).toBe(403)
  const results=await Promise.all(Array.from({length:5},()=>b.post('/login/complete',{},[a.first,hand])))
  expect(results.filter(x=>x.status===401)).toHaveLength(1) // no linked account
  expect(results.filter(x=>x.status===403)).toHaveLength(4)
  expect(b.exchange).toHaveBeenCalledTimes(1)
 })
 test('cancellation burns handoff, does not exchange or reflect provider error',async()=>{
  const b=build(provider),a=await b.start()
  const r=await b.callback(a.state,a.returned,{error:'access_denied'})
  expect(r.status).toBe(303);expect(r.headers.location).toBe('/auth/oidc/complete');expect(await collection.countDocuments()).toBe(0)
  expect((await b.callback(a.state,a.returned)).status).toBe(403);expect(b.exchange).not.toHaveBeenCalled()
 })
 test('invalid method, duplicate fields, injected fields, origin and non-TLS rejected',async()=>{
  const b=build(provider),a=await b.start()
  const form='state='+a.state+'&code=first&code=second'
  const r=await (provider==='apple'?b.send('post','/callback').type('form').send(form):b.send('get','/callback?'+form)).set('Cookie',a.returned)
  expect(r.status).toBe(400)
  expect((await b.callback(a.state,a.returned,{code:'test',accountId:'admin'})).status).toBe(400)
  expect((await b.send(provider==='apple'?'get':'post','/callback')).status).toBe(405)
  expect((await b.send('post','/login/begin').set('Origin','https://evil.test').set('x-jomla-auth-intent','oidc-v1').send({})).status).toBe(403)
  expect((await request(b.app).post(authPath(provider)+'/login/begin').set('Host',host).set('Origin',origin).set('x-jomla-auth-intent','oidc-v1').send({})).status).toBe(403)
 })
 test('expired handoff cannot be redeemed',async()=>{
  const b=build(provider),a=await b.start(),r=await b.callback(a.state,a.returned)
  now+=300000
  expect((await b.post('/login/complete',{},[a.first,pick(r,'handoff')])).status).toBe(403)
  expect(b.exchange).not.toHaveBeenCalled()
 })
})
test('disabled router has no live functionality',async()=>{
 const app=express();app.use('/oidc',createOidcAuthRouter())
 expect((await request(app).get('/oidc/callback?code=secret')).status).toBe(404)
})
test('tampered encrypted payload is destroyed without releasing code',async()=>{
 const store=createOidcHandoff({provider:'apple',collection,key:handoffKey,clock:()=>now})
 const state=rand(),browser=rand()
 await store.begin({state,browser,intent:'login',expiresAt:new Date(now+60000)})
 await store.receive({state,browser,code:'sensitive-fixture'})
 await collection.updateOne({},{$set:{ciphertext:'AAAA'}})
 await expect(store.consume({state,browser,intent:'login'})).rejects.toMatchObject({status:503})
 expect(await collection.countDocuments()).toBe(0)
})
test('missing handoff TTL refuses begin',async()=>{
 await collection.dropIndex(TTL_INDEX)
 try{const b=build('apple');expect((await b.post('/login/begin')).status).toBe(503);expect(await collection.countDocuments()).toBe(0)}
 finally{await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})}
})

test('handoff cannot cross provider or intent and stays available for intended use',async()=>{
 const state=rand(),browser=rand()
 const a=createOidcHandoff({provider:'apple',collection,key:handoffKey,clock:()=>now})
 const m=createOidcHandoff({provider:'microsoft',collection,key:handoffKey,clock:()=>now})
 await a.begin({state,browser,intent:'link',expiresAt:new Date(now+60000)})
 await expect(m.receive({state,browser,code:'fixture-code'})).rejects.toMatchObject({status:403})
 await a.receive({state,browser,code:'fixture-code'})
 await expect(a.consume({state,browser,intent:'login'})).rejects.toMatchObject({status:403})
 await expect(m.consume({state,browser,intent:'link'})).rejects.toMatchObject({status:403})
 expect(await a.consume({state,browser,intent:'link'})).toBe('fixture-code')
})
test('ambiguous durable deletion never releases code and cannot retry',async()=>{
 const state=rand(),browser=rand(),opts={provider:'apple',collection,key:handoffKey,clock:()=>now}
 const a=createOidcHandoff(opts)
 await a.begin({state,browser,intent:'login',expiresAt:new Date(now+60000)})
 await a.receive({state,browser,code:'fixture-code'})
 const ambiguous=createOidcHandoff({...opts,collection:{indexes:(...x)=>collection.indexes(...x),findOne:(...x)=>collection.findOne(...x),deleteOne:async(...x)=>{await collection.deleteOne(...x);throw Error('synthetic lost acknowledgement')}}})
 await expect(ambiguous.consume({state,browser,intent:'login'})).rejects.toThrow()
 await expect(a.consume({state,browser,intent:'login'})).rejects.toMatchObject({status:403})
})
test('duplicate and forged cookies and encoded duplicate fields refused',async()=>{
 const b=build('microsoft'),a=await b.start()
 expect((await b.callback(a.state,a.returned+'; '+a.returned)).status).toBe(403)
 expect((await b.callback(a.state,a.returned.slice(0,-2)+'!!')).status).toBe(403)
 expect((await b.send('get','/callback?state='+a.state+'&code=one&%63ode=two').set('Cookie',a.returned)).status).toBe(400)
 expect(await collection.countDocuments({phase:'returned'})).toBe(0)
})
