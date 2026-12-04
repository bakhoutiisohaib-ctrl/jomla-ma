require('./helpers/pilotIsolation')
const request=require('supertest'),mongoose=require('mongoose'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken')
const {generateKeyPairSync,randomBytes}=require('node:crypto')
const {MongoMemoryServer}=require('mongodb-memory-server')
const app=require('../server'),Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const identity=require('../services/externalIdentity')
const {COLLECTION,TTL_INDEX}=require('../services/googleChallenges')
const {ACTION,UNKNOWN,createGoogleAccountFlow}=require('../services/googleAccountFlow')
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'}
const clientId='synthetic-client.apps.googleusercontent.com',password='Synthetic-only-password!'
const browser=()=>randomBytes(32).toString('base64url')
let mongo,collection,flow,now,secret,hash,seq=0
const session=user=>({id:String(user._id),tokenVersion:0})
const sign=(c,sub='subject',extra={})=>jwt.sign({iss:'https://accounts.google.com',aud:clientId,sub,nonce:c.nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,...extra},privateKey,{algorithm:'RS256',keyid:jwk.kid})
const make=(resolveKey=async()=>jwk)=>createGoogleAccountFlow({collection,clientId,resolveKey,clock:()=>now})
async function account(extra={}){return Supplier.create({name:'Synthetic',email:'google-flow-'+ ++seq+'@example.test',password:hash,role:'buyer',...extra})}
async function link(user,sub='subject',overrides={}){
 const c=await flow.beginLink(secret,session(user))
 return flow.completeLink({id:c.id,token:sign(c,sub),browserSecret:secret,session:session(user),password,...overrides})
}
async function login(sub='subject',extra={}){
 const c=await flow.beginLogin(secret)
 return flow.completeLogin({id:c.id,token:sign(c,sub,extra),browserSecret:secret})
}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_google_account_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 await Supplier.createCollection();await Supplier.collection.createIndex({email:1},{unique:true})
 for(const {key,...opts} of identity.INDEXES)await Supplier.collection.createIndex(key,opts)
 collection=await mongoose.connection.db.createCollection(COLLECTION)
 await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
 hash=await bcrypt.hash(password,4)
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{jest.restoreAllMocks();now=Date.now();secret=browser();flow=make();await Supplier.deleteMany({});await AuditLog.deleteMany({});await collection.deleteMany({})})
test.each(['buyer','supplier'])('explicit link then login to same %s, actual protected HTTP profile and logout',async role=>{
 const user=await account({role,profilePending:role==='buyer'})
 expect(await link(user)).toEqual({id:String(user._id),provider:'google',linked:true})
 const result=await login('subject',{email:'other@example.test',role:'admin'})
 expect(result.account).toEqual({id:String(user._id),role,profilePending:role==='buyer'})
 const auth='Bearer '+result.token
 const profile=await request(app).get('/api/suppliers/me/profile').set('Authorization',auth)
 expect(profile.status).toBe(200);expect(profile.body.role).toBe(role)
 expect(profile.body).not.toHaveProperty('authGoogleSubject');expect(profile.body).not.toHaveProperty('password')
 expect(await Supplier.countDocuments()).toBe(1)
 const audit=await AuditLog.findOne({action:ACTION}).lean()
 expect(audit.phase).toBe('completed');expect(audit.details).toEqual({provider:'google'})
 expect(JSON.stringify(audit)).not.toContain(password);expect(JSON.stringify(audit)).not.toContain(secret)
 expect((await request(app).post('/api/suppliers/logout').set('Authorization',auth)).status).toBe(200)
 expect((await request(app).get('/api/suppliers/me/profile').set('Authorization',auth)).status).toBe(401)
})
test('matching Google email is never enough to login or create account',async()=>{
 const user=await account()
 await expect(login('unlinked',{email:user.email,email_verified:true})).rejects.toMatchObject({status:401})
 expect(await Supplier.countDocuments()).toBe(1)
 expect((await Supplier.findById(user._id).select('+authGoogleSubject')).authGoogleSubject).toBeUndefined()
})
test('wrong password consumes challenge but cannot bind; audit is sanitized',async()=>{
 const user=await account(),c=await flow.beginLink(secret,session(user))
 const input={id:c.id,token:sign(c),browserSecret:secret,session:session(user),password:'wrong'}
 await expect(flow.completeLink(input)).rejects.toMatchObject({status:403})
 await expect(flow.completeLink({...input,password})).rejects.toMatchObject({status:401})
 expect((await AuditLog.findOne({action:ACTION})).failure).toBe('EXTERNAL_REAUTH_REQUIRED')
 expect((await Supplier.findById(user._id).select('+authGoogleSubject')).authGoogleSubject).toBeUndefined()
})
test('login proof cannot cross over to linking or another browser/account',async()=>{
 const a=await account(),b=await account(),c=await flow.beginLink(secret,session(a)),token=sign(c)
 await expect(flow.completeLogin({id:c.id,token,browserSecret:secret})).rejects.toMatchObject({status:401})
 for(const change of [{browserSecret:browser()},{session:session(b)}])
   await expect(flow.completeLink({id:c.id,token,browserSecret:secret,session:session(a),password,...change})).rejects.toMatchObject({status:401})
 expect(await flow.completeLink({id:c.id,token,browserSecret:secret,session:session(a),password})).toMatchObject({id:String(a._id)})
})
test.each(['admin','staff'])('privileged %s cannot link or sign in through Google',async role=>{
 const user=await account({role,authGoogleSubject:'subject'})
 await expect(flow.beginLink(secret,session(user))).rejects.toMatchObject({status:403})
 await expect(login()).rejects.toMatchObject({status:401})
})
test('revoked session cannot complete link',async()=>{
 const user=await account(),c=await flow.beginLink(secret,session(user))
 await Supplier.updateOne({_id:user._id},{$inc:{tokenVersion:1}})
 await expect(flow.completeLink({id:c.id,token:sign(c),browserSecret:secret,session:session(user),password})).rejects.toMatchObject({status:403})
 expect((await Supplier.findById(user._id).select('+authGoogleSubject')).authGoogleSubject).toBeUndefined()
})
test('disabled account cannot sign in',async()=>{await account({isActive:false,authGoogleSubject:'subject'});await expect(login()).rejects.toMatchObject({status:401})})
test('same valid Google token yields only one session response under concurrency',async()=>{
 await account({authGoogleSubject:'subject'})
 const c=await flow.beginLogin(secret),token=sign(c)
 const result=await Promise.allSettled(Array.from({length:12},()=>make().completeLogin({id:c.id,token,browserSecret:secret})))
 expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1)
 expect(result.filter(r=>r.status==='rejected').every(r=>r.reason.status===401)).toBe(true)
})
test('cannot replace binding or link one Google subject to a second account',async()=>{
 const a=await account(),b=await account()
 await link(a)
 await expect(link(a,'second')).rejects.toMatchObject({status:409})
 await expect(link(b)).rejects.toMatchObject({status:409})
 expect(await Supplier.countDocuments({authGoogleSubject:'subject'})).toBe(1)
})
test('unresolved audit blocks new link and external login until reviewed',async()=>{
 const user=await account({authGoogleSubject:'subject'})
 const audit=await AuditLog.create({action:ACTION,targetType:'Supplier',targetId:user._id,phase:'pending',details:{provider:'google'}})
 await expect(flow.beginLink(secret,session(user))).rejects.toMatchObject({status:503})
 await expect(login()).rejects.toMatchObject({status:503})
 await AuditLog.updateOne({_id:audit._id},{$set:{phase:'failed',failure:UNKNOWN}})
 await expect(login()).rejects.toMatchObject({status:503})
 await AuditLog.updateOne({_id:audit._id},{$set:{phase:'completed'},$unset:{failure:''}})
 expect((await login()).account.id).toBe(String(user._id))
})
test('ambiguous binding write fails closed, including later login',async()=>{
 const user=await account(),original=identity.bindToExistingAccount
 jest.spyOn(identity,'bindToExistingAccount').mockImplementationOnce(async args=>{await original(args);throw Error('sensitive raw DB details')})
 await expect(link(user)).rejects.toMatchObject({status:503,message:UNKNOWN})
 const audit=await AuditLog.findOne({action:ACTION}).lean()
 expect(audit.phase).toBe('failed');expect(audit.failure).toBe(UNKNOWN)
 await expect(login()).rejects.toMatchObject({status:503})
})
test('account status/version change during login lookup does not issue a token',async()=>{
 const user=await account({authGoogleSubject:'subject'}),original=identity.findLinkedAccount
 jest.spyOn(identity,'findLinkedAccount').mockImplementationOnce(async p=>{const linked=await original(p);await Supplier.updateOne({_id:user._id},{$inc:{tokenVersion:1}});return linked})
 await expect(login()).rejects.toMatchObject({status:401})
})
test('missing identity index refuses new challenge; no auto-migration',async()=>{
 const spec=identity.INDEXES[0];await Supplier.collection.dropIndex(spec.name)
 try{await expect(flow.beginLogin(secret)).rejects.toMatchObject({status:503});expect(await collection.countDocuments()).toBe(0)}
 finally{const {key,...opts}=spec;await Supplier.collection.createIndex(key,opts)}
})
test('unexpected caller fields cannot override session role or inject proof',async()=>{
 const c=await flow.beginLogin(secret)
 await expect(flow.completeLogin({id:c.id,token:sign(c),browserSecret:secret,role:'admin'})).rejects.toMatchObject({status:401})
 await expect(flow.beginLink(secret,{id:'a'.repeat(24),tokenVersion:0,role:'buyer'})).rejects.toMatchObject({status:403})
})

