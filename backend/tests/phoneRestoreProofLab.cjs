'use strict'
// Disposable logical archive and credential-rotation rehearsal, not production provisioning.
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto'),{fork}=require('node:child_process')
const {MongoMemoryServer}=require('mongodb-memory-server'),mongoose=require('mongoose'),express=require('express'),request=require('supertest'),jwt=require('jsonwebtoken')
const {backupDatabase,restoreDatabase,validateBackup}=require('../services/backup')
const {COLLECTION:C,TTL_INDEX:CT,createPhoneChallenges}=require('../services/phoneChallenges')
const {COLLECTION:A,TTL_INDEX:AT}=require('../services/phoneAbuseGuard')
const {COLLECTION:B,BUDGET_ID}=require('../services/smsBudget')
const {INDEXES}=require('../services/externalIdentity')
const {createPhonePilotRouter}=require('../services/phonePilotAuth')
const {HEADER,headerValue}=require('../routes/phoneAuth')
const Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
assert.equal(process.argv[2],'--disposable-lab');assert.equal(process.argv.length,3)
assert.equal(process.env.MONGOMS_RUNTIME_DOWNLOAD,'false')
const source='jomla_otp_restore_source',unsafe='jomla_otp_restore_unsafe',safe='jomla_otp_restore_safe',origin='https://synthetic.example.test'
const old={otpKey:randomBytes(32),cookieKey:randomBytes(32),jwt:randomBytes(48).toString('hex')},fresh={otpKey:randomBytes(32),cookieKey:randomBytes(32),jwt:randomBytes(48).toString('hex')},abuseKey=randomBytes(32)
const checks=[],pass=name=>{checks.push(name);console.log('PASS '+name)}
const auth=(uri,secret,token,issue)=>new Promise((resolve,reject)=>{
 const child=fork(path.join(__dirname,'phoneRestoreSessionProbe.cjs'),[],{stdio:['ignore','ignore','ignore','ipc'],env:{...process.env,NODE_ENV:'test',JWT_SECRET:''}})
 let result
 const timer=setTimeout(()=>{child.kill();reject(Error('AUTH_PROBE_TIMEOUT'))},15000)
 child.once('message',r=>{result=r})
 child.once('error',e=>{clearTimeout(timer);reject(e)})
 child.once('exit',c=>{clearTimeout(timer);if(c===0&&result)resolve(result);else reject(Error('AUTH_PROBE_FAILED'))})
 child.send({uri,secret,token,issue})
})
let mongo,root,deliveries=0,latestCode
const phone='+212600000001',otherPhone='+212600000002'
const send=async({code})=>{deliveries++;latestCode=code;return {accepted:true}}
const appFor=(db,keys)=>{const a=express();a.set('trust proxy','loopback');a.use('/api/auth/phone',createPhonePilotRouter({collection:db.collection(C),abuseCollection:db.collection(A),budgetCollection:db.collection(B),maxMessages:5,deliver:send,otpKey:keys.otpKey,cookieKey:keys.cookieKey,abuseKey,origin}));return a}
const post=(a,route,body,cookie)=>{let r=request(a).post('/api/auth/phone'+route).set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).send(body);if(cookie)r=r.set('Cookie',cookie);return r}
const ck=r=>r.headers['set-cookie'][0].split(';')[0]
const connect=async name=>{if(mongoose.connection.readyState!==0)await mongoose.disconnect();await mongoose.connect(mongo.getUri(name),{autoIndex:false,autoCreate:false});return mongoose.connection.db}
async function main(){
 root=await fs.mkdtemp(path.join(os.tmpdir(),'jomla-otp-restore-proof-'))
 mongo=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 const db=await connect(source),uri=mongo.getUri(source)
 assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:[0-9]+\/jomla_otp_restore_source$/)
 const accounts=await db.createCollection('suppliers'),audit=await db.createCollection('auditlogs'),challenges=await db.createCollection(C),abuse=await db.createCollection(A),budget=await db.createCollection(B)
 for(const {key,...opts} of INDEXES)await accounts.createIndex(key,opts)
 await accounts.createIndex({email:1},{unique:true});await challenges.createIndex({retentionUntil:1},{name:CT,expireAfterSeconds:0});await abuse.createIndex({expiresAt:1},{name:AT,expireAfterSeconds:0})
 await budget.insertOne({_id:BUDGET_ID,version:1,enabled:true,maxMessages:5,used:0})
 const ids=[]
 for(const [i,p] of [phone,otherPhone].entries()){
  const id=new mongoose.Types.ObjectId(),receipt=new mongoose.Types.ObjectId();ids.push(String(id))
  await accounts.insertOne({_id:id,name:'Synthetic',email:'fixture-'+i+'@example.test',password:'synthetic-not-a-login-password',role:'buyer',isActive:true,tokenVersion:0,authPhoneE164:p,authPhoneLinkAuditId:String(receipt)})
  await audit.insertOne({_id:receipt,action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',targetId:id,phase:'completed',details:{provider:'phone'},performedBy:{id,role:'buyer'}})
 }
 const sourceApp=appFor(db,old),r=await post(sourceApp,'/login/challenge',{phone})
 assert.equal(r.status,200);const cookie=ck(r),body={phone,id:r.body.id,code:latestCode}
 const oldToken=jwt.sign({id:ids[0],tokenVersion:0},old.jwt,{algorithm:'HS256',expiresIn:'1h'})
 assert.deepEqual(await auth(uri,old.jwt,oldToken),{status:200,id:ids[0]})
 const archive=path.join(root,'archive')
 const backup=await backupDatabase({uri,output:archive,includeMedia:false});assert.ok([C,A,B,'suppliers','auditlogs'].every(n=>backup.manifest.collections.some(x=>x.name===n)))
 await validateBackup(archive);pass('complete synthetic archive contains a valid unconsumed proof and session version')
 const done=await post(sourceApp,'/login/complete',body,cookie);assert.equal(done.status,200)
 assert.equal((await post(sourceApp,'/login/complete',body,cookie)).status,401)
 await Supplier.updateOne({_id:ids[0]},{$inc:{tokenVersion:1}})
 assert.equal((await auth(uri,old.jwt,oldToken)).status,401);pass('source proof consumed and old session revoked')
 async function restore(name){
  const result=await restoreDatabase({uri:mongo.getUri(name),configuredProductionUri:uri,archive,targetDatabase:name,confirmTarget:name})
  assert.equal(result.outcome.status,'complete')
  return connect(name)
 }
 const unsafeDb=await restore(unsafe),unsafeUri=mongo.getUri(unsafe)
 assert.equal((await unsafeDb.collection('suppliers').findOne({_id:new mongoose.Types.ObjectId(ids[0])})).tokenVersion,0)
 assert.deepEqual(await auth(unsafeUri,old.jwt,oldToken),{status:200,id:ids[0]})
 assert.equal((await post(appFor(unsafeDb,old),'/login/complete',body,cookie)).status,200)
 pass('diagnostic: old keys really revive revoked JWT and consumed proof after restore')
 const safeDb=await restore(safe),safeUri=mongo.getUri(safe),freshApp=appFor(safeDb,fresh)
 assert.equal((await auth(safeUri,fresh.jwt,oldToken)).status,401)
 const rotatedToken=jwt.sign({id:ids[0],tokenVersion:0},fresh.jwt,{algorithm:'HS256',expiresIn:'1h'})
 assert.deepEqual(await auth(safeUri,fresh.jwt,rotatedToken),{status:200,id:ids[0]})
 pass('fresh JWT key rejects old session in actual separate authentication process')
 const before=await safeDb.collection(C).find({}).toArray(),beforeBudget=await safeDb.collection(B).findOne({_id:BUDGET_ID})
 assert.equal((await post(freshApp,'/login/complete',body,cookie)).status,403)
 const secret=cookie.split('=')[1].split('.')[0]
 await assert.rejects(createPhoneChallenges({collection:safeDb.collection(C),key:fresh.otpKey,deliver:send}).consume({...body,context:{intent:'login',browserSecret:secret}}),{code:'PHONE_PROOF_INVALID'})
 assert.deepEqual(await safeDb.collection(C).find({}).toArray(),before)
 assert.deepEqual(await safeDb.collection(B).findOne({_id:BUDGET_ID}),beforeBudget)
 assert.equal(deliveries,1);pass('rotated browser and OTP keys independently reject old proof without delivery or budget use')
 const newLogin=await auth(safeUri,fresh.jwt,null,{phone:otherPhone,otpKey:fresh.otpKey.toString('hex'),cookieKey:fresh.cookieKey.toString('hex'),abuseKey:abuseKey.toString('hex')})
 assert.deepEqual(newLogin,{status:200,id:ids[1],deliveries:1})
 assert.equal(deliveries,1);assert.equal((await safeDb.collection(B).findOne({_id:BUDGET_ID})).used,2)
 assert.equal(await safeDb.collection('suppliers').countDocuments(),2)
 assert.equal(await safeDb.collection('auditlogs').countDocuments(),2)
 await validateBackup(archive);pass('fresh OTP on distinct account works and restored identities/archive preserved')
}
(async()=>{try{await main()}finally{await mongoose.disconnect();if(mongo)await mongo.stop();if(root&&path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('jomla-otp-restore-proof-'))await fs.rm(root,{recursive:true,force:true})}pass('owned synthetic DB and archive cleaned');console.log(JSON.stringify({status:'PASS',checks:checks.length,realSms:0}))})().catch(e=>{console.error('RESTORE_PROOF_FAILED:'+String(e.message).split('\n')[0].slice(0,180));console.error(String(e.stack).split('\n').filter(x=>x.includes('at main')||x.includes('at restore')).join('\n'));if(typeof e.actual==='number'&&typeof e.expected==='number')console.error('actual='+e.actual+' expected='+e.expected);process.exitCode=1})
