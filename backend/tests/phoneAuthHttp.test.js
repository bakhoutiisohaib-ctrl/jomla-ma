require('./helpers/pilotIsolation')
const express=require('express'),request=require('supertest'),mongoose=require('mongoose'),bcrypt=require('bcryptjs')
const {randomBytes}=require('node:crypto')
const {MongoMemoryServer}=require('mongodb-memory-server')
const Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog'),app=require('../server')
const {generateToken}=require('../middleware/auth')
const identity=require('../services/externalIdentity')
const {COLLECTION,TTL_INDEX,RETENTION_MS}=require('../services/phoneChallenges')
const {COLLECTION:ABUSE,TTL_INDEX:ABUSE_TTL,createPhoneAbuseGuard}=require('../services/phoneAbuseGuard')
const {createPhoneAccountFlow}=require('../services/phoneAccountFlow')
const {createPhoneAuthRouter,HEADER,headerValue}=require('../routes/phoneAuth')
const origin='https://synthetic.example.test',phone='+212612345678',password='Synthetic-only-password!'
let mongo,collection,abuse,flow,pilot,now,deliver,hash,seq=0
const key=randomBytes(32),abuseKey=randomBytes(32)
const post=path=>request(pilot).post('/api/auth/phone'+path).set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).type('json')
const auth=u=>'Bearer '+generateToken(u),ck=r=>r.headers['set-cookie'][0].split(';')[0],code=()=>deliver.mock.calls.at(-1)[0].code
const account=extra=>Supplier.create({name:'Synthetic',email:'phone-'+ ++seq+'@example.test',password:hash,role:'buyer',...extra})
async function link(u){
 const r=await post('/link/challenge').set('Authorization',auth(u)).send({phone})
 expect(r.status).toBe(200)
 return post('/link/complete').set('Authorization',auth(u)).set('Cookie',ck(r)).send({id:r.body.id,phone,code:code(),password})
}
async function begin(){const r=await post('/login/challenge').send({phone});expect(r.status).toBe(200);return r}
const finish=r=>post('/login/complete').set('Cookie',ck(r)).send({id:r.body.id,phone,code:code()})
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_phone_flow_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 await Supplier.createCollection();await Supplier.collection.createIndex({email:1},{unique:true})
 for(const {key,...opts} of identity.INDEXES)await Supplier.collection.createIndex(key,opts)
 collection=await mongoose.connection.db.createCollection(COLLECTION);await collection.createIndex({retentionUntil:1},{name:TTL_INDEX,expireAfterSeconds:0})
 abuse=await mongoose.connection.db.createCollection(ABUSE)
 await abuse.createIndex({expiresAt:1},{name:ABUSE_TTL,expireAfterSeconds:0})
 hash=await bcrypt.hash(password,4)
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{
 now=Date.now();deliver=jest.fn(async()=>({accepted:true}))
 flow=createPhoneAccountFlow({collection,key,deliver,clock:()=>now})
 pilot=express();pilot.set('trust proxy','loopback');pilot.use('/api/auth/phone',createPhoneAuthRouter({enabled:true,origin,flow,cookieKey:key,guard:createPhoneAbuseGuard({collection:abuse,key:abuseKey,clock:()=>now}),clock:()=>now}));pilot.use(app)
 await Supplier.deleteMany({});await AuditLog.deleteMany({});await collection.deleteMany({});await abuse.deleteMany({})
})
test.each(['buyer','supplier'])('existing %s links and logs in using OTP; original account and revocation preserved',async role=>{
 const u=await account({role,phone:'public-contact'})
 expect((await link(u)).status).toBe(200)
 const stored=await Supplier.findById(u._id).select('+authPhoneE164 +authPhoneLinkAuditId').lean()
 expect(stored.authPhoneE164).toBe(phone);expect(stored.phone).toBe('public-contact')
 const event=await AuditLog.findById(stored.authPhoneLinkAuditId).lean();expect(event.phase).toBe('completed');expect(event.details).toEqual({provider:'phone'})
 now+=RETENTION_MS
 const r=await begin(),result=await finish(r)
 expect(result.status).toBe(200);expect(result.body.account).toMatchObject({id:String(u._id),role})
 expect((await finish(r)).status).toBe(401)
 const bearer='Bearer '+result.body.token
 expect((await request(pilot).get('/api/suppliers/me/profile').set('Authorization',bearer)).status).toBe(200)
 expect((await request(pilot).post('/api/suppliers/logout').set('Authorization',bearer)).status).toBe(200)
 expect((await request(pilot).get('/api/suppliers/me/profile').set('Authorization',bearer)).status).toBe(401)
 expect(await Supplier.countDocuments()).toBe(1)
})
test('unverified contact phone and unproven stored phone cannot sign in',async()=>{
 await account({phone})
 expect((await finish(await begin())).status).toBe(401)
 now+=RETENTION_MS
 await Supplier.updateOne({phone},{$set:{authPhoneE164:phone}})
 expect((await finish(await begin())).status).toBe(401)
 expect(await Supplier.countDocuments()).toBe(1)
})
test('wrong origin, forged body, missing bearer and wrong browser fail before binding',async()=>{
 const u=await account()
 expect((await post('/login/challenge').set('Origin','https://other.test').send({phone})).status).toBe(403)
 expect((await post('/login/challenge').send({phone,browserSecret:'forged'})).status).toBe(400)
 expect((await post('/link/challenge').send({phone})).status).toBe(401)
 const r=await post('/link/challenge').set('Authorization',auth(u)).send({phone})
 expect(r.status).toBe(200)
 expect((await post('/link/complete').set('Authorization',auth(u)).send({id:r.body.id,phone,code:code(),password})).status).toBe(403)
 expect(await Supplier.countDocuments({authPhoneE164:phone})).toBe(0)
})
test('phone cooldown maps to 429 and no duplicate delivery',async()=>{
 await begin()
 expect((await post('/login/challenge').send({phone})).status).toBe(429)
 expect(deliver).toHaveBeenCalledTimes(1)
})
test('wrong password cannot bind and privileged account cannot start linking',async()=>{
 const u=await account(),admin=await account({role:'admin'})
 expect((await post('/link/challenge').set('Authorization',auth(admin)).send({phone})).status).toBe(403)
 const r=await post('/link/challenge').set('Authorization',auth(u)).send({phone})
 expect((await post('/link/complete').set('Authorization',auth(u)).set('Cookie',ck(r)).send({id:r.body.id,phone,code:code(),password:'wrong'})).status).toBe(403)
 expect(await Supplier.countDocuments({authPhoneE164:phone})).toBe(0)
})
test('ambiguous link audit remains blocked from phone login',async()=>{
 const u=await account();expect((await link(u)).status).toBe(200)
 await AuditLog.updateOne({targetId:u._id},{$set:{phase:'failed',failure:'PHONE_LINK_OUTCOME_UNKNOWN'}})
 now+=RETENTION_MS
 expect((await finish(await begin())).status).toBe(503)
})