test('invalid or missing input fails with a bounded authentication error',async()=>{
 for(const input of [null,undefined,[],{},'bad']){
   await expect(flow.completeLogin(input)).rejects.toMatchObject({status:401})
   await expect(flow.completeLink(input)).rejects.toMatchObject({status:403})
 }
})
test('audit creation failure prevents binding mutation',async()=>{
 const user=await account(),c=await flow.beginLink(secret,session(user))
 jest.spyOn(AuditLog,'create').mockRejectedValueOnce(Error('synthetic audit write failure'))
 await expect(flow.completeLink({id:c.id,token:sign(c),browserSecret:secret,session:session(user),password})).rejects.toThrow()
 expect((await Supplier.findById(user._id).select('+authGoogleSubject')).authGoogleSubject).toBeUndefined()
 expect(await collection.countDocuments()).toBe(0)
})
test('failed final audit save leaves pending record and blocks external login',async()=>{
 const user=await account(),original=AuditLog.prototype.save
 jest.spyOn(AuditLog.prototype,'save').mockImplementation(function(...args){
   if(this.action===ACTION&&this.phase==='completed')return Promise.reject(Error('synthetic final audit failure'))
   return original.apply(this,args)
 })
 await expect(link(user)).rejects.toThrow()
 jest.restoreAllMocks()
 expect((await AuditLog.findOne({action:ACTION})).phase).toBe('pending')
 expect((await Supplier.findById(user._id).select('+authGoogleSubject')).authGoogleSubject).toBe('subject')
 await expect(login()).rejects.toMatchObject({status:503})
})

