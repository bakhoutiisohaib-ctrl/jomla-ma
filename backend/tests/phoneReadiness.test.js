require('./helpers/pilotIsolation')
const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {ObjectId,Double}=require('mongodb')
const {INDEXES}=require('../services/externalIdentity')
const {COLLECTION:C,TTL_INDEX:CT}=require('../services/phoneChallenges')
const {COLLECTION:A,TTL_INDEX:AT}=require('../services/phoneAbuseGuard')
const {COLLECTION:B,BUDGET_ID}=require('../services/smsBudget')
const {inspectPhoneReadiness}=require('../services/phoneReadiness')
let mongo,db,seq=0
const check=()=>inspectPhoneReadiness(db,{maxMessages:5})
const record=extra=>({_id:BUDGET_ID,version:1,enabled:false,maxMessages:5,used:0,...extra})
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{
 db=mongoose.connection.getClient().db('jomla_phone_readiness_synthetic_'+ ++seq)
 await db.createCollection('suppliers');await db.createCollection('auditlogs')
})
async function setup(){
 // Only disposable MongoMemoryServer created above; no production writer.
 const r=await check();if(r.status==='BLOCKED')throw Error('blocked')
 for(const {key,...opts} of INDEXES)if(r.missing.includes(opts.name))await db.collection('suppliers').createIndex(key,opts)
 if(r.missing.includes(CT))await db.collection(C).createIndex({retentionUntil:1},{name:CT,expireAfterSeconds:0})
 if(r.missing.includes(AT))await db.collection(A).createIndex({expiresAt:1},{name:AT,expireAfterSeconds:0})
 if(r.missing.includes('DISABLED_BUDGET_RECORD'))await db.collection(B).insertOne(record())
 return check()
}
test('read-only check reports missing definitions; no creation',async()=>{
 const before=await db.listCollections().toArray()
 const r=await check();expect(r.status).toBe('SETUP_REQUIRED')
 expect(r.missing).toEqual(expect.arrayContaining([C,A,B,CT,AT,'DISABLED_BUDGET_RECORD',...INDEXES.map(i=>i.name)]))
 expect(await db.listCollections().toArray()).toEqual(before)
 expect(await db.collection('suppliers').indexes()).toHaveLength(1)
})
test('additive rehearsal twice preserves legacy rows, duplicate public contacts and disabled budget',async()=>{
 const c=db.collection('suppliers')
 await c.insertMany([{email:'a@example.test',phone:'0612345678'},{email:'b@example.test',phone:'0612345678'}])
 const rows=await c.find({}).toArray()
 expect((await setup()).status).toBe('DATABASE_CHECK_PASS')
 await db.collection(B).updateOne({_id:BUDGET_ID},{$set:{used:2}})
 const snapshot=await db.collection(B).findOne({})
 expect((await setup()).status).toBe('DATABASE_CHECK_PASS')
 expect(await db.collection(B).findOne({})).toEqual(snapshot)
 expect(await c.find({}).toArray()).toEqual(rows)
 expect(await db.collection(B).indexes()).toHaveLength(1)
 expect(await db.collection(C).indexes()).toHaveLength(2)
 expect(await db.collection(A).indexes()).toHaveLength(2)
})
async function linked(extra={},auditExtra={}){
 const id=new ObjectId(),r=new ObjectId()
 await db.collection('suppliers').insertOne({_id:id,authPhoneE164:'+212612345678',authPhoneLinkAuditId:String(r),...extra})
 await db.collection('auditlogs').insertOne({_id:r,action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',targetId:id,performedBy:{id},phase:'completed',details:{provider:'phone'},...auditExtra})
}
test('completed exact phone receipt passes',async()=>{await linked();expect((await setup()).status).toBe('DATABASE_CHECK_PASS')})
test.each([{details:{provider:'google'}},{targetId:new ObjectId()},{performedBy:{id:new ObjectId()}},{phase:'failed'}])('wrong receipt provenance blocks %p',async extra=>{
 await linked({},extra);expect((await check()).blockers).toContain('PHONE_RECEIPT_REVIEW');await expect(setup()).rejects.toThrow('blocked')
})
test.each([{authPhoneE164:['+212612345678']},{authPhoneE164:'0612345678'},{authPhoneE164:null}])('malformed identity blocks %p',async row=>{
 await db.collection('suppliers').insertOne(row);expect((await check()).blockers).toContain('MALFORMED_IDENTITY')
})
test('duplicate auth phone blocks and output is redacted',async()=>{
 await linked();await db.collection('suppliers').insertOne({authPhoneE164:'+212612345678'})
 const r=await check();expect(r.blockers).toContain('DUPLICATE_IDENTITY');expect(JSON.stringify(r)).not.toContain('+212612345678')
})
test('orphan receipt blocks',async()=>{await db.collection('suppliers').insertOne({authPhoneLinkAuditId:'a'.repeat(24)});expect((await check()).blockers).toContain('ORPHAN_RECEIPT')})
test.each(['PHONE_LINK_OUTCOME_UNKNOWN','GOOGLE_LINK_OUTCOME_UNKNOWN'])('unresolved cross-provider audit blocks',async failure=>{
 await db.collection('auditlogs').insertOne({action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',phase:'failed',failure})
 expect((await check()).blockers).toContain('UNRESOLVED_LINK_AUDIT')
})
test('wrong TTL and existing challenge/counter rows block without deletion',async()=>{
 await db.collection(C).createIndex({retentionUntil:1},{name:CT,expireAfterSeconds:3600})
 await db.collection(C).insertOne({retentionUntil:new Date(Date.now()+600000)})
 await db.collection(A).insertOne({expiresAt:new Date(Date.now()+600000)})
 const r=await check();expect(r.blockers).toEqual(expect.arrayContaining(['INDEX_DEFINITION_MISMATCH','CHALLENGE_COLLECTION_NOT_EMPTY','ABUSE_COLLECTION_NOT_EMPTY']))
 expect(await db.collection(C).countDocuments()).toBe(1);expect(await db.collection(A).countDocuments()).toBe(1)
})
test('wrong name for matching index key blocks',async()=>{
 await db.collection(A).createIndex({expiresAt:1},{name:'legacy'})
 expect((await check()).blockers).toContain('INDEX_KEY_CONFLICT')
})
test('unexpected budget TTL blocks',async()=>{
 await db.collection(B).createIndex({expiresAt:1},{expireAfterSeconds:0})
 expect((await check()).blockers).toContain('UNEXPECTED_TTL_INDEX')
})
test.each([{enabled:true},{maxMessages:6},{used:-1},{used:[0]},{used:new Double(0)},{extra:true}])('malformed or active budget blocks %p',async extra=>{
 await db.collection(B).insertOne(record(extra));expect((await check()).blockers).toContain('BUDGET_RECORD_REVIEW')
})
test('exhausted budget never reset',async()=>{
 await db.collection(B).insertOne(record({used:5}));expect((await check()).blockers).toContain('BUDGET_EXHAUSTED')
 await expect(setup()).rejects.toThrow('blocked');expect((await db.collection(B).findOne({})).used).toBe(5)
})
test('unexpected extra record blocks',async()=>{
 await db.collection(B).insertMany([record(),{_id:'unexpected'}]);expect((await check()).blockers).toContain('BUDGET_RECORD_REVIEW')
})
test('invalid configured cap and database failure are sanitized',async()=>{
 expect((await inspectPhoneReadiness(db,{maxMessages:0})).blockers).toEqual(['CAP_CONFIG_INVALID'])
 expect((await inspectPhoneReadiness({listCollections(){throw Error('private-data')}},{maxMessages:5})).blockers).toEqual(['INSPECTION_UNAVAILABLE'])
})

test('shared Google duplicate identity blocks phone setup without writes',async()=>{
 await db.collection('suppliers').insertMany([{authGoogleSubject:'synthetic-subject'},{authGoogleSubject:'synthetic-subject'}])
 const r=await check();expect(r.blockers).toContain('DUPLICATE_IDENTITY')
 await expect(setup()).rejects.toThrow('blocked')
 expect(await db.collection('suppliers').indexes()).toHaveLength(1)
})
test('missing base collection does not get created',async()=>{
 await db.collection('auditlogs').drop()
 expect((await check()).blockers).toContain('BASE_COLLECTION_MISSING')
 expect(await db.listCollections({name:'auditlogs'}).toArray()).toHaveLength(0)
})
test('view in place of abuse collection blocks without conversion',async()=>{
 await db.createCollection(A,{viewOn:'suppliers',pipeline:[]})
 expect((await check()).blockers).toContain('COLLECTION_OPTIONS_REVIEW')
 expect((await db.listCollections({name:A}).toArray())[0].type).toBe('view')
})
test('operator runner reads explicit matching disposable target and refuses mismatch',async()=>{
 const {run}=require('../scripts/phoneReadiness')
 const uri=mongo.getUri(db.databaseName)
 expect((await run({uri,database:db.databaseName,maxMessages:5})).status).toBe('SETUP_REQUIRED')
 await expect(run({uri,database:'wrong_database',maxMessages:5})).rejects.toThrow('DATABASE_MISMATCH')
 await expect(run({uri,database:db.databaseName,maxMessages:0})).rejects.toThrow('EXPLICIT_TARGET_REQUIRED')
 await setup()
 expect((await run({uri,database:db.databaseName,maxMessages:5})).status).toBe('DATABASE_CHECK_PASS')
})
