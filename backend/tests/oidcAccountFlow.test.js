require('./helpers/pilotIsolation')
const mongoose=require('mongoose'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),request=require('supertest')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes,generateKeyPairSync}=require('node:crypto')
const app=require('../server'),Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const {INDEXES,ACTION,UNKNOWN,createOidcAccountFlow}=require('../services/oidcAccountFlow')
const {COLLECTION,TTL_INDEX}=require('../services/oidcAuthorizationFlow')
const rsa=generateKeyPairSync('rsa',{modulusLength:2048}),ec=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
const tenant='11111111-1111-1111-1111-111111111111',client='22222222-2222-2222-2222-222222222222'
const msIssuer='https://login.microsoftonline.com/'+tenant+'/v2.0',password='Synthetic-only-password!'
const random=()=>randomBytes(32).toString('base64url')
let mongo,collection,now,browser,hash,seq=0
const session=u=>({id:String(u._id),tokenVersion:0})
const field=p=>p==='apple'?'authAppleIdentityHash':'authMicrosoftIdentityHash'
const receipt=p=>p==='apple'?'authAppleLinkAuditId':'authMicrosoftLinkAuditId'
const make=(provider,exchange,options={})=>createOidcAccountFlow({provider,clientId:provider==='apple'?'ma.synthetic.jomla.web':client,tenant,redirectUri:'https://jomla.example.test/auth/callback',appleTeamId:'TEAM123456',appleKeyId:'KEY1234567',applePrivateKey:ec.privateKey.export({format:'pem',type:'pkcs8'}),microsoftSecret:'synthetic-only',collection,resolveKey:async()=>({...rsa.publicKey.export({format:'jwk'}),kid:'test',issuer:msIssuer}),exchange,clock:()=>now,...options})
const account=extra=>Supplier.create({name:'Synthetic',email:'oidc-'+ ++seq+'@example.test',password:hash,role:'buyer',...extra})
async function attempt(provider,user,subject='same-subject',extra={}){
 let nonce
 const exchange=jest.fn(async()=>({status:200,idToken:jwt.sign({iss:provider==='apple'?'https://appleid.apple.com':msIssuer,aud:provider==='apple'?'ma.synthetic.jomla.web':client,sub:subject,nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+600,...(provider==='microsoft'?{ver:'2.0',tid:tenant}:{}),...extra},rsa.privateKey,{algorithm:'RS256',keyid:'test'})}))
 const flow=make(provider,exchange)
 const start=user?await flow.beginLink(browser,session(user)):await flow.beginLogin(browser)
 const params=new URL(start.authorizationUrl).searchParams;nonce=params.get('nonce')
 const input={state:params.get('state'),code:'synthetic-code',browserSecret:browser,...(user?{session:session(user),password}:{})}
 return {flow,input,exchange,complete:()=>user?flow.completeLink(input):flow.completeLogin(input)}
}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_oidc_account_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 await Supplier.createCollection();await Supplier.collection.createIndex({email:1},{unique:true})
 for(const {key,...opts} of INDEXES)await Supplier.collection.createIndex(key,opts)
 collection=await mongoose.connection.db.createCollection(COLLECTION);await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
 hash=await bcrypt.hash(password,4)
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{jest.restoreAllMocks();now=Date.now();browser=random();await Supplier.deleteMany({});await AuditLog.deleteMany({});await collection.deleteMany({})})
describe.each(['apple','microsoft'])('%s account pilot',provider=>{
 test.each(['buyer','supplier'])('links explicitly and logs in as actual %s with real protected API and logout',async role=>{
   const u=await account({role,profilePending:role==='buyer'})
   expect(await (await attempt(provider,u)).complete()).toEqual({id:String(u._id),provider,linked:true})
   const result=await (await attempt(provider,null,'same-subject',{role:'admin',email:'other@example.test'})).complete()
   expect(result.account).toEqual({id:String(u._id),role,profilePending:role==='buyer'})
   const auth='Bearer '+result.token
   const profile=await request(app).get('/api/suppliers/me/profile').set('Authorization',auth)
   expect(profile.status).toBe(200);expect(profile.body.role).toBe(role)
   for(const f of [field(provider),receipt(provider),'password'])expect(profile.body).not.toHaveProperty(f)
   const event=await AuditLog.findOne({action:ACTION}).lean()
   expect(event.details).toEqual({provider});expect(event.phase).toBe('completed')
   expect(JSON.stringify(event)).not.toContain('same-subject');expect(JSON.stringify(event)).not.toContain(password)
   expect((await request(app).post('/api/suppliers/logout').set('Authorization',auth)).status).toBe(200)
   expect((await request(app).get('/api/suppliers/me/profile').set('Authorization',auth)).status).toBe(401)
 })
 test('matching email never links or creates an account',async()=>{
   const u=await account()
   await expect((await attempt(provider,null,'unlinked',{email:u.email,email_verified:true})).complete()).rejects.toMatchObject({status:401})
   expect(await Supplier.countDocuments()).toBe(1)
 })
 test('wrong password burns challenge without binding',async()=>{
   const u=await account(),a=await attempt(provider,u)
   await expect(a.flow.completeLink({...a.input,password:'wrong'})).rejects.toMatchObject({status:403})
   await expect(a.complete()).rejects.toMatchObject({status:401})
   expect((await Supplier.findById(u._id).select('+'+field(provider)))[field(provider)]).toBeUndefined()
 })
 test('two accounts cannot claim the same identity concurrently',async()=>{
   const a=await attempt(provider,await account()),b=await attempt(provider,await account())
   const results=await Promise.allSettled([a.complete(),b.complete()])
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
   expect(await Supplier.countDocuments({[field(provider)]:{$exists:true}})).toBe(1)
 })
 test('binding cannot be silently replaced',async()=>{
   const u=await account();await (await attempt(provider,u)).complete()
   await expect(attempt(provider,u,'new-subject')).rejects.toMatchObject({status:409})
 })
 test.each(['admin','staff'])('privileged %s cannot link',async role=>{
   await expect(attempt(provider,await account({role}))).rejects.toMatchObject({status:403})
 })
 test('revoked link session denied before exchange',async()=>{
   const u=await account(),a=await attempt(provider,u)
   await Supplier.updateOne({_id:u._id},{$inc:{tokenVersion:1}})
   await expect(a.complete()).rejects.toMatchObject({status:403});expect(a.exchange).not.toHaveBeenCalled()
 })
 test('disabled account and missing audit receipt cannot sign in',async()=>{
   const u=await account();await (await attempt(provider,u)).complete()
   await Supplier.updateOne({_id:u._id},{$set:{isActive:false}})
   await expect((await attempt(provider)).complete()).rejects.toMatchObject({status:401})
   await Supplier.updateOne({_id:u._id},{$set:{isActive:true},$unset:{[receipt(provider)]:''}})
   await expect((await attempt(provider)).complete()).rejects.toMatchObject({status:401})
 })
 test('unresolved audit blocks login',async()=>{
   const u=await account();await (await attempt(provider,u)).complete()
   await AuditLog.updateOne({targetId:u._id},{$set:{phase:'failed',failure:UNKNOWN}})
   await expect((await attempt(provider)).complete()).rejects.toMatchObject({status:503})
 })
 test('ambiguous write cannot produce usable session',async()=>{
   const u=await account(),a=await attempt(provider,u),original=Supplier.updateOne.bind(Supplier)
   jest.spyOn(Supplier,'updateOne').mockImplementationOnce(async(...args)=>{await original(...args);throw Error('private db details')})
   await expect(a.complete()).rejects.toMatchObject({status:503,message:UNKNOWN})
   expect((await AuditLog.findOne({targetId:u._id})).failure).toBe(UNKNOWN)
   await expect((await attempt(provider)).complete()).rejects.toMatchObject({status:503})
 })
 test('missing unique index prevents flow',async()=>{
   const spec=INDEXES.find(i=>i.name.includes(provider));await Supplier.collection.dropIndex(spec.name)
   try{await expect(attempt(provider)).rejects.toMatchObject({status:503})}
   finally{const {key,...opts}=spec;await Supplier.collection.createIndex(key,opts)}
 })
})
test('identical subjects from different providers can belong to different accounts',async()=>{
 const a=await account(),b=await account()
 await (await attempt('apple',a)).complete();await (await attempt('microsoft',b)).complete()
 expect((await (await attempt('apple')).complete()).account.id).toBe(String(a._id))
 expect((await (await attempt('microsoft')).complete()).account.id).toBe(String(b._id))
})