const {inspectGoogleLinkRecovery,reconcileGoogleLinkRecovery}=require('../services/googleLinkRecovery')
test('receipt is atomically stored with binding, private and identifies exact audit',async()=>{
 const user=await account()
 await link(user)
 const event=await AuditLog.findOne({action:ACTION}).lean()
 const row=await Supplier.findById(user._id).select('+authGoogleSubject +authGoogleLinkAuditId').lean()
 expect(row.authGoogleLinkAuditId).toBe(String(event._id))
 expect(row.authGoogleSubject).toBe('subject')
 expect(await Supplier.findById(user._id).lean()).not.toHaveProperty('authGoogleLinkAuditId')
 expect(await inspectGoogleLinkRecovery(String(event._id))).toEqual({status:'NOT_UNRESOLVED'})
})
test('lost final audit acknowledgement can be reconciled from exact receipt, without mutating account',async()=>{
 const user=await account(),original=AuditLog.prototype.save
 jest.spyOn(AuditLog.prototype,'save').mockImplementation(function(...args){
   if(this.action===ACTION&&this.phase==='completed')return Promise.reject(Error('synthetic audit write failure'))
   return original.apply(this,args)
 })
 await expect(link(user)).rejects.toThrow()
 jest.restoreAllMocks()
 const event=await AuditLog.findOne({action:ACTION}).lean(),id=String(event._id)
 const before=await Supplier.findById(user._id).select('+authGoogleSubject +authGoogleLinkAuditId +password +tokenVersion').lean()
 expect(await inspectGoogleLinkRecovery(id)).toEqual({status:'RECEIPT_MATCH'})
 expect((await AuditLog.findById(id)).phase).toBe('pending')
 await expect(reconcileGoogleLinkRecovery({auditId:id})).rejects.toMatchObject({status:409})
 await expect(login()).rejects.toMatchObject({status:503})
 expect(await reconcileGoogleLinkRecovery({auditId:id,maintenanceConfirmed:true})).toEqual({status:'RECONCILED'})
 expect(await Supplier.findById(user._id).select('+authGoogleSubject +authGoogleLinkAuditId +password +tokenVersion').lean()).toEqual(before)
 const final=await AuditLog.findById(id).lean()
 expect(final.phase).toBe('completed');expect(final.details.recovery).toBe('receipt-confirmed-v1')
 expect(await reconcileGoogleLinkRecovery({auditId:id,maintenanceConfirmed:true})).toEqual({status:'NOT_UNRESOLVED'})
 expect((await login()).account.id).toBe(String(user._id))
})
test('ambiguous binding response is recoverable only when atomic receipt exists',async()=>{
 const user=await account(),original=identity.bindToExistingAccount
 jest.spyOn(identity,'bindToExistingAccount').mockImplementationOnce(async args=>{await original(args);throw Error('synthetic lost response')})
 await expect(link(user)).rejects.toMatchObject({status:503})
 const event=await AuditLog.findOne({action:ACTION}).lean(),id=String(event._id)
 expect(event.failure).toBe(UNKNOWN)
 expect(await reconcileGoogleLinkRecovery({auditId:id,maintenanceConfirmed:true})).toEqual({status:'RECONCILED'})
 expect((await AuditLog.findById(id).lean())).not.toHaveProperty('failure')
 expect((await login()).account.id).toBe(String(user._id))
})
test('historical or unmatched pending event is never inferred from subject presence',async()=>{
 const user=await account({authGoogleSubject:'subject'})
 const event=await AuditLog.create({action:ACTION,targetType:'Supplier',targetId:user._id,performedBy:{id:user._id,role:'buyer'},details:{provider:'google'},phase:'pending'})
 const id=String(event._id)
 expect(await inspectGoogleLinkRecovery(id)).toEqual({status:'MANUAL_REVIEW'})
 expect(await reconcileGoogleLinkRecovery({auditId:id,maintenanceConfirmed:true})).toEqual({status:'MANUAL_REVIEW'})
 expect((await AuditLog.findById(id)).phase).toBe('pending')
 await expect(login()).rejects.toMatchObject({status:503})
})
test('wrong actor or changed role cannot clear pending audit',async()=>{
 const user=await account()
 await link(user)
 const event=await AuditLog.findOne({action:ACTION}).lean(),id=String(event._id)
 await AuditLog.updateOne({_id:event._id},{$set:{phase:'pending'}})
 await Supplier.updateOne({_id:user._id},{$set:{role:'supplier'}})
 expect(await inspectGoogleLinkRecovery(id)).toEqual({status:'MANUAL_REVIEW'})
 await Supplier.updateOne({_id:user._id},{$set:{role:'buyer'}})
 const other=await account()
 await AuditLog.updateOne({_id:event._id},{$set:{'performedBy.id':other._id}})
 expect(await reconcileGoogleLinkRecovery({auditId:id,maintenanceConfirmed:true})).toEqual({status:'MANUAL_REVIEW'})
})
test('failed reauthentication before binding never fabricates a receipt',async()=>{
 const user=await account()
 await expect(link(user,'subject',{password:'wrong'})).rejects.toMatchObject({status:403})
 const row=await Supplier.findById(user._id).select('+authGoogleLinkAuditId').lean()
 expect(row.authGoogleLinkAuditId).toBeUndefined()
})

