'use strict'
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto')
const {sample}=require('./monitor.cjs')
const {queueSample,validateUri,allNames,names}=require('./monitor-queue.cjs')
const {sampleC}=require('./monitor-host.cjs')
const groups={
 live:{ok:['HEALTH_OK'],critical:['HTTP_TIMEOUT','HTTP_NOT_READY','BODY_TOO_LARGE','HTTP_UNAVAILABLE','HEALTH_INVALID']},
 ready:{ok:['HEALTH_OK'],critical:['HTTP_TIMEOUT','HTTP_NOT_READY','BODY_TOO_LARGE','HTTP_UNAVAILABLE','HEALTH_INVALID']},
 disk:{ok:['DISK_OK'],warning:['DISK_WARNING'],critical:['DISK_CRITICAL'],unknown:['DISK_SAMPLE_FAILED']},
 memory:{ok:['MEMORY_SAMPLE_OK'],warning:['MEMORY_SAMPLE_HIGH'],unknown:['MEMORY_SAMPLE_FAILED']},
 worker:{ok:['WORKER_SERVICE_RUNNING'],critical:['WORKER_NOT_LOADED','WORKER_NOT_RUNNING'],unknown:['WORKER_PLATFORM_UNSUPPORTED','WORKER_SAMPLE_FAILED']},
 cpu:{ok:['CPU_SAMPLE_OK'],warning:['CPU_SAMPLE_HIGH'],unknown:['CPU_SAMPLE_FAILED']},
 certificate:{ok:['CERT_DATE_OK'],warning:['CERT_EXPIRING'],critical:['CERT_NOT_CURRENT'],unknown:['CERT_SAMPLE_FAILED']},
 backup:{ok:['BACKUP_METADATA_CURRENT'],warning:['BACKUP_AGING'],critical:['BACKUP_OVERDUE','BACKUP_INCOMPLETE'],unknown:['BACKUP_SAMPLE_FAILED']}
}
for(const n of names)groups[n]={ok:['QUEUE_OK'],warning:['QUEUE_LATE'],critical:['QUEUE_BLOCKED'],unknown:['QUEUE_SAMPLE_FAILED']}
const indicators=[...allNames,'worker','cpu','certificate','backup'],LIMIT=512,MAX_BYTES=256*1024
const fail=code=>{throw Object.assign(Error(code),{code})}
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x)
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x
const keys=(o,expected)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===expected.sort().join(',')
function clean(r){
 if(!r||!indicators.includes(r.name)||!Object.hasOwn(groups[r.name],r.state)||!groups[r.name][r.state].includes(r.code))fail('OUTBOX_INVALID')
 return {name:r.name,state:r.state,code:r.code}
}
function rows(input){
 if(!Array.isArray(input)||input.length!==indicators.length)fail('OUTBOX_INVALID')
 const m=new Map();for(const r of input){const c=clean(r);if(m.has(c.name))fail('OUTBOX_INVALID');m.set(c.name,c)}
 return indicators.map(n=>m.get(n))
}
function validate(s,scope){
 if(!keys(s,['version','scope','generation','next','lastAck','checkedAt','state','pending'])||s.version!==1||s.scope!==scope||!hex(scope)||!uuid(s.generation)||!Number.isSafeInteger(s.next)||s.next<1||!Number.isSafeInteger(s.lastAck)||s.lastAck<0||s.lastAck>=s.next||!Array.isArray(s.pending)||s.pending.length>LIMIT||s.pending.length!==s.next-s.lastAck-1)fail('OUTBOX_INVALID')
 if(s.checkedAt===null){if(s.state!==null||s.next!==1||s.lastAck!==0)fail('OUTBOX_INVALID')}
 else {if(!iso(s.checkedAt))fail('OUTBOX_INVALID');rows(s.state);if(s.state.some(r=>!keys(r,['name','state','code'])))fail('OUTBOX_INVALID')}
 let previousTime=0
 for(let i=0;i<s.pending.length;i++){
  const e=s.pending[i];if(!keys(e,['seq','id','at','event','name','state','code'])||e.seq!==s.lastAck+i+1||e.id!==s.generation+':'+e.seq||!iso(e.at)||Date.parse(e.at)<previousTime||!s.checkedAt||e.at>s.checkedAt||!['opened','changed','recovered'].includes(e.event)||(e.event==='recovered')!==(e.state==='ok'))fail('OUTBOX_INVALID')
  clean(e);previousTime=Date.parse(e.at)
 }
 return s
}
function initial(scope){if(!hex(scope))fail('OUTBOX_INVALID');return {version:1,scope,generation:crypto.randomUUID(),next:1,lastAck:0,checkedAt:null,state:null,pending:[]}}
function record(s,input,at){
 const next=rows(input),prior=new Map((s.state||[]).map(r=>[r.name,r])),events=[]
 if(!iso(at)||(s.checkedAt!==null&&at<=s.checkedAt))fail('OUTBOX_STALE_SAMPLE')
 for(const r of next){const old=prior.get(r.name);let event
  if(r.state==='ok'){if(old&&old.state!=='ok')event='recovered'}
  else if(!old||old.state==='ok')event='opened'
  else if(old.state!==r.state||old.code!==r.code)event='changed'
  if(event){const seq=s.next+events.length;events.push({seq,id:s.generation+':'+seq,at,event,...r})}
 }
 if(s.pending.length+events.length>LIMIT||!Number.isSafeInteger(s.next+events.length))fail('OUTBOX_FULL')
 return {...s,next:s.next+events.length,checkedAt:at,state:next,pending:[...s.pending,...events]}
}
function acknowledge(s,id){
 if(s.lastAck>0&&id===s.generation+':'+s.lastAck)return s
 if(!s.pending.length||s.pending[0].id!==id)fail('OUTBOX_ACK_ORDER')
 return {...s,lastAck:s.pending[0].seq,pending:s.pending.slice(1)}
}
async function access(filename,scope,mode,fn){
 if(!hex(scope)||typeof filename!=='string'||!path.isAbsolute(filename))fail('OUTBOX_INVALID')
 const full=path.resolve(filename),parent=path.dirname(full)
 if(await fs.realpath(parent)!==parent)fail('OUTBOX_INVALID')
 const lock=full+'.lock',temp=full+'.'+crypto.randomUUID()+'.tmp';let handle,created=false
 try{
  handle=await fs.open(lock,'wx',0o600)
  let old
  try{
   const stat=await fs.lstat(full);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)fail('OUTBOX_INVALID')
   old=validate(JSON.parse(await fs.readFile(full,'utf8')),scope)
  }catch(e){if(e.code!=='ENOENT')throw e}
  if(mode==='init'&&old)fail('OUTBOX_ALREADY_EXISTS')
  if(mode!=='init'&&!old)fail('OUTBOX_MISSING')
  const next=await fn(old)
  if(mode==='list'||next===old)return old
  validate(next,scope)
  const bytes=Buffer.from(JSON.stringify(next)+'\n');if(bytes.length>MAX_BYTES)fail('OUTBOX_FULL')
  const f=await fs.open(temp,'wx',0o600);created=true
  try{await f.writeFile(bytes);await f.sync()}finally{await f.close()}
  await fs.rename(temp,full);created=false
  if(process.platform==='linux'){const dir=await fs.open(parent,'r');try{await dir.sync()}finally{await dir.close()}}
  return next
 }finally{if(created)await fs.unlink(temp).catch(()=>{});if(handle){await handle.close();await fs.unlink(lock)}}
}
const init=(f,s)=>access(f,s,'init',()=>initial(s))
const list=(f,s)=>access(f,s,'list',x=>x)
const append=(f,s,r,at)=>access(f,s,'sample',x=>record(x,r,at))
const ack=(f,s,id)=>access(f,s,'ack',x=>acknowledge(x,id))
function config(args,env=process.env){
 if(args.length!==6||!/^\d+$/.test(args[0])||Number(args[0])<1024||Number(args[0])>65535||![args[1],args[3],args[4],args[5]].every(x=>path.isAbsolute(x)))fail('OUTBOX_CONFIG')
 const [p,disk,dbName,certificate,archive,file]=args,uri=env.MONITOR_MONGODB_URI
 validateUri(uri,dbName)
 // Archive path can rotate without resetting the incident history.
 const scope=crypto.createHash('sha256').update(JSON.stringify([Number(p),path.resolve(disk),dbName,new URL(uri).port,path.resolve(certificate)])).digest('hex')
 return {port:Number(p),diskPath:disk,dbName,certificate,archive,file,scope,uri}
}
async function collect(c){
 const at=new Date().toISOString()
 const {MongoClient}=require('../../backend/node_modules/mongoose').mongo
 const queue=(async()=>{let client;try{client=new MongoClient(c.uri,{serverSelectionTimeoutMS:2000,connectTimeoutMS:2000,socketTimeoutMS:3000,maxPoolSize:2});await client.connect();return await queueSample(client.db(c.dbName))}
 catch{return names.map(name=>({name,state:'unknown',code:'QUEUE_SAMPLE_FAILED'}))}
 finally{if(client)await client.close().catch(()=>{})}})()
 const [a,b,h]=await Promise.all([sample(c),queue,sampleC(c)])
 return {at,checks:[...a.checks,...b,...h.checks]}
}
async function main(argv){
 if(argv.length===1&&argv[0]==='--help'){console.log('Usage: monitor-outbox.cjs init|sample|list|ack PORT ABS_DISK DB ABS_CERT ABS_ARCHIVE ABS_LEDGER [OLDEST_EVENT_ID]');return}
 try{
  const [mode,...args]=argv;if(!['init','sample','list','ack'].includes(mode)||args.length!==(mode==='ack'?7:6))fail('OUTBOX_CONFIG')
  const c=config(args.slice(0,6));let s,checks
  if(mode==='init')s=await init(c.file,c.scope)
  else if(mode==='list')s=await list(c.file,c.scope)
  else if(mode==='ack')s=await ack(c.file,c.scope,args[6])
  else {await list(c.file,c.scope);const data=await collect(c);checks=data.checks;s=await append(c.file,c.scope,checks,data.at)}
  const status=s.state===null?'uninitialized':s.state.some(x=>['critical','unknown'].includes(x.state))?'critical':s.state.some(x=>x.state==='warning')?'warning':'ok'
  console.log(JSON.stringify({version:1,status,mode,pending:s.pending,checkedAt:s.checkedAt,...(checks?{checks}:{}),deliveryConfigured:false}))
  process.exitCode=mode==='sample'?(status==='critical'?2:status==='warning'?1:0):0
 }catch(e){const code=['OUTBOX_FULL','OUTBOX_STALE_SAMPLE','OUTBOX_ACK_ORDER','OUTBOX_ALREADY_EXISTS','OUTBOX_MISSING'].includes(e.code)?e.code:'OUTBOX_CONFIG_OR_STORAGE_FAILED';console.log(JSON.stringify({version:1,status:'critical',code,deliveryConfigured:false}));process.exitCode=3}
}
if(require.main===module)main(process.argv.slice(2))
module.exports={init,list,append,ack,record,initial,validate,config,indicators,LIMIT}
