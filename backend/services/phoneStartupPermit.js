'use strict'
// Unmounted Linux startup permit. Operator MUST verify clock trust, restore
// lineage, quiescence and budget before issuing a fresh permit.
const fs=require('node:fs/promises'),path=require('node:path')
const {constants}=require('node:fs')
const {createPhoneClockFence}=require('./phoneClockFence')
const MAX_AGE=60000,MAX_DRIFT=1000
const unavailable=()=>Object.assign(Error('PHONE_STARTUP_UNAVAILABLE'),{status:503})
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const id=/^[a-f0-9]{32}$/
const integer=/^[1-9][0-9]{0,15}$/
async function verifyRootPath(directory){
 if(await fs.realpath(directory)!==directory)throw unavailable()
 for(let p=directory;;p=path.dirname(p)){
  const s=await fs.lstat(p)
  if(!s.isDirectory()||s.uid!==0||(s.mode&0o022))throw unavailable()
  if(p==='/')break
 }
}
async function readPermit(directory,domain){
 const f=await fs.open(path.join(directory,'permit'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{
  const s=await f.stat()
  if(!s.isFile()||s.uid!==0||(s.mode&0o222)||s.nlink!==1||s.size<1||s.size>256)throw unavailable()
  const raw=await f.readFile('utf8')
  if(!raw.endsWith('\n'))throw unavailable()
  const parts=raw.slice(0,-1).split('\n')
  if(parts.length!==5||parts[0]!==domain||!id.test(parts[1])||!uuid.test(parts[2])||!integer.test(parts[3])||!integer.test(parts[4]))throw unavailable()
  const [wall,uptime]=parts.slice(3).map(Number)
  if(!Number.isSafeInteger(wall)||!Number.isSafeInteger(uptime))throw unavailable()
  return {id:parts[1],boot:parts[2],wall,uptime}
 }finally{await f.close()}
}
async function verifyTime(p){
 const boot=(await fs.readFile('/proc/sys/kernel/random/boot_id','utf8')).trim()
 const raw=(await fs.readFile('/proc/uptime','utf8')).split(' ')[0]
 if(!/^[0-9]+\.[0-9]{2}$/.test(raw)||boot!==p.boot)throw unavailable()
 const uptime=Math.round(Number(raw)*1000),wall=Date.now(),age=uptime-p.uptime
 if(!Number.isSafeInteger(uptime)||!Number.isSafeInteger(wall)||age<0||age>MAX_AGE||
    Math.abs(wall-p.wall-age)>MAX_DRIFT)throw unavailable()
}
async function consumeStartupPermitReceipt({directory}={},domain){
 try{
  if(process.platform!=='linux'||process.getuid()===0||typeof directory!=='string'||!path.isAbsolute(directory)||path.resolve(directory)!==directory||directory==='/')throw unavailable()
  await verifyRootPath(directory)
  const ledger=path.join(directory,'used'),s=await fs.lstat(ledger)
  if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o777)!==0o700||await fs.realpath(ledger)!==ledger)throw unavailable()
  const permit=await readPermit(directory,domain)
  await verifyTime(permit)
  // Consume before allowing any startup, even if later checks or startup fail.
  const receipt=await fs.open(path.join(ledger,'permit-'+permit.id),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600)
  try{await receipt.sync()}finally{await receipt.close()}
  const dir=await fs.open(ledger,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW)
  try{await dir.sync()}finally{await dir.close()}
  await verifyTime(permit)
  return Object.freeze({clock:createPhoneClockFence(),permitId:permit.id,assertFresh:()=>verifyTime(permit)})
 }catch{throw unavailable()}
}
const consumePhoneStartupPermitReceipt=options=>consumeStartupPermitReceipt(options,'phone-startup-v1')
const consumeOidcStartupPermitReceipt=options=>consumeStartupPermitReceipt(options,'oidc-startup-v1')
async function consumePhoneStartupPermit(options){return (await consumePhoneStartupPermitReceipt(options)).clock}
module.exports={consumePhoneStartupPermit,consumePhoneStartupPermitReceipt,consumeOidcStartupPermitReceipt,verifyRootPath}
