'use strict'
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const {spawn,fork}=require('node:child_process'),{createRequire}=require('node:module')
const root=__dirname,backend=path.resolve(root,'../backend'),req=createRequire(path.join(backend,'package.json'))
const binary=process.argv[2],dbName='jomla_e3d_isolated',sleep=ms=>new Promise(r=>setTimeout(r,ms))
assert.equal(process.platform,'linux');assert(binary&&path.isAbsolute(binary));assert(!fs.existsSync(path.join(backend,'.env')))
for(const d of ['db','uploads','logs','mail'])fs.mkdirSync(path.join(root,d),{mode:0o700})
Object.assign(process.env,{NODE_ENV:'test',MONGODB_URI:'mongodb://127.0.0.1:1/disabled_original',JWT_SECRET:crypto.randomBytes(48).toString('hex'),UPLOADS_DIR:path.join(root,'uploads'),LOG_DIR:path.join(root,'logs'),RECOVERY_MAIL_DIR:path.join(root,'mail'),DISABLE_REDIS:'1',EXTERNAL_DISCOVERY_ENABLED:'false',CLAUDE_API_KEY:'',GOOGLE_VISION_KEY:'',GOOGLE_APPLICATION_CREDENTIALS:'',BRAVE_SEARCH_API_KEY:''})
req('dotenv').config=()=>({parsed:{}})
const mongoose=req('mongoose'),fixture=req('./tests/helpers/tradeFixtures'),R=req('./models/QuoteRequest'),T=req('./models/MessageThread'),N=req('./models/Notification'),J=req('./models/BackgroundJob'),Q=req('./services/jobQueue')
const ev={status:'FAIL',source:'e2b28d85fbda299e6d20667a4038803df44bc0cb',checks:[],originalDatabaseUsed:false,ownerPreviewTouched:false}
let mongo,api,worker,uri,base,env,serial=0
const all=[]
function pass(name,detail={}){ev.checks.push({name,...detail});console.log('PASS '+name+' '+JSON.stringify(detail))}
async function until(fn,label,ms=30000){const end=Date.now()+ms;while(Date.now()<end){const x=await fn();if(x)return x;await sleep(100)}throw Error('TIMEOUT '+label)}
async function freePort(){const s=net.createServer();await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r)});const port=s.address().port;await new Promise(r=>s.close(r));return port}
function track(p,label){const o={p,label,exit:null};o.done=new Promise(r=>p.once('exit',(code,signal)=>{o.exit={code,signal};r(o.exit)}));all.push(o);return o}
async function stop(o,signal='SIGTERM'){if(!o||o.exit)return o?.exit;o.p.kill(signal);let timer;const x=await Promise.race([o.done,new Promise(r=>timer=setTimeout(()=>r(null),25000))]);clearTimeout(timer);if(!x){o.p.kill('SIGKILL');await o.done;throw Error('STOP_TIMEOUT '+o.label)}return x}
function appChild(file,label,extra={}){const p=fork(file,[],{cwd:backend,env:{...env,...extra},stdio:['ignore','pipe','pipe','ipc'],execArgv:[]});p.stdout.pipe(fs.createWriteStream(path.join(root,label+'.stdout.log')));p.stderr.pipe(fs.createWriteStream(path.join(root,label+'.stderr.log')));return track(p,label)}
async function startMongo(port){mongo=track(spawn(binary,['--bind_ip','127.0.0.1','--port',String(port),'--dbpath',path.join(root,'db'),'--storageEngine','wiredTiger','--wiredTigerCacheSizeGB','0.25','--logpath',path.join(root,'mongo-'+(++serial)+'.log')],{stdio:'ignore'}),'mongo-'+serial);await until(async()=>{if(mongo.exit)throw Error('MONGO_EARLY_EXIT');const c=new mongoose.mongo.MongoClient(uri,{serverSelectionTimeoutMS:500,connectTimeoutMS:500});try{await c.connect();await c.db(dbName).command({ping:1});return true}catch{return false}finally{await c.close()}},'mongo readiness')}
async function ready(status,ms=30000){return until(async()=>{if(api.exit)throw Error('API_EARLY_EXIT');try{const r=await fetch(base+'/health/ready',{signal:AbortSignal.timeout(2500)});return r.status===status}catch{return false}},'API readiness '+status,ms)}
async function http(method,url,token,body,key,timeout=25000){const headers={Authorization:'Bearer '+token};if(body)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;const r=await fetch(base+url,{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout)});return {status:r.status,body:await r.json()}}
async function job(id){return J.collection.findOne({_id:id})}
async function main(){
 const dbPort=await freePort(),apiPort=await freePort();uri='mongodb://127.0.0.1:'+dbPort+'/'+dbName;base='http://127.0.0.1:'+apiPort
 await startMongo(dbPort);await mongoose.connect(uri,{serverSelectionTimeoutMS:3000});await Promise.all(Object.values(mongoose.models).map(x=>x.init()))
 const f=await fixture()
 env={...process.env,MONGODB_URI:uri,PORT:String(apiPort),PILOT_PROCESS_ROLE:'api',PILOT_RELEASE_SPEC:'synthetic-e3d',JOB_WORKER_MODE:'external',TRUST_PROXY:'0',JOB_LEASE_MS:'5000',JOB_CONCURRENCY:'1',JOB_POLL_MS:'100'}
 const apiFile=path.join(backend,'start.js')
 api=appChild(apiFile,'api');await ready(200);const apiPid=api.p.pid
 const payload={productId:String(f.product._id),quantity:20,buyerPhone:'+212600000001',notes:'Synthetic crash acceptance'}
 const k1='e3d-rfq-before-0001',k2='e3d-rfq-outage-0002'
 const first=await http('POST','/api/rfq',f.tokens.buyer,payload,k1);assert.equal(first.status,201);const id=first.body.rfq._id
 const snapshot=await R.findById(id).select('+creation').lean();assert.equal(snapshot.creation.phase,'completed')
 // Crash only the process spawned by this harness; preserve the dedicated data directory.
 const crashed=await stop(mongo,'SIGKILL');assert.equal(crashed.signal,'SIGKILL')
 await ready(503);assert.equal((await fetch(base+'/health/live',{signal:AbortSignal.timeout(3000)})).status,200)
 assert(!api.exit&&api.p.pid===apiPid)
 pass('real Mongo SIGKILL, API alive and readiness fails',{signal:crashed.signal,live:200,ready:503})
 let failedStatus
 try{const failed=await http('POST','/api/rfq',f.tokens.otherBuyer,payload,k2,45000);failedStatus=failed.status;assert(failedStatus>=400&&failedStatus<=599)}catch(e){if(e.name==='AssertionError')throw e;failedStatus='transport-interrupted'}
 assert(!api.exit&&api.p.pid===apiPid)
 pass('commercial write during outage not reported successful',{status:failedStatus})
 await startMongo(dbPort);await ready(200,45000);assert(!api.exit&&api.p.pid===apiPid)
 await until(async()=>{try{return !!await R.findById(id)}catch{return false}},'parent reconnect',30000)
 assert.deepEqual(await R.findById(id).select('+creation').lean(),snapshot)
 const replay=await http('POST','/api/rfq',f.tokens.buyer,payload,k1);assert.equal(replay.status,201);assert.equal(replay.body.rfq._id,id)
 assert.equal(await T.countDocuments({rfqId:id}),1);assert.equal(await N.countDocuments({resourceId:id,type:'rfq_created'}),1)
 pass('WiredTiger recovers after process crash, same API PID and immutable previous RFQ')
 const next=await http('POST','/api/rfq',f.tokens.otherBuyer,payload,k2);assert.equal(next.status,201);const id2=next.body.rfq._id;assert.notEqual(id2,id)
 const nextReplay=await http('POST','/api/rfq',f.tokens.otherBuyer,payload,k2);assert.equal(nextReplay.status,201);assert.equal(nextReplay.body.rfq._id,id2)
 assert.equal(await R.countDocuments(),2);assert.equal(await T.countDocuments({rfqId:id2}),1);assert.equal(await N.countDocuments({resourceId:id2,type:'rfq_created'}),1)
 assert.equal((await http('GET','/api/rfq/'+id,f.tokens.otherBuyer)).status,403)
 pass('outage request retried safely; new transaction unique, privacy preserved',{rfqs:2})
 const wrapper=path.join(root,'worker-cut.cjs')
 fs.writeFileSync(wrapper,"const {createRequire}=require('node:module');const req=createRequire(process.env.LAB_BACKEND_PACKAGE);const h=req('./services/jobHandlers');const original=h.visual_index_product;h.visual_index_product=async (...args)=>{const result=await original(...args);process.send({boundary:'handler-returned',reason:result.reason});await new Promise(()=>{});return result};req('./workers/worker').main().catch(()=>{process.exitCode=1});")
 const workerFile=path.join(backend,'workers/worker.js')
 async function killAttempt(maxAttempts,n){
  const payload={productId:new mongoose.Types.ObjectId().toHexString()}
  const opts={type:'visual_index_product',ownerId:String(f.supplier._id),idempotencyKey:'e3d-worker-'+n,payload,maxAttempts,timeoutMs:30000,backoffMs:0}
  const enq=await Q.enqueueJob(opts);assert(enq.created);const jid=enq.job._id
  const dupe=await Q.enqueueJob(opts);assert(!dupe.created);assert.equal(String(dupe.job._id),String(jid))
  worker=appChild(wrapper,'worker-cut-'+n,{LAB_BACKEND_PACKAGE:path.join(backend,'package.json')})
  const mark=await new Promise((r,j)=>{const t=setTimeout(()=>j(Error('WORKER_BOUNDARY_TIMEOUT')),15000);worker.p.once('message',m=>{clearTimeout(t);r(m)});worker.p.once('exit',()=>{clearTimeout(t);j(Error('WORKER_EARLY_EXIT'))})})
  assert.deepEqual(mark,{boundary:'handler-returned',reason:'product_removed'})
  const before=await job(jid);assert.equal(before.status,'running');assert.equal(before.attempts,1);assert(before.leaseToken);assert(!before.finishedAt)
  assert.equal((await stop(worker,'SIGKILL')).signal,'SIGKILL')
  const cut=await job(jid);assert.equal(cut.status,'running');assert.equal(cut.leaseToken,before.leaseToken)
  pass('worker hard-killed after real handler return, before completion '+n,{attempts:cut.attempts,maxAttempts})
  worker=appChild(workerFile,'worker-recovery-'+n)
  const expected=maxAttempts===1?'failed':'succeeded'
  const result=await until(async()=>{const x=await job(jid);if(x.status===expected)return x;if(['succeeded','failed'].includes(x.status))throw Error('UNEXPECTED_TERMINAL_'+x.status);return null},'worker lease recovery '+n,20000)
  assert.equal(result.attempts,maxAttempts===1?1:2);assert(!result.leaseToken&&!result.workerId&&!result.leaseExpiresAt)
  if(maxAttempts===1)assert.equal(result.error.code,'WORKER_LEASE_EXPIRED');else assert.equal(result.result.reason,'product_removed')
  assert.equal(await Q.completeJob(before,{stale:true}),false);assert.deepEqual(await job(jid),result)
  assert.equal((await stop(worker)).code,0)
  pass('expired lease recovered and stale completion rejected '+n,{status:expected,attempts:result.attempts})
 }
 await killAttempt(2,1);await killAttempt(1,2)
 assert.equal(await J.countDocuments(),2)
 assert.equal((await stop(api)).code,0);await mongoose.disconnect();assert.equal((await stop(mongo)).code,0)
 pass('all owned API worker and Mongo processes exited',{processes:all.length})
 ev.status='PASS_NATIVE_CRASH_RECOVERY'
}
main().catch(e=>{console.error('E3D_FAIL',e.name,e.code||'',String(e.message).replace(/mongodb:\/\/[^\s]+/g,'[redacted]'));process.exitCode=1}).finally(async()=>{for(const o of all.slice().reverse())if(!o.exit)try{await stop(o)}catch{process.exitCode=1}if(mongoose.connection.readyState!==0)await mongoose.disconnect().catch(()=>{process.exitCode=1});try{req('./middleware/logger').logger.close()}catch{}ev.allExited=all.every(o=>!!o.exit);fs.writeFileSync(path.join(root,'result.json'),JSON.stringify(ev,null,2));console.log(JSON.stringify(ev));if(!ev.allExited)process.exitCode=1})
