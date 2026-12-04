'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const {MongoClient}=require('mongodb')
const {createBudgetedSmsDelivery,COLLECTION,BUDGET_ID}=require('./smsBudget')
const {createSmsIpcDelivery}=require('./smsIpc')
async function main(){
 const root=__dirname,[socketPath,uri,countRaw]=process.argv.slice(2)
 assert.equal(process.getuid(),61172)
 assert.match(root,/^\/opt\/jomla-restore-lab-[A-Za-z0-9]+$/)
 assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:[0-9]+\/jomla_restore_(source|target)$/)
 const count=Number(countRaw);assert.ok(Number.isInteger(count)&&count>=1&&count<=5)
 for(const f of ['ledger','startup/used']){
  assert.throws(()=>fs.readdirSync(root+'/'+f),e=>e.code==='EACCES'||e.code==='EPERM')
 }
 const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000})
 try{
  await client.connect()
  const collection=client.db().collection(COLLECTION)
  const send=createBudgetedSmsDelivery({collection,maxMessages:5,deliver:createSmsIpcDelivery({socketPath,key:fs.readFileSync(root+'/ipc.key')})})
  const results=[]
  for(let i=0;i<count;i++){
   try{await send({phone:'+212600000001',code:'012345',signal:AbortSignal.timeout(4500)});results.push(true)}
   catch(e){assert.equal(e.message,'SMS_DELIVERY_UNAVAILABLE');results.push(false)}
  }
  const status=Object.fromEntries(fs.readFileSync('/proc/self/status','utf8').split('\n').filter(x=>/^(CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(s=>s.trim())))
  console.log(JSON.stringify({results,used:(await collection.findOne({_id:BUDGET_ID})).used,status}))
 }finally{await client.close()}
}
main().catch(()=>{console.error('API_PROBE_FAILED');process.exitCode=1})
