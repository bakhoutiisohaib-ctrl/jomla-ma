'use strict'
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {execFile}=require('node:child_process'),{promisify}=require('node:util')
const run=promisify(execFile), DAY=86400000
const row=(name,state,code,metrics)=>({name,state,code,...(metrics?{metrics}:{})})
async function readLocal(file,max) {
  if(!path.isAbsolute(file)||await fs.realpath(file)!==path.resolve(file)) throw Error()
  const f=await fs.open(file,'r')
  try {
    const s=await f.stat()
    if(!s.isFile()||s.size<1||s.size>max) throw Error()
    const b=Buffer.alloc(s.size+1),{bytesRead}=await f.read(b,0,b.length,0)
    if(bytesRead!==s.size) throw Error()
    return b.subarray(0,bytesRead)
  } finally {await f.close()}
}
function workerStatus(text) {
  if(typeof text!=='string'||text.length>4096) throw Error()
  const props={}
  for(const line of text.trim().split(/\r?\n/)){
    const i=line.indexOf('='),k=line.slice(0,i)
    if(i<1||!['LoadState','ActiveState','SubState','MainPID'].includes(k)||Object.hasOwn(props,k))throw Error()
    props[k]=line.slice(i+1)
  }
  if(Object.keys(props).length!==4||!/^\d+$/.test(props.MainPID))throw Error()
  if(props.LoadState!=='loaded')return row('worker','critical','WORKER_NOT_LOADED')
  if(props.ActiveState!=='active'||props.SubState!=='running'||Number(props.MainPID)<1)return row('worker','critical','WORKER_NOT_RUNNING')
  return row('worker','ok','WORKER_SERVICE_RUNNING')
}
async function workerSample({platform=process.platform,execute=run}={}) {
  if(platform!=='linux')return row('worker','unknown','WORKER_PLATFORM_UNSUPPORTED')
  try {
    const {stdout}=await execute('/usr/bin/systemctl',['show','jomla-pilot-worker.service','--no-pager','--property=LoadState,ActiveState,SubState,MainPID'],{timeout:2500,maxBuffer:4096,encoding:'utf8',env:{PATH:'/usr/bin:/bin',LANG:'C'}})
    return workerStatus(stdout)
  } catch{return row('worker','unknown','WORKER_SAMPLE_FAILED')}
}
function cpuDelta(a,b) {
  if(!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length!==b.length)throw Error()
  let total=0,idle=0
  for(let i=0;i<a.length;i++)for(const k of ['user','nice','sys','idle','irq']){
    const x=a[i]?.times?.[k],y=b[i]?.times?.[k]
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<x)throw Error()
    total+=y-x;if(k==='idle')idle+=y-x
  }
  if(!Number.isFinite(total)||total<=0)throw Error()
  const used=100*(total-idle)/total
  return row('cpu',used>=80?'warning':'ok',used>=80?'CPU_SAMPLE_HIGH':'CPU_SAMPLE_OK',{busyPercent:Math.round(used*10)/10})
}
async function cpuSample({cpus=os.cpus,wait=ms=>new Promise(r=>setTimeout(r,ms))}={}) {
  try{const a=cpus();await wait(1000);return cpuDelta(a,cpus())}catch{return row('cpu','unknown','CPU_SAMPLE_FAILED')}
}
async function certificateSample(file,now=new Date()) {
  try{
    const b=await readLocal(file,256*1024),cert=new crypto.X509Certificate(b)
    const start=Date.parse(cert.validFrom),end=Date.parse(cert.validTo),t=now.getTime()
    if(![start,end,t].every(Number.isFinite)||end<=start)throw Error()
    const days=(end-t)/DAY
    if(t<start||t>=end)return row('certificate','critical','CERT_NOT_CURRENT',{remainingDays:Math.floor(days)})
    return row('certificate',days<=21?'warning':'ok',days<=21?'CERT_EXPIRING':'CERT_DATE_OK',{remainingDays:Math.floor(days)})
  }catch{return row('certificate','unknown','CERT_SAMPLE_FAILED')}
}
async function backupSample(archive,dbName,now=new Date()) {
  try{
    if(!path.isAbsolute(archive)||await fs.realpath(archive)!==path.resolve(archive)||!(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/).test(dbName)||['admin','config','local'].includes(dbName.toLowerCase()))throw Error()
    const outcome=JSON.parse(await readLocal(path.join(archive,'outcome.json'),65536))
    if(outcome.operation!=='backup'||outcome.status!=='complete')return row('backup','critical','BACKUP_INCOMPLETE')
    const raw=await readLocal(path.join(archive,'manifest.json'),16*1024*1024)
    const hash=(await readLocal(path.join(archive,'manifest.sha256'),128)).toString('utf8').trim()
    if(!/^[a-f0-9]{64}$/.test(hash)||crypto.createHash('sha256').update(raw).digest('hex')!==hash)throw Error()
    const manifest=JSON.parse(raw)
    if(manifest.format!=='jomla-logical-bson-v1'||manifest.status!=='complete'||manifest.sourceDatabase!==dbName||outcome.sourceDatabase!==dbName||manifest.completedAt!==outcome.completedAt||manifest.startedAt!==outcome.startedAt||!Array.isArray(manifest.collections)||manifest.media?.included!==true||!Array.isArray(manifest.media.files)||outcome.collections!==manifest.collections.length||outcome.mediaFiles!==manifest.media.files.length)throw Error()
    const completed=Date.parse(manifest.completedAt),started=Date.parse(manifest.startedAt),age=(now.getTime()-completed)/3600000
    if(![completed,started,age].every(Number.isFinite)||started>completed||age<0)throw Error()
    return row('backup',age>=26?'critical':age>=24?'warning':'ok',age>=26?'BACKUP_OVERDUE':age>=24?'BACKUP_AGING':'BACKUP_METADATA_CURRENT',{ageHours:Math.round(age*10)/10})
  }catch{return row('backup','unknown','BACKUP_SAMPLE_FAILED')}
}
async function sampleC({certificate,archive,dbName}){
  const checks=await Promise.all([workerSample(),cpuSample(),certificateSample(certificate),backupSample(archive,dbName)])
  return {version:1,status:checks.some(x=>['critical','unknown'].includes(x.state))?'critical':checks.some(x=>x.state==='warning')?'warning':'ok',checkedAt:new Date().toISOString(),checks,scope:'local-operator-sample-c',deliveryConfigured:false}
}
async function main(args){
  if(args.length===1&&args[0]==='--help'){console.log('Usage: node monitor-host.cjs ABS_PUBLIC_CERT ABS_BACKUP_ARCHIVE APPROVED_DB');return}
  try{
    if(args.length!==3||!path.isAbsolute(args[0])||!path.isAbsolute(args[1])||!(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/).test(args[2]))throw Error()
    const result=await sampleC({certificate:args[0],archive:args[1],dbName:args[2]})
    console.log(JSON.stringify(result));process.exitCode=result.status==='critical'?2:result.status==='warning'?1:0
  }catch{console.log(JSON.stringify({version:1,status:'critical',code:'MONITOR_CONFIG_OR_SAMPLE_FAILED',deliveryConfigured:false}));process.exitCode=2}
}
if(require.main===module)main(process.argv.slice(2))
module.exports={workerStatus,workerSample,cpuDelta,cpuSample,certificateSample,backupSample,sampleC}
