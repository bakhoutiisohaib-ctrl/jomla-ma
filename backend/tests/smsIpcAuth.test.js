require('./helpers/pilotIsolation')
const mongoose=require('mongoose'),express=require('express'),request=require('supertest')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes}=require('node:crypto')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {COLLECTION:B,BUDGET_ID}=require('../services/smsBudget')
const {COLLECTION:C,TTL_INDEX:CT}=require('../services/phoneChallenges')
const {COLLECTION:A,TTL_INDEX:AT}=require('../services/phoneAbuseGuard')
const {createPhoneIpcPilotRouter}=require('../services/phoneIpcPilotAuth')
const {createSmsIpcBroker}=require('../services/smsIpc')
const {HEADER,headerValue}=require('../routes/phoneAuth')
const Supplier=require('../models/Supplier'),identity=require('../services/externalIdentity')
const origin='https://synthetic.example.test'
const [ipcKey,otpKey,cookieKey,abuseKey]=Array.from({length:4},()=>randomBytes(32))
const suite=process.platform==='linux'?describe:describe.skip
suite('native isolated phone pilot IPC integration',()=>{
 let mongo,dir,socketPath,budget,collection,abuseCollection,broker,deliver
 beforeAll(async()=>{
  mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_sms_ipc_synthetic',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
  await mongoose.connect(mongo.getUri(),{autoIndex:false})
  const db=mongoose.connection.db
  budget=await db.createCollection(B);collection=await db.createCollection(C);abuseCollection=await db.createCollection(A)
  await collection.createIndex({retentionUntil:1},{name:CT,expireAfterSeconds:0})
  await abuseCollection.createIndex({expiresAt:1},{name:AT,expireAfterSeconds:0})
  await Supplier.createCollection()
  for(const {key,...opts} of identity.INDEXES)await Supplier.collection.createIndex(key,opts)
 },30000)
 afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
 beforeEach(async()=>{
  await budget.deleteMany({});await collection.deleteMany({});await abuseCollection.deleteMany({})
  await budget.insertOne({_id:BUDGET_ID,version:1,enabled:true,maxMessages:2,used:0})
  dir=await fs.mkdtemp(path.join(os.tmpdir(),'sip-http-'));socketPath=path.join(dir,'sms.sock')
  deliver=jest.fn(async()=>({accepted:true}))
  broker=createSmsIpcBroker({socketPath,key:ipcKey,deliver});await broker.start()
 })
 afterEach(async()=>{if(broker)await broker.close();if(dir)await fs.rm(dir,{recursive:true,force:true})})
 const config=()=>({socketPath,ipcKey,otpKey,cookieKey,abuseKey,collection,budgetCollection:budget,abuseCollection,maxMessages:2,origin})
 const app=extra=>{const p=express();p.set('trust proxy','loopback');p.use('/api/auth/phone',createPhoneIpcPilotRouter({...config(),...extra}));return p}
 const post=(p,phone)=>request(p).post('/api/auth/phone/login/challenge').set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).send({phone})
 const used=async()=>(await budget.findOne({_id:BUDGET_ID})).used
 test('HTTP + Mongo budget + actual authenticated Unix channel, capped at two',async()=>{
  const p=app()
  for(const phone of ['+212612345678','+212712345678']){
   const r=await post(p,phone);expect(r.status).toBe(200);expect(Object.keys(r.body).sort()).toEqual(['expiresAt','id'])
  }
  expect(deliver).toHaveBeenCalledTimes(2);expect(await used()).toBe(2)
  expect(deliver.mock.calls.every(([x])=>/^\d{6}$/.test(x.code))).toBe(true)
  expect((await post(p,'+212612345679')).status).toBe(503)
  expect(await used()).toBe(2);expect(deliver).toHaveBeenCalledTimes(2)
 })
 test('broker outage retains reservation and leaves challenge unusable',async()=>{
  await broker.close()
  expect((await post(app(),'+212612345678')).status).toBe(503)
  expect(await used()).toBe(1);expect(deliver).not.toHaveBeenCalled()
  expect(await collection.countDocuments({state:'sending'})).toBe(1)
 })
 test('wrong IPC credential consumes reservation without sending',async()=>{
  expect((await post(app({ipcKey:randomBytes(32)}),'+212612345678')).status).toBe(503)
  expect(await used()).toBe(1);expect(deliver).not.toHaveBeenCalled()
 })
 test('provider rejection retains reservation, never retries',async()=>{
  deliver.mockRejectedValueOnce(Error('private provider data'))
  const r=await post(app(),'+212612345678');expect(r.status).toBe(503)
  expect(JSON.stringify(r.body)).not.toContain('private')
  expect(await used()).toBe(1);expect(deliver).toHaveBeenCalledTimes(1)
 })
 test('rejects direct fallback and shared IPC secrets',()=>{
  for(const extra of [{deliver},{ipcKey:otpKey},{ipcKey:cookieKey},{ipcKey:abuseKey},{ipcKey:null}])expect(()=>app(extra)).toThrow()
 })
})
