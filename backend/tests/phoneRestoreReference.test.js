require('./helpers/pilotIsolation')
const mongoose=require('mongoose'),{MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes}=require('node:crypto'),{Double}=require('mongodb')
const {captureRestoreReference,inspectRestoredReference,NAMES}=require('../services/phoneRestoreReference')
const {COLLECTION:A}=require('../services/phoneAbuseGuard'),{COLLECTION:B,BUDGET_ID}=require('../services/smsBudget'),{COLLECTION:C}=require('../services/phoneChallenges')
let mongo,source,target,seq=0,options,reference
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{
 const client=mongoose.connection.getClient()
 source=client.db('jomla_reference_source_'+ ++seq);target=client.db('jomla_reference_target_'+seq)
 for(const db of [source,target]){
  for(const n of NAMES)await db.createCollection(n)
  await db.collection('suppliers').insertMany([{_id:'b',role:'buyer',isActive:true,tokenVersion:2,password:'synthetic-hash',email:'synthetic@example.test'},{_id:'a',role:'supplier',isActive:false,tokenVersion:1}])
  await db.collection('organizations').insertOne({_id:'org',ownerSupplierId:'a'})
  await db.collection('memberships').insertOne({_id:'member',permissions:['read'],status:'revoked'})
  await db.collection('auditlogs').insertOne({_id:'audit',phase:'completed'})
  await db.collection(C).insertOne({_id:'proof',state:'consumed'})
  await db.collection(A).insertOne({_id:'quota',version:1,count:4,expiresAt:new Date(1900000000000)})
  await db.collection(B).insertOne({_id:BUDGET_ID,version:1,enabled:false,maxMessages:5,used:3})
 }
 options={key:randomBytes(32),lineage:randomBytes(16).toString('hex'),quiescent:true}
 reference=await captureRestoreReference(source,options)
})
const inspect=extra=>inspectRestoredReference(target,{...options,reference,...extra})
test('same independent reference matches, no raw rows or writes',async()=>{
 const before=await target.collection('suppliers').find().sort({_id:1}).toArray()
 expect(await inspect()).toEqual({status:'REFERENCE_MATCH',blockers:[],changed:[]})
 expect(await target.collection('suppliers').find().sort({_id:1}).toArray()).toEqual(before)
 expect(JSON.stringify(reference)).not.toContain('synthetic')
 expect(Object.values(reference.digests).every(x=>/^[a-f0-9]{64}$/.test(x))).toBe(true)
})
test.each([['suppliers',{isActive:true},'a'],['suppliers',{tokenVersion:1},'b'],['suppliers',{password:'older-hash'},'b'],['suppliers',{role:'admin'},'b'],['suppliers',{authPhoneE164:'+212600000001'},'b'],['organizations',{ownerSupplierId:'b'},'org'],['memberships',{status:'active'},'member'],['auditlogs',{phase:'pending'},'audit'],[C,{state:'ready'},'proof'],[A,{count:1},'quota'],[B,{used:0},BUDGET_ID],[B,{used:new Double(3)},BUDGET_ID]])('rejects rollback or type change in %s',async(name,change,id)=>{
 await target.collection(name).updateOne({_id:id},{$set:change})
 const before=await target.collection(name).find().toArray()
 expect(await inspect()).toEqual({status:'BLOCKED',blockers:['RESTORED_STATE_DIFFERS'],changed:[name]})
 expect(await target.collection(name).find().toArray()).toEqual(before)
})
test('missing or extra account blocks',async()=>{
 await target.collection('suppliers').deleteOne({_id:'a'})
 expect((await inspect()).changed).toEqual(['suppliers'])
 await target.collection('suppliers').insertOne({_id:'extra'})
 expect((await inspect()).changed).toEqual(['suppliers'])
})
test('missing collection and read errors fail closed',async()=>{
 await target.collection(A).drop()
 expect((await inspect()).blockers).toEqual(['INSPECTION_UNAVAILABLE'])
 expect((await inspectRestoredReference({listCollections(){throw Error('private') }},{...options,reference})).blockers).toEqual(['INSPECTION_UNAVAILABLE'])
})
test('untrusted reference, missing quiescence, wrong lineage and wrong key fail closed',async()=>{
 for(const extra of [{reference:null},{reference:{...reference,version:2}},{reference:{...reference,digests:{}}},{quiescent:false},{lineage:randomBytes(16).toString('hex')}])expect((await inspect(extra)).blockers).toEqual(['TRUSTED_REFERENCE_REQUIRED'])
 expect((await inspect({key:randomBytes(32)})).status).toBe('BLOCKED')
})
test('tampered valid-length digest fails closed',async()=>{
 const replacement=reference.digests[B]==='0'.repeat(64)?'1'.repeat(64):'0'.repeat(64)
 expect((await inspect({reference:{...reference,digests:{...reference.digests,[B]:replacement}}})).changed).toEqual([B])
})
test('stable sorted record order, independent capture, and multiple differences',async()=>{
 const rows=await target.collection('suppliers').find().sort({_id:1}).toArray()
 await target.collection('suppliers').deleteMany({})
 await target.collection('suppliers').insertMany(rows)
 expect((await inspect()).status).toBe('REFERENCE_MATCH')
 await target.collection(A).updateOne({_id:'quota'},{$set:{count:1}})
 await target.collection(B).updateOne({_id:BUDGET_ID},{$set:{enabled:true}})
 expect((await inspect()).changed).toEqual([A,B])
})

test('actual archive restores the prior state, not the latest independent reference',async()=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
 const {backupDatabase,restoreDatabase,validateBackup}=require('../services/backup')
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jomla-reference-fixture-'))
 try{
  const archive=path.join(root,'archive'),uri=mongo.getUri(source.databaseName)
  await backupDatabase({uri,output:archive,includeMedia:false})
  await source.collection('suppliers').updateOne({_id:'b'},{$set:{isActive:false}})
  await source.collection(A).updateOne({_id:'quota'},{$inc:{count:1}})
  const latest=await captureRestoreReference(source,options)
  const name='jomla_reference_restored_'+seq
  const restored=await restoreDatabase({uri:mongo.getUri(name),configuredProductionUri:uri,archive,targetDatabase:name,confirmTarget:name})
  expect(restored.outcome.status).toBe('complete')
  const db=mongoose.connection.getClient().db(name)
  expect((await inspectRestoredReference(db,{...options,reference})).status).toBe('REFERENCE_MATCH')
  expect(await inspectRestoredReference(db,{...options,reference:latest})).toEqual({status:'BLOCKED',blockers:['RESTORED_STATE_DIFFERS'],changed:['suppliers',A]})
  await validateBackup(archive)
 }finally{await fs.rm(root,{recursive:true,force:true})}
})