test('maintenance receipt recovery is provider scoped and preserves account',async()=>{
 const u=await account();expect((await link(u)).status).toBe(200)
 const event=await AuditLog.findOne({targetId:u._id}).lean()
 const id=String(event._id)
 await AuditLog.updateOne({_id:event._id},{$set:{phase:'failed',failure:'PHONE_LINK_OUTCOME_UNKNOWN'}})
 const {inspectGoogleLinkRecovery,inspectPhoneLinkRecovery,reconcilePhoneLinkRecovery}=require('../services/googleLinkRecovery')
 expect(await inspectGoogleLinkRecovery(id)).toEqual({status:'NOT_UNRESOLVED'})
 expect(await inspectPhoneLinkRecovery(id)).toEqual({status:'RECEIPT_MATCH'})
 await expect(reconcilePhoneLinkRecovery({auditId:id})).rejects.toMatchObject({status:409})
 const before=await Supplier.findById(u._id).select('+authPhoneE164 +authPhoneLinkAuditId').lean()
 expect(await reconcilePhoneLinkRecovery({auditId:id,maintenanceConfirmed:true})).toEqual({status:'RECONCILED'})
 expect(await Supplier.findById(u._id).select('+authPhoneE164 +authPhoneLinkAuditId').lean()).toEqual(before)
 now+=RETENTION_MS
 expect((await finish(await begin())).status).toBe(200)
})

test('enabled router refuses absent abuse guard',()=>{
 expect(()=>createPhoneAuthRouter({enabled:true,origin,flow,cookieKey:key,clock:()=>now})).toThrow('PHONE_AUTH_CONFIG_INVALID')
})
