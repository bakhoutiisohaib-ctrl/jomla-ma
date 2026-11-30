'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os'),assert=require('node:assert/strict'),net=require('node:net'),{fork}=require('node:child_process'),{createRequire}=require('node:module'),{performance}=require('node:perf_hooks')
const repo=path.resolve(__dirname,'../..'),req=createRequire(path.join(repo,'backend/package.json'))
const mode=process.argv[2]
if(process.argv.length!==3||!['--smoke','--lab','--soak','--resources'].includes(mode)){console.error('Usage: node backend/scripts/verify-performance-d.cjs --smoke|--lab|--soak|--resources');process.exit(2)}
const resource=mode==='--resources',soak=mode==='--soak'||resource,lab=soak||mode==='--lab',config=resource?{lanes:8,browse:4,journeys:6,reads:120,copies:125,pace:2000}:soak?{lanes:8,browse:4,journeys:6,reads:180,copies:125,pace:1000}:lab?{lanes:8,browse:4,journeys:5,reads:60,copies:125,pace:1000}:{lanes:2,browse:2,journeys:1,reads:6,copies:50,pace:100}
if(lab&&(process.platform!=='linux'||os.totalmem()<3*1024**3||os.freemem()<1500*1048576)){console.error('LAB_REQUIRES_ISOLATED_LINUX_AND_MEMORY');process.exit(2)}
const disk=fs.statfsSync(os.tmpdir())
if(disk.bavail*disk.bsize<2*1024**3){console.error('LAB_DISK_GUARD');process.exit(2)}
const root=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-performance-d-'))
console.log('EVIDENCE_DIR '+root)
// Keep only OS/runtime resolution and explicit local Mongo binary/cache settings.
const keep=new Set(['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','HOMEDRIVE','HOMEPATH','COMSPEC','PATHEXT','LANG','LC_ALL','MONGOMS_SYSTEM_BINARY','MONGOMS_DOWNLOAD_DIR','MONGOMS_VERSION'])
for(const k of Object.keys(process.env))if(!keep.has(k))delete process.env[k]
const dbName='jomla_perf_d_'+crypto.randomBytes(6).toString('hex')
const productCount=config.lanes*config.copies,journeyCount=config.lanes*config.journeys
const expectedRequests=journeyCount*10+config.browse*config.reads
if(expectedRequests>(soak?1200:900))throw Error('REQUEST_BUDGET')
if(soak && journeyCount*10+config.browse*(config.reads-Math.floor(config.reads/3))>960)throw Error('SINGLE_IP_COMMERCIAL_BUDGET')
for(const d of ['uploads','logs','mail'])fs.mkdirSync(path.join(root,d))
Object.assign(process.env,{NODE_ENV:'test',MONGOMS_RUNTIME_DOWNLOAD:'false',JWT_SECRET:crypto.randomBytes(48).toString('hex'),MONGODB_URI:'mongodb://127.0.0.1:1/disabled_original',UPLOADS_DIR:path.join(root,'uploads'),LOG_DIR:path.join(root,'logs'),RECOVERY_MAIL_DIR:path.join(root,'mail'),DISABLE_REDIS:'1',EXTERNAL_DISCOVERY_ENABLED:'false',CLAUDE_API_KEY:'',GOOGLE_VISION_KEY:'',GOOGLE_APPLICATION_CREDENTIALS:'',BRAVE_SEARCH_API_KEY:''})
req('dotenv').config=()=>({parsed:{}});req('./tests/helpers/mongoLifecycle')
const mongoose=req('mongoose'),{MongoMemoryServer}=req('mongodb-memory-server'),fixture=req('./tests/helpers/tradeFixtures'),R=req('./models/QuoteRequest'),O=req('./models/QuoteOffer'),T=req('./models/MessageThread'),N=req('./models/Notification'),Product=req('./models/Product'),{agreementHash}=req('./services/commercialAgreement')
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),measure=[],resources=[],rows=[],minFree=(lab?900:700)*1048576
let mongo,child,done,exit,base,timer,fault,active=0,maxActive=0,phase='setup',lastCpu=os.cpus();const hostSamples=[],apiSamples=[],dbSamples=[]
const guard=()=>{const n=os.freemem();resources.push({phase,freeMiB:Math.round(n/1048576)});if(n<minFree)fault=Error('HOST_MEMORY_GUARD');if(fault)throw fault}
function sampleHost(){
 guard();const current=os.cpus();let total=0,idle=0
 for(let i=0;i<current.length;i++)for(const key of ['user','nice','sys','idle','irq']){const delta=current[i].times[key]-lastCpu[i].times[key];total+=delta;if(key==='idle')idle+=delta}
 lastCpu=current;const d=fs.statfsSync(root);if(d.bavail*d.bsize<1024**3){fault=Error('HOST_DISK_GUARD');throw fault}
 hostSamples.push({phase,cpuBusyPercent:total>0?Math.round((total-idle)/total*1000)/10:null,freeMiB:Math.round(os.freemem()/1048576),diskFreeMiB:Math.round(d.bavail*d.bsize/1048576)})
}
async function dbSample(label){const s=await mongoose.connection.db.admin().serverStatus();dbSamples.push({label,residentMiB:s.mem?.resident,connections:s.connections?.current,cacheBytes:s.wiredTiger?.cache?.['bytes currently in the cache'],opcounters:s.opcounters});if(resource&&(s.connections.current>100||s.mem.resident>1024))throw Error('MONGO_RESOURCE_GUARD')}
async function stopChild(){
 if(!child||exit)return
 child.send('stop');let timeout
 const result=await Promise.race([done,new Promise(r=>{timeout=setTimeout(()=>r(null),20000)})]);clearTimeout(timeout)
 if(!result){child.kill();await done;throw Error('API_STOP_TIMEOUT')}
}
const quantile=(xs,p)=>Math.round([...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1]*10)/10
async function call(name,method,url,token,body,key,expected,check){
 guard();const headers={};if(token)headers.Authorization='Bearer '+token;if(body)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key
 const t=performance.now();active++;maxActive=Math.max(maxActive,active)
 try{
  const r=await fetch(base+url,{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)})
  const bytes=Buffer.from(await r.arrayBuffer()),ms=performance.now()-t
  assert.equal(r.status,expected,name+' status '+r.status)
  const value=name==='image'?bytes:JSON.parse(bytes.toString('utf8'));if(check)check(value,r)
  measure.push({phase,name,ms,status:r.status,at:performance.now()});return value
 }finally{active--}
}
async function main(){
 guard();mongo=await MongoMemoryServer.create({instance:{dbName,storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 const uri=mongo.getUri(dbName);await mongoose.connect(uri,{serverSelectionTimeoutMS:10000});await Promise.all(Object.values(mongoose.models).map(m=>m.init()))
 const fixtures=[];for(let i=0;i<config.lanes;i++){guard();fixtures.push(await fixture())}
 const sharp=req('sharp'),{mediaFixture}=req('./tests/helpers/mediaFixture')
 for(const [i,f] of fixtures.entries()){
  guard();const n=800+(i%5)*100,raw=crypto.randomBytes(n*n*3),buffer=await sharp(raw,{raw:{width:n,height:n,channels:3}}).jpeg({quality:78}).toBuffer()
  assert(buffer.length>=100000&&buffer.length<=1500000)
  f.product.imageUrl=await mediaFixture(f.supplier,{buffer,mimetype:'image/jpeg'});await f.product.save()
 }
 const extra=[];for(let i=0;i<config.copies-1;i++)for(const f of fixtures){const p=f.product.toObject();delete p._id;delete p.__v;delete p.createdAt;delete p.updatedAt;p.name+=' LOAD-'+i;extra.push(p)}
 await Product.insertMany(extra);assert.equal(await Product.countDocuments(),productCount)
 const media=fixtures.map(f=>{const image=path.basename(f.product.imageUrl),b=fs.readFileSync(path.join(root,'uploads',image));return {image,bytes:b.length,hash:crypto.createHash('sha256').update(b).digest('hex')}})
 const probe=net.createServer();await new Promise((r,j)=>{probe.once('error',j);probe.listen(0,'127.0.0.1',r)});const port=probe.address().port;await new Promise(r=>probe.close(r));base='http://127.0.0.1:'+port
 const wrapper="const {createRequire}=require('node:module');const req=createRequire(process.env.LAB_BACKEND_PACKAGE);req('dotenv').config=()=>({parsed:{}});process.on('message',m=>{if(m==='stop')process.emit('SIGTERM')});const timer=setInterval(()=>{if(process.connected){const m=process.memoryUsage(),c=process.cpuUsage();const extra={};if(process.env.LAB_RESOURCE_PROBE==='1'){const fs=require('node:fs');const names=fs.readdirSync('/proc/self/fd');extra.fdCount=names.length;extra.socketCount=names.filter(n=>{try{return fs.readlinkSync('/proc/self/fd/'+n).startsWith('socket:')}catch(e){if(e.code==='ENOENT')return false;throw e}}).length;extra.threads=Number(fs.readFileSync('/proc/self/status','utf8').split('Threads:')[1].split('\\n')[0].trim());extra.externalMiB=Math.round(m.external/1048576);extra.arrayBufferMiB=Math.round(m.arrayBuffers/1048576)}process.send({rssMiB:Math.round(m.rss/1048576),heapMiB:Math.round(m.heapUsed/1048576),cpuMicros:c.user+c.system,...extra})}},1000);timer.unref();req('./start');"
 fs.writeFileSync(path.join(root,'child.cjs'),wrapper)
 child=fork(path.join(root,'child.cjs'),[],{env:{...process.env,MONGODB_URI:uri,PORT:String(port),PILOT_PROCESS_ROLE:'api',PILOT_RELEASE_SPEC:'synthetic-perf-d',LAB_BACKEND_PACKAGE:path.join(repo,'backend/package.json'),JOB_WORKER_MODE:'external',TRUST_PROXY:'0',LAB_RESOURCE_PROBE:resource?'1':'0'},cwd:path.join(repo,'backend'),stdio:['ignore','pipe','pipe','ipc'],execArgv:[]})
 child.stdout.pipe(fs.createWriteStream(path.join(root,'child.stdout.log')));child.stderr.pipe(fs.createWriteStream(path.join(root,'child.stderr.log')))
 done=new Promise(r=>child.once('exit',(code,signal)=>{exit={code,signal};r(exit)}))
 child.on('message',m=>{apiSamples.push({phase,...m});if(resource&&(m.rssMiB>512||m.heapMiB>256||m.fdCount>256||m.socketCount>128||m.threads>64||!Number.isFinite(m.threads)))fault=Error('API_RESOURCE_GUARD')});timer=setInterval(()=>{try{sampleHost()}catch(e){fault=e}},1000)
 let ready=false;for(let i=0;i<100;i++){guard();if(exit)throw Error('EARLY_EXIT');try{if((await fetch(base+'/health/ready',{signal:AbortSignal.timeout(1000)})).status===200){ready=true;break}}catch{}await sleep(250)}assert(ready)
 await dbSample('before');sampleHost();const records=[]
 async function trade(f,n){
  const key='perf-d-'+String(n).padStart(5,'0'),payload={productId:String(f.product._id),quantity:20+n,buyerPhone:'+212600000001',notes:'Synthetic commercial workload '+n}
  const c=await call('create','POST','/api/rfq',f.tokens.buyer,payload,key+'-create',201),id=String(c.rfq._id)
  const replay=await call('create_replay','POST','/api/rfq',f.tokens.buyer,payload,key+'-create',201);assert.equal(replay.rfq._id,id)
  const first=await call('offer','PUT','/api/rfq/'+id+'/respond',f.tokens.supplier,{unitPrice:100,deliveryDays:3},key+'-offer1',200)
  const msg={content:'Synthetic negotiation '+n}
  const m=await call('message','POST','/api/rfq/'+id+'/messages',f.tokens.buyer,msg,key+'-msg',201)
  const mr=await call('message_replay','POST','/api/rfq/'+id+'/messages',f.tokens.buyer,msg,key+'-msg',201);assert.equal(mr.submission.messageId,m.submission.messageId)
  const second=await call('revision','PUT','/api/rfq/'+id+'/respond',f.tokens.supplier,{unitPrice:90,deliveryDays:4},key+'-offer2',200)
  const sr=await call('revision_replay','PUT','/api/rfq/'+id+'/respond',f.tokens.supplier,{unitPrice:90,deliveryDays:4},key+'-offer2',200);assert.equal(sr.offer._id,second.offer._id)
  const accept={action:'accept',offerId:second.offer._id}
  const d=await call('accept','PUT','/api/rfq/'+id+'/action',f.tokens.buyer,accept,null,200)
  const dr=await call('accept_replay','PUT','/api/rfq/'+id+'/action',f.tokens.buyer,accept,null,200);assert.equal(d.rfq.decision.agreementHash,dr.rfq.decision.agreementHash)
  await call('privacy','GET','/api/rfq/'+id,f.tokens.otherBuyer,null,null,403)
  records.push({id,n,buyer:String(f.buyer._id),supplier:String(f.supplier._id),first:first.offer._id,second:second.offer._id,message:m.submission.messageId,hash:d.rfq.decision.agreementHash,total:90*payload.quantity})
 }
 async function browse(i,n){const f=fixtures[i%fixtures.length],s=media[i%media.length];switch(n%3){
  case 0:return call('catalog','GET','/api/products?limit=20&page='+((n%(productCount/20))+1),null,null,null,200,b=>{assert.equal(b.pagination.total,productCount);assert.equal(b.data.length,20)})
  case 1:return call('detail','GET','/api/products/'+f.product._id,null,null,null,200,b=>assert.equal((b.product||b)._id,String(f.product._id)))
  case 2:return call('image','GET','/api/media/'+s.image,null,null,null,200,(b,r)=>{assert.equal(r.headers.get('content-type'),'image/jpeg');assert.equal(b.length,s.bytes);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),s.hash)})
 }}
 for(const [lanes,offset] of [[config.lanes,0]]){
  phase='lanes-'+lanes;maxActive=0;const start=performance.now(),before=measure.length,errors=[]
  const pace=async(start,j)=>{await sleep(Math.max(0,start+j*config.pace-performance.now()))}
  const tasks=[...Array.from({length:lanes},(_,i)=>async()=>{for(let j=0;j<config.journeys;j++){if(errors.length||fault)return;await pace(start,j*(resource?20:soak?30:10));await trade(fixtures[i],offset+i*config.journeys+j)}}),...Array.from({length:config.browse},(_,i)=>async()=>{for(let j=0;j<config.reads;j++){if(errors.length||fault)return;await pace(start,j);await browse(i,j);if(resource&&i===0&&j%20===19)await dbSample('interval-'+(j+1))}})]
  const progress=setInterval(()=>console.log('SOAK_PROGRESS '+JSON.stringify({elapsedSec:Math.round((performance.now()-start)/1000),requests:measure.length-before,journeys:records.length,api:apiSamples.at(-1),host:hostSamples.at(-1)})),15000);
  try{await Promise.all(tasks.map(fn=>fn().catch(e=>errors.push(e))))}finally{clearInterval(progress)};if(errors.length||fault)throw errors[0]||fault
  const s=measure.slice(before),windows=Object.entries(Object.groupBy(s,x=>Math.floor((x.at-start)/30000))).map(([window,a])=>({window:Number(window),n:a.length,p95Ms:quantile(a.map(x=>x.ms),.95)})),byRoute=Object.entries(Object.groupBy(s,x=>x.name)).map(([name,a])=>({name,n:a.length,p50Ms:quantile(a.map(x=>x.ms),.5),p95Ms:quantile(a.map(x=>x.ms),.95),maxMs:quantile(a.map(x=>x.ms),1)}))
  const row={tradeLanes:lanes,browseLanes:config.browse,requests:s.length,maxObservedInflight:maxActive,elapsedMs:Math.round(performance.now()-start),p95Ms:quantile(s.map(x=>x.ms),.95),windows,byRoute};rows.push(row);console.log(JSON.stringify(row))
 }
 phase='verify';assert.equal(records.length,journeyCount);assert.equal(measure.length,expectedRequests);assert.equal(await R.countDocuments(),journeyCount);assert.equal(await O.countDocuments(),2*journeyCount);assert.equal(await T.countDocuments(),journeyCount);assert.equal(await N.countDocuments(),5*journeyCount)
 for(const a of records){
  const r=await R.findById(a.id).select('+creation +offerSubmission').lean(),offers=await O.find({rfqId:a.id}).select('+submission').lean(),t=await T.findOne({rfqId:a.id}).lean(),notices=await N.find({resourceId:a.id}).lean()
  assert.equal(String(r.buyerId),a.buyer);assert.equal(String(r.supplierId),a.supplier);assert.equal(r.status,'accepted');assert.equal(r.creation.phase,'completed');assert.equal(r.offerSubmission.phase,'completed');assert.equal(r.decision.phase,'completed');assert.equal(r.decision.agreementHash,a.hash);assert.equal(agreementHash(r.decision.agreement),a.hash);assert.equal(r.decision.agreement.totalPrice,a.total)
  assert.equal(offers.length,2);assert.equal(offers.find(x=>String(x._id)===a.first).status,'superseded');assert.equal(offers.find(x=>String(x._id)===a.second).status,'accepted');assert(offers.every(x=>x.submission.phase==='completed'))
  assert.equal(t.status,'closed');assert.equal(t.messages.filter(x=>String(x._id)===a.message&&x.delivery?.phase==='completed').length,1);assert.equal(t.messages.filter(x=>String(x._id)===String(r.decision.id)).length,1)
  assert.equal(notices.length,5);for(const [type,count,recipient] of [['rfq_created',1,a.supplier],['offer_received',2,a.buyer],['message_received',1,a.supplier],['offer_decision',1,a.supplier]]){const ns=notices.filter(x=>x.type===type);assert.equal(ns.length,count);assert(ns.every(x=>String(x.userId)===recipient))}
 }
 assert.equal((await fetch(base+'/health/ready')).status,200);guard()
 await dbSample('after');sampleHost();if(resource){const a=apiSamples.filter(x=>x.phase==='lanes-8');assert(a.length>=230);assert.equal(dbSamples.length,8);const median=xs=>quantile(xs,.5);const first=a.slice(10,40),last=a.slice(-30);for(const [key,limit] of [['rssMiB',64],['heapMiB',64],['fdCount',16],['socketCount',16],['threads',4]]){assert(a.every(x=>Number.isFinite(x[key])));assert(median(last.map(x=>x[key]))-median(first.map(x=>x[key]))<=limit,'RESOURCE_TREND_'+key)}assert(dbSamples.at(-1).connections-dbSamples[0].connections<=16,'MONGO_CONNECTION_TREND')}await stopChild();assert.deepEqual(exit,{code:0,signal:null})
 const result={status:'PASS',mode,products:productCount,tradeJourneys:journeyCount,offers:2*journeyCount,threads:journeyCount,notifications:5*journeyCount,requests:measure.length,rows,hostSamples,apiSamples,dbSamples,imageBytes:media.map(x=>x.bytes),minSampledFreeMiB:Math.min(...resources.map(x=>x.freeMiB)),guardMiB:minFree/1048576,originalDatabaseUsed:false,ownerPreviewTouched:false}
 fs.writeFileSync(path.join(root,'result.json'),JSON.stringify(result,null,2));console.log('MIXED_PASS '+JSON.stringify(result))
}
main().catch(e=>{console.error('MIXED_FAIL',e.stack);process.exitCode=1}).finally(async()=>{clearInterval(timer);if(child&&!exit){try{await stopChild()}catch{process.exitCode=1}}if(mongoose.connection.readyState!==0)await mongoose.disconnect();if(mongo)await mongo.stop();try{req('./middleware/logger').logger.close()}catch{}})