test('common Microsoft issuer separation through explicit buyer/supplier linking and session issuance',async()=>{
 const personal='9188040d-6c67-4c5b-b112-36a304b66dad'
 const options={tenant:'common',microsoftCommon:true,resolveKey:async()=>({...rsa.publicKey.export({format:'jwk'}),kid:'test',issuer:'https://login.microsoftonline.com/{tenantid}/v2.0'})}
 const shared='same-subject-across-issuers'
 async function perform(user,tid){
  let nonce
  const exchange=jest.fn(async()=>({status:200,idToken:jwt.sign({iss:'https://login.microsoftonline.com/'+tid+'/v2.0',aud:client,sub:shared,nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+600,ver:'2.0',tid},rsa.privateKey,{algorithm:'RS256',keyid:'test'})}))
  const flow=make('microsoft',exchange,options)
  const params=new URL((user?await flow.beginLink(browser,session(user)):await flow.beginLogin(browser)).authorizationUrl).searchParams
  nonce=params.get('nonce')
  const input={state:params.get('state'),code:'synthetic-code',browserSecret:browser,...(user?{session:session(user),password}:{})}
  return user?flow.completeLink(input):flow.completeLogin(input)
 }
 const buyer=await account({role:'buyer'}),supplier=await account({role:'supplier'})
 await perform(buyer,personal);await perform(supplier,tenant)
 const one=await perform(null,personal),two=await perform(null,tenant)
 expect(one.account.id).toBe(String(buyer._id));expect(two.account.id).toBe(String(supplier._id))
 expect(one.account.role).toBe('buyer');expect(two.account.role).toBe('supplier')
 for(const result of [one,two]){
  const p=await request(app).get('/api/suppliers/me/profile').set('Authorization','Bearer '+result.token)
  expect(p.status).toBe(200);expect(p.body.role).toBe(result.account.role)
 }
 await expect(perform(null,'33333333-3333-3333-3333-333333333333')).rejects.toMatchObject({status:401})
 expect(await Supplier.countDocuments()).toBe(2)
})

