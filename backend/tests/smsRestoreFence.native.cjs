'use strict'
// Disposable Linux rehearsal only. The launcher owns the root-provisioned cap
// and ledger; no provider, original DB, or production configuration is loaded.
const assert=require('node:assert/strict'),fs=require('node:fs/promises')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {MongoClient}=require('mongoose').mongo
const {COLLECTION,BUDGET_ID,createBudgetedSmsDelivery}=require('../services/smsBudget')
const {createSmsBrokerBudget}=require('../services/smsBrokerBudget')
async function main(){
 const directory=process.argv[2]
 assert.equal(process.platform,'linux')
 assert.ok(process.getuid()>0)
 assert.match(directory||'',/^\/opt\/jomla-e4c-restore-[A-Za-z0-9]+\/ledger$/)
 assert.equal(process.argv.length,3)
 assert.equal(await fs.realpath(directory),directory)
 assert.deepEqual(await fs.readdir(directory),[])
 assert.equal(await fs.readFile(directory+'/../cap','utf8'),'5\n')
 assert.equal(process.env.MONGOMS_RUNTIME_DOWNLOAD,'false')
 assert.ok(process.env.MONGOMS_SYSTEM_BINARY)
 let mongo,client
 try{
  mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_restore_fence_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
  const uri=mongo.getUri()
  assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:[0-9]+\//)
  client=await MongoClient.connect(uri)
  const db=client.db('jomla_restore_fence_isolated')
  const collection=await db.createCollection(COLLECTION)
  const snapshot={_id:BUDGET_ID,version:1,enabled:true,maxMessages:5,used:0}
  await collection.insertOne(snapshot)
  let calls=0
  const deliver=async()=>{calls++;return {accepted:true}}
  const make=()=>createBudgetedSmsDelivery({collection,maxMessages:5,deliver:createSmsBrokerBudget({directory,deliver})})
  const payload=()=>({phone:'+212600000001',code:'012345',signal:new AbortController().signal})
  for(let i=0;i<5;i++)assert.deepEqual(await make()(payload()),{accepted:true})
  assert.equal(calls,5)
  assert.equal((await collection.findOne({_id:BUDGET_ID})).used,5)
  assert.equal((await fs.readdir(directory)).length,5)
  await assert.rejects(make()(payload()),/SMS_DELIVERY_UNAVAILABLE/)
  assert.equal(calls,5)
  await collection.replaceOne({_id:BUDGET_ID},snapshot)
  assert.equal((await collection.findOne({_id:BUDGET_ID})).used,0)
  for(let i=0;i<5;i++)await assert.rejects(make()(payload()),/SMS_DELIVERY_UNAVAILABLE/)
  assert.equal((await collection.findOne({_id:BUDGET_ID})).used,5)
  assert.equal(calls,5)
  assert.deepEqual((await fs.readdir(directory)).sort(),Array.from({length:5},(_,i)=>'slot-'+String(i+1).padStart(4,'0')))
  console.log(JSON.stringify({status:'PASS',originalDeliveries:5,rewoundAttempts:5,deliveriesAfterRewind:0,persistentSlots:5}))
 }finally{
  try{if(client)await client.close()}finally{if(mongo)await mongo.stop()}
 }
}
main().catch(()=>{console.error('RESTORE_FENCE_REHEARSAL_FAILED');process.exitCode=1})
