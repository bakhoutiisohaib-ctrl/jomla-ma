require('./helpers/pilotIsolation')
const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {INDEXES}=require('../services/externalIdentity')
const {COLLECTION,TTL_INDEX}=require('../services/googleChallenges')
const {inspectGoogleReadiness}=require('../services/googleReadiness')
let mongo,db,seq=0
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{
 db=mongoose.connection.getClient().db('jomla_readiness_synthetic_'+ ++seq)
 await db.createCollection('suppliers');await db.createCollection('auditlogs')
})
const check=()=>inspectGoogleReadiness(db)
async function setup(){
 // This write helper is test-only and targets the fresh disposable instance above.
 const before=await check()
 if(before.status==='BLOCKED')throw Error('blocked')
 for(const {key,...opts} of INDEXES)if(before.missing.includes(opts.name))await db.collection('suppliers').createIndex(key,opts)
 if(before.missing.includes(TTL_INDEX))await db.collection(COLLECTION).createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
 return check()
}
test('read-only check reports all missing definitions without creating collection or index',async()=>{
 const before=await db.listCollections().toArray()
 const result=await check()
 expect(result.status).toBe('INDEX_SETUP_REQUIRED');expect(result.missing).toHaveLength(3)
 expect(await db.listCollections().toArray()).toEqual(before)
 expect(await db.collection('suppliers').indexes()).toHaveLength(1)
})
test('isolated migration rehearsal with existing legacy accounts is additive and repeatable',async()=>{
 const c=db.collection('suppliers')
 await c.insertMany([{email:'synthetic-a@example.test',phone:'0612345678'},{email:'synthetic-b@example.test',phone:'0612345678'}])
 const before=await c.find({}).toArray()
 expect((await setup()).status).toBe('DATABASE_CHECK_PASS')
 expect((await setup()).status).toBe('DATABASE_CHECK_PASS')
 expect(await c.find({}).toArray()).toEqual(before)
 expect(await c.indexes()).toHaveLength(3)
 expect(await db.collection(COLLECTION).indexes()).toHaveLength(2)
})
test('duplicate exact identity blocked without revealing value',async()=>{
 const c=db.collection('suppliers')
 await c.insertMany([{authGoogleSubject:'private-test-subject'},{authGoogleSubject:'private-test-subject'}])
 const result=await check()
 expect(result.status).toBe('BLOCKED');expect(result.blockers).toContain('DUPLICATE_IDENTITY')
 expect(JSON.stringify(result)).not.toContain('private-test-subject')
 await expect(setup()).rejects.toThrow('blocked')
})
test.each([{authGoogleSubject:['array']},{authGoogleSubject:null},{authPhoneE164:'0612345678'},{authGoogleLinkAuditId:'bad'}])('malformed stored identity blocked',async row=>{
 await db.collection('suppliers').insertOne(row)
 expect((await check()).blockers).toContain('MALFORMED_IDENTITY')
})
test('orphan receipt blocked',async()=>{
 await db.collection('suppliers').insertOne({authGoogleLinkAuditId:'a'.repeat(24)})
 expect((await check()).blockers).toContain('ORPHAN_RECEIPT')
})
test('case-sensitive distinct Google subjects with matching completed audit receipts pass',async()=>{
 for(const [subject,phone] of [['Case','+212612345678'],['case','+212712345678']]){
   const id=new mongoose.Types.ObjectId(),audit=new mongoose.Types.ObjectId()
   await db.collection('suppliers').insertOne({_id:id,authGoogleSubject:subject,authPhoneE164:phone,authGoogleLinkAuditId:String(audit)})
   await db.collection('auditlogs').insertOne({_id:audit,action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',targetId:id,performedBy:{id},phase:'completed',details:{provider:'google'}})
 }
 expect((await setup()).status).toBe('DATABASE_CHECK_PASS')
})
test('incorrect named index is never overwritten',async()=>{
 const spec=INDEXES[0],c=db.collection('suppliers')
 await c.createIndex(spec.key,{name:spec.name})
 expect((await check()).blockers).toContain('INDEX_DEFINITION_MISMATCH')
 await expect(setup()).rejects.toThrow('blocked')
 expect((await c.indexes()).find(i=>i.name===spec.name).unique).not.toBe(true)
})
test('equivalent key under unexpected name blocked conservatively',async()=>{
 await db.collection('suppliers').createIndex(INDEXES[0].key,{name:'legacy_index'})
 expect((await check()).blockers).toContain('INDEX_KEY_CONFLICT')
})
test('wrong TTL index and nonempty challenges block without repair or deletion',async()=>{
 const c=db.collection(COLLECTION)
 await c.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:3600})
 await c.insertOne({expiresAt:new Date(Date.now()+600000)})
 const result=await check()
 expect(result.blockers).toEqual(expect.arrayContaining(['INDEX_DEFINITION_MISMATCH','CHALLENGE_COLLECTION_NOT_EMPTY']))
 expect(await c.countDocuments()).toBe(1)
})
test.each([{phase:'pending'},{phase:'failed',failure:'GOOGLE_LINK_OUTCOME_UNKNOWN'},{phase:'failed',failure:'OIDC_LINK_OUTCOME_UNKNOWN'}])('unresolved audit blocks setup',async state=>{
 await db.collection('auditlogs').insertOne({action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',...state})
 expect((await check()).blockers).toContain('UNRESOLVED_LINK_AUDIT')
})
test('ordinary failed audit does not block database setup',async()=>{
 await db.collection('auditlogs').insertOne({action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',phase:'failed',failure:'EXTERNAL_REAUTH_REQUIRED'})
 expect((await setup()).status).toBe('DATABASE_CHECK_PASS')
})
test('missing base collection and non-simple collection defaults fail closed',async()=>{
 const other=mongoose.connection.getClient().db('jomla_readiness_synthetic_missing')
 expect((await inspectGoogleReadiness(other)).blockers).toContain('BASE_COLLECTION_MISSING')
 await db.createCollection(COLLECTION,{collation:{locale:'en',strength:2}})
 expect((await check()).blockers).toContain('COLLECTION_OPTIONS_REVIEW')
})
test('database failure returns only sanitized status',async()=>{
 const r=await inspectGoogleReadiness({listCollections(){throw Error('private connection info')}})
 expect(r.status).toBe('BLOCKED');expect(r.blockers).toEqual(['INSPECTION_UNAVAILABLE'])
})

test('historical Google identity without provenance blocks activation',async()=>{
 await db.collection('suppliers').insertOne({authGoogleSubject:'historical'})
 expect((await check()).blockers).toContain('GOOGLE_RECEIPT_REVIEW')
})
test('receipt pointing to another account audit cannot pass',async()=>{
 const id=new mongoose.Types.ObjectId(),audit=new mongoose.Types.ObjectId(),other=new mongoose.Types.ObjectId()
 await db.collection('suppliers').insertOne({_id:id,authGoogleSubject:'fixture',authGoogleLinkAuditId:String(audit)})
 await db.collection('auditlogs').insertOne({_id:audit,action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',targetId:other,performedBy:{id:other},phase:'completed',details:{provider:'google'}})
 expect((await check()).blockers).toContain('GOOGLE_RECEIPT_REVIEW')
})
test('read-only CLI runner requires exact database confirmation',async()=>{
 const {run}=require('../scripts/googleReadiness')
 const uri=mongo.getUri(db.databaseName)
 await expect(run({uri,database:'wrong_database'})).rejects.toThrow('DATABASE_MISMATCH')
 const before=await db.listCollections().toArray()
 expect((await run({uri,database:db.databaseName})).status).toBe('INDEX_SETUP_REQUIRED')
 expect(await db.listCollections().toArray()).toEqual(before)
})
