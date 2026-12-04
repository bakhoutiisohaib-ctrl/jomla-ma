require('./helpers/pilotIsolation')
const express=require('express'),request=require('supertest'),mongoose=require('mongoose'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {generateKeyPairSync,randomBytes}=require('node:crypto')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {createGoogleKeyIpcBroker}=require('../services/googleKeyIpc')
const {COLLECTION,TTL_INDEX}=require('../services/googleChallenges')
const {HEADER,headerValue}=require('../routes/googleAuth')
const Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const identity=require('../services/externalIdentity'),{generateToken}=require('../middleware/auth')
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const other=generateKeyPairSync('rsa',{modulusLength:2048})
const pub={...publicKey.export({format:'jwk'}),kid:'ipc-test-key',alg:'RS256',use:'sig'}
const second={...other.publicKey.export({format:'jwk'}),kid:'ipc-next-key',alg:'RS256',use:'sig'}
const origin='https://ipc-pilot.example.test',clientId='ipc-pilot.apps.googleusercontent.com',password='Synthetic-only-password!',ipcKey=randomBytes(32),cookieKey=randomBytes(32),base='/api/auth/google'
const linux=process.platform==='linux'?describe:describe.skip
linux('isolated Google pilot with actual Unix IPC and MongoDB',()=>{
 let mongo,collection,dir,socketPath,broker,pilot,app,createGooglePilotRouter,hash,now,fetchSpy,lookups,keys,serial=0
 const cfg=()=>({collection,clientId,origin,socketPath,ipcKey,cookieKey,clock:()=>now})
 const make=(opts={})=>{const a=express();a.set('trust proxy','loopback');a.use(base,createGooglePilotRouter({...cfg(),...opts}));a.use(app);return a}
 async function startBroker(){broker=createGoogleKeyIpcBroker({socketPath,key:ipcKey,resolveKey:async kid=>{lookups++;return keys.get(kid)||null}});await broker.start()}
 const post=(p,a=pilot)=>request(a).post(base+p).set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).set('Sec-Fetch-Site','same-origin').type('json')
 const cookie=r=>r.headers['set-cookie'][0].split(';')[0]
 const sign=(c,extra={},key=privateKey,kid=pub.kid)=>jwt.sign({iss:'https://accounts.google.com',aud:clientId,sub:'subject',nonce:c.nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,...extra},key,{algorithm:'RS256',keyid:kid})
 async function account(extra={}){return Supplier.create({name:'Synthetic',email:'ipc-google-'+ ++serial+'@example.test',password:hash,role:'buyer',...extra})}
 const auth=u=>'Bearer '+generateToken(u)
 async function challenge(a=pilot){const r=await post('/login/challenge',a).send({});expect(r.status).toBe(200);return {c:r.body,ck:cookie(r)}}
 const complete=(c,ck,token,a=pilot)=>post('/login/complete',a).set('Cookie',ck).send({id:c.id,token})
 beforeAll(async()=>{
   // Install before importing the composition/flow: even its direct default resolver would capture this spy.
   fetchSpy=jest.spyOn(globalThis,'fetch').mockRejectedValue(Error('DIRECT_NETWORK_FORBIDDEN'))
   ;({createGooglePilotRouter}=require('../services/googlePilotAuth'))
   app=require('../server')
   dir=await fs.mkdtemp(path.join(os.tmpdir(),'jomla-google-ipc-auth-'));socketPath=path.join(dir,'keys.sock')
   mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_google_ipc_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
   await mongoose.connect(mongo.getUri(),{autoIndex:false})
   await Supplier.createCollection();await Supplier.collection.createIndex({email:1},{unique:true})
   for(const {key,...opts} of identity.INDEXES)await Supplier.collection.createIndex(key,opts)
   collection=await mongoose.connection.db.createCollection(COLLECTION);await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
   hash=await bcrypt.hash(password,4)
 },60000)
 beforeEach(async()=>{now=Date.now();lookups=0;keys=new Map([[pub.kid,pub]]);fetchSpy.mockClear();await Supplier.deleteMany({});await AuditLog.deleteMany({});await collection.deleteMany({});await startBroker();pilot=make()})
 afterEach(async()=>{try{if(broker)await broker.close()}finally{expect(fetchSpy).not.toHaveBeenCalled()}})
 afterAll(async()=>{if(broker)await broker.close();await mongoose.disconnect();if(mongo)await mongo.stop();if(dir)await fs.rm(dir,{recursive:true,force:true});if(fetchSpy)fetchSpy.mockRestore()})
 test('explicit isolated assembly rejects invalid config and same IPC/cookie secret',()=>{
   for(const opts of [{ipcKey:undefined},{cookieKey:ipcKey},{socketPath:'relative'},{origin:'http://ipc-pilot.example.test'},{clientId:'invalid'}])expect(()=>make(opts)).toThrow()
 })
 test.each(['buyer','supplier'])('actual HTTP link and login through IPC for existing %s; logout revokes token',async role=>{
   const u=await account({role}),a=auth(u)
   const b=await post('/link/challenge').set('Authorization',a).send({});expect(b.status).toBe(200)
   const linked=await post('/link/complete').set('Authorization',a).set('Cookie',cookie(b)).send({id:b.body.id,token:sign(b.body),password});expect(linked.status).toBe(200);expect(linked.body.id).toBe(String(u._id))
   const {c,ck}=await challenge();const result=await complete(c,ck,sign(c,{role:'admin'}));expect(result.status).toBe(200);expect(result.body.account.role).toBe(role)
   const bearer='Bearer '+result.body.token
   expect((await request(pilot).get('/api/suppliers/me/profile').set('Authorization',bearer)).status).toBe(200)
   expect((await request(pilot).post('/api/suppliers/logout').set('Authorization',bearer)).status).toBe(200)
   expect((await request(pilot).get('/api/suppliers/me/profile').set('Authorization',bearer)).status).toBe(401)
   expect(await Supplier.countDocuments()).toBe(1);expect(await AuditLog.countDocuments({action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',phase:'completed'})).toBe(1)
   expect(lookups).toBe(2);expect(await collection.countDocuments()).toBe(0)
 })
 test('forged, expired, wrong audience, wrong nonce and unknown kid rejected, challenge retained',async()=>{
   await account({authGoogleSubject:'subject'});const {c,ck}=await challenge(),t=Math.floor(now/1000)
   for(const token of [sign(c,{},other.privateKey),sign(c,{iat:t-120,exp:t-1}),sign(c,{aud:'wrong.apps.googleusercontent.com'}),sign(c,{nonce:randomBytes(32).toString('base64url')}),sign(c,{},privateKey,'unknown')]){
     const r=await complete(c,ck,token);expect(r.status).toBe(401);expect(r.body).toEqual({code:'GOOGLE_AUTH_REJECTED'});expect(await collection.countDocuments()).toBe(1)
   }
   expect((await complete(c,ck,sign(c))).status).toBe(200);expect((await complete(c,ck,sign(c))).status).toBe(401);expect(lookups).toBe(6)
 })
 test('broker shutdown refuses login with sanitized 503; restart preserves valid unconsumed challenge',async()=>{
   await account({authGoogleSubject:'subject'});const {c,ck}=await challenge(),token=sign(c)
   await broker.close();const r=await complete(c,ck,token);expect(r.status).toBe(503);expect(r.body).toEqual({code:'GOOGLE_AUTH_UNAVAILABLE'});expect(await collection.countDocuments()).toBe(1);expect(lookups).toBe(0)
   await startBroker();expect((await complete(c,ck,token)).status).toBe(200);expect(await collection.countDocuments()).toBe(0);expect(lookups).toBe(1)
 })
 test('wrong IPC HMAC cannot log in even with valid synthetic token',async()=>{
   await account({authGoogleSubject:'subject'});const a=make({ipcKey:randomBytes(32)}),{c,ck}=await challenge(a)
   const r=await complete(c,ck,sign(c),a);expect(r.status).toBe(503);expect(r.body).toEqual({code:'GOOGLE_AUTH_UNAVAILABLE'});expect(lookups).toBe(0);expect(await collection.countDocuments()).toBe(1)
 })
 test('broker returns changed key set without API restart; old key refused and new key verified',async()=>{
   await account({authGoogleSubject:'subject'});const {c,ck}=await challenge();keys=new Map([[second.kid,second]])
   expect((await complete(c,ck,sign(c))).status).toBe(401)
   expect((await complete(c,ck,sign(c,{},other.privateKey,second.kid))).status).toBe(200);expect(lookups).toBe(2)
 })
 test('two simultaneous completions of same challenge issue exactly one session',async()=>{
   await account({authGoogleSubject:'subject'});const {c,ck}=await challenge(),token=sign(c)
   const results=await Promise.all([complete(c,ck,token),complete(c,ck,token)]);expect(results.map(r=>r.status).sort()).toEqual([200,401]);expect(await collection.countDocuments()).toBe(0)
 })
 test('default application remains disabled and methods false, independent of pilot',async()=>{
   expect((await post('/login/challenge',app).send({})).status).toBe(404)
   expect((await request(app).post('/api/auth/phone/login/challenge').send({phone:'0612345678'})).status).toBe(404)
   expect((await request(app).get('/api/auth/methods')).body).toEqual({google:false,phone:false})
   expect(await collection.countDocuments()).toBe(0);expect(lookups).toBe(0)
 })
})