test('unknown outcome before binding never permits reconciliation',async()=>{
 const user=await account()
 jest.spyOn(identity,'bindToExistingAccount').mockRejectedValueOnce(Error('synthetic pre-write outage'))
 await expect(link(user)).rejects.toMatchObject({status:503})
 const event=await AuditLog.findOne({action:ACTION}).lean()
 expect(event.failure).toBe(UNKNOWN)
 expect(await reconcileGoogleLinkRecovery({auditId:String(event._id),maintenanceConfirmed:true})).toEqual({status:'MANUAL_REVIEW'})
 expect((await Supplier.findById(user._id).select('+authGoogleSubject +authGoogleLinkAuditId').lean()).authGoogleSubject).toBeUndefined()
})
test('another pending audit cannot borrow a valid receipt',async()=>{
 const user=await account();await link(user)
 const old=await AuditLog.findOne({action:ACTION}).lean()
 const other=await AuditLog.create({action:ACTION,targetType:'Supplier',targetId:user._id,performedBy:{id:user._id,role:'buyer'},details:{provider:'google'},phase:'pending'})
 expect(await inspectGoogleLinkRecovery(String(other._id))).toEqual({status:'MANUAL_REVIEW'})
 expect(await inspectGoogleLinkRecovery(String(old._id))).toEqual({status:'NOT_UNRESOLVED'})
 await expect(login()).rejects.toMatchObject({status:503})
})