const {inspectOidcReadiness}=require('../services/oidcReadiness')
const {inspectOidcLinkRecovery,reconcileOidcLinkRecovery}=require('../services/oidcLinkRecovery')
const {COLLECTION:HANDOFF,TTL_INDEX:HANDOFF_TTL}=require('../services/oidcHandoff')
const {COLLECTION:ABUSE,TTL_INDEX:ABUSE_TTL}=require('../services/oidcAbuseGuard')
describe('OIDC maintenance receipt recovery',()=>{
 test.each(['apple','microsoft'])('%s ambiguous committed binding reconciles only with exact receipt',async provider=>{
  const u=await account(),a=await attempt(provider,u),original=Supplier.updateOne.bind(Supplier)
  jest.spyOn(Supplier,'updateOne').mockImplementationOnce(async(...args)=>{await original(...args);throw Error('synthetic lost acknowledgement')})
  await expect(a.complete()).rejects.toMatchObject({status:503});jest.restoreAllMocks()
  const e=await AuditLog.findOne({targetId:u._id}).lean(),auditId=String(e._id)
  const before=await Supplier.findById(u._id).select('+'+field(provider)+' +'+receipt(provider)+' +password +tokenVersion').lean()
  expect(await inspectOidcLinkRecovery({provider,auditId})).toEqual({status:'RECEIPT_MATCH'})
  expect(await inspectOidcLinkRecovery({provider:provider==='apple'?'microsoft':'apple',auditId})).toEqual({status:'NOT_UNRESOLVED'})
  await expect(reconcileOidcLinkRecovery({provider,auditId})).rejects.toMatchObject({status:409})
  await expect((await attempt(provider)).complete()).rejects.toMatchObject({status:503})
  expect(await reconcileOidcLinkRecovery({provider,auditId,maintenanceConfirmed:true})).toEqual({status:'RECONCILED'})
  expect(await Supplier.findById(u._id).select('+'+field(provider)+' +'+receipt(provider)+' +password +tokenVersion').lean()).toEqual(before)
  expect((await AuditLog.findById(e._id)).details.recovery).toBe('receipt-confirmed-v1')
  expect((await (await attempt(provider)).complete()).account.id).toBe(String(u._id))
  expect(await reconcileOidcLinkRecovery({provider,auditId,maintenanceConfirmed:true})).toEqual({status:'NOT_UNRESOLVED'})
 })
 test('uncommitted binding and wrong actor cannot be inferred or reconciled',async()=>{
  const u=await account(),other=await account()
  const e=await AuditLog.create({action:ACTION,targetType:'Supplier',targetId:u._id,performedBy:{id:u._id,role:'buyer'},details:{provider:'apple'},phase:'pending'})
  const opts={provider:'apple',auditId:String(e._id),maintenanceConfirmed:true}
  expect(await reconcileOidcLinkRecovery(opts)).toEqual({status:'MANUAL_REVIEW'})
  await Supplier.updateOne({_id:u._id},{$set:{authAppleIdentityHash:'a'.repeat(64),authAppleLinkAuditId:String(e._id)}})
  await AuditLog.updateOne({_id:e._id},{$set:{'performedBy.id':other._id}})
  expect(await reconcileOidcLinkRecovery(opts)).toEqual({status:'MANUAL_REVIEW'})
  expect((await AuditLog.findById(e._id)).phase).toBe('pending')
 })
})
describe('read-only OIDC database preflight',()=>{
 let db,seq2=0
 beforeEach(async()=>{db=mongoose.connection.getClient().db('jomla_oidc_readiness_isolated_'+ ++seq2);await db.createCollection('suppliers');await db.createCollection('auditlogs')})
 const setup=async db=>{
  for(const {key,...opts} of INDEXES)await db.collection('suppliers').createIndex(key,opts)
  await db.collection(COLLECTION).createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
  await db.collection(HANDOFF).createIndex({expiresAt:1},{name:HANDOFF_TTL,expireAfterSeconds:0})
  await db.collection(ABUSE).createIndex({expiresAt:1},{name:ABUSE_TTL,expireAfterSeconds:0})
 }
 test('reports missing setup without mutating schema, then passes additive fixture setup',async()=>{
  const before=await db.listCollections().toArray(),r=await inspectOidcReadiness(db)
  expect(r.status).toBe('SETUP_REQUIRED');expect(r.missing).toHaveLength(8);expect(await db.listCollections().toArray()).toEqual(before)
  await setup(db);expect((await inspectOidcReadiness(db)).status).toBe('DATABASE_CHECK_PASS')
 })
 test('linked identity requires completed correct provider audit and role',async()=>{
  await setup(db)
  const id=new mongoose.Types.ObjectId(),audit=new mongoose.Types.ObjectId()
  await db.collection('suppliers').insertOne({_id:id,role:'buyer',authMicrosoftIdentityHash:'a'.repeat(64),authMicrosoftLinkAuditId:String(audit)})
  await db.collection('auditlogs').insertOne({_id:audit,action:ACTION,targetType:'Supplier',targetId:id,performedBy:{id,role:'buyer'},phase:'completed',details:{provider:'microsoft'}})
  expect((await inspectOidcReadiness(db)).status).toBe('DATABASE_CHECK_PASS')
  await db.collection('auditlogs').updateOne({_id:audit},{$set:{'details.provider':'apple'}})
  const r=await inspectOidcReadiness(db)
  expect(r.status).toBe('BLOCKED');expect(r.blockers).toContain('OIDC_RECEIPT_REVIEW');expect(JSON.stringify(r)).not.toContain('a'.repeat(64))
 })
 test('duplicate malformed identity and ambiguous audit deny readiness',async()=>{
  await db.collection('suppliers').insertMany([{authAppleIdentityHash:'a'.repeat(64)},{authAppleIdentityHash:'a'.repeat(64)},{authMicrosoftIdentityHash:['invalid']}])
  await db.collection('auditlogs').insertOne({action:ACTION,targetType:'Supplier',phase:'failed',failure:UNKNOWN})
  const r=await inspectOidcReadiness(db)
  expect(r.status).toBe('BLOCKED');expect(r.blockers).toEqual(expect.arrayContaining(['DUPLICATE_IDENTITY','MALFORMED_IDENTITY','UNRESOLVED_LINK_AUDIT']))
 })
 test('wrong TTL and live callback rows block without deleting anything',async()=>{
  await db.collection(HANDOFF).createIndex({expiresAt:1},{name:HANDOFF_TTL,expireAfterSeconds:3600})
  await db.collection(HANDOFF).insertOne({expiresAt:new Date(Date.now()+60000)})
  const r=await inspectOidcReadiness(db)
  expect(r.blockers).toEqual(expect.arrayContaining(['INDEX_DEFINITION_MISMATCH','ACTIVE_CALLBACK_STATE']))
  expect(await db.collection(HANDOFF).countDocuments()).toBe(1)
 })
 test('connection errors return sanitized blocked status',async()=>{
  const r=await inspectOidcReadiness({listCollections(){throw Error('private database URI')}})
  expect(r.blockers).toEqual(['INSPECTION_UNAVAILABLE']);expect(r.status).toBe('BLOCKED')
 })
})
test('default app rejects both provider callbacks before logging or enabling',async()=>{
 for(const p of ['apple','microsoft']){
  const r=await request(app).get('/api/auth/oidc/'+p+'/callback?code=synthetic-not-for-logs')
  expect(r.status).toBe(404);expect(r.body).toEqual({code:'OIDC_AUTH_DISABLED'});expect(r.headers['cache-control']).toContain('no-store')
 }
 expect((await request(app).get('/api/auth/methods')).body).toEqual({google:false,phone:false})
})
