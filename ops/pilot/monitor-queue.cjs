'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { sample } = require('./monitor.cjs')
const LIMIT = 100
const names = ['job_failed','job_late','job_lease','rfq_creation','rfq_offer','rfq_decision','rfq_rejection','rfq_message','sourcing','verification']
const states = new Set(['ok','warning','critical','unknown'])
const healthNames = ['live','ready','disk','memory']
const allNames = [...healthNames,...names]
const knownCodes = new Set(['HEALTH_OK','HTTP_TIMEOUT','HTTP_NOT_READY','BODY_TOO_LARGE','HTTP_UNAVAILABLE','HEALTH_INVALID','DISK_CRITICAL','DISK_WARNING','DISK_OK','DISK_SAMPLE_FAILED','MEMORY_SAMPLE_HIGH','MEMORY_SAMPLE_OK','MEMORY_SAMPLE_FAILED','QUEUE_OK','QUEUE_LATE','QUEUE_BLOCKED','QUEUE_SAMPLE_FAILED'])
function specs(now) {
  const old = new Date(now.getTime()-60000), stale = new Date(now.getTime()-300000)
  const due = (field, cutoff) => ({$or:[{[field]:{$lte:cutoff}},{[field]:{$not:{$type:'date'}}}]})
  const active = (prefix, phases, extra = {}) => ({[prefix+'.version']:1,[prefix+'.phase']:{$in:phases},...extra})
  const late = (prefix, phases, extra = {}) => active(prefix, phases, {...extra,...due(prefix+'.nextAttemptAt',stale)})
  return [
    ['job_failed','backgroundjobs',{status:'failed'},null],
    ['job_late','backgroundjobs',null,{status:{$in:['pending','retry_wait']},...due('nextRunAt',old)}],
    ['job_lease','backgroundjobs',{status:'running',...due('leaseExpiresAt',now)},null],
    ['rfq_creation','quoterequests',active('creation',['dead']),late('creation',['pending'])],
    ['rfq_offer','quoterequests',null,late('offerSubmission',['pending','committing','aborting'])],
    ['rfq_decision','quoterequests',null,late('decision',['pending'])],
    ['rfq_rejection','quoterequests',null,late('supplierRejection',['pending'])],
    ['rfq_message','messagethreads',{messages:{$elemMatch:{'delivery.version':1,'delivery.phase':'pending','delivery.attempts':{$gte:10}}}},{messages:{$elemMatch:{'delivery.version':1,'delivery.phase':'pending','delivery.attempts':{$lt:10},...due('delivery.nextAttemptAt',stale)}}}],
    ['sourcing','sourcingrequests',active('operation',['pending'],{'operation.recoveryPausedAt':{$type:'date'}}),active('operation',['pending'],{'operation.recoveryPausedAt':{$exists:false},...due('operation.nextAttemptAt',stale)})],
    ['verification','suppliers',{role:'supplier','verificationOperation.phase':{$in:['reserved','applied','cancelled']},'verificationOperation.attempts':{$gte:10}},{role:'supplier','verificationOperation.phase':{$in:['reserved','applied','cancelled']},'verificationOperation.attempts':{$lt:10},...due('verificationOperation.nextAttemptAt',stale)}]
  ]
}
const unknown = name => ({name,state:'unknown',code:'QUEUE_SAMPLE_FAILED'})
async function queueSample(db, now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw Error('MONITOR_CLOCK_INVALID')
  let collections
  try { collections = new Set((await db.listCollections({}, {nameOnly:true,maxTimeMS:1000}).toArray()).map(x=>x.name)) }
  catch { return names.map(unknown) }
  // Counts are capped at 100 and do not return any business document or identifier.
  return Promise.all(specs(now).map(async ([name,collection,blocked,late]) => {
    try {
      if (!collections.has(collection)) return unknown(name)
      const count = async filter => filter ? db.collection(collection).countDocuments(filter,{limit:LIMIT,maxTimeMS:1000}) : 0
      const [critical,warning] = await Promise.all([count(blocked),count(late)])
      if (![critical,warning].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=LIMIT)) throw Error()
      return {name,state:critical?'critical':warning?'warning':'ok',code:critical?'QUEUE_BLOCKED':warning?'QUEUE_LATE':'QUEUE_OK',metrics:{blocked:critical,late:warning,countCap:LIMIT}}
    } catch { return unknown(name) }
  }))
}
function validateRows(rows) {
  if (!Array.isArray(rows)||rows.length!==allNames.length) throw Error('MONITOR_STATE_INVALID')
  const map = new Map()
  for (const row of rows) {
    if (!row||!allNames.includes(row.name)||map.has(row.name)||!states.has(row.state)||!knownCodes.has(row.code)) throw Error('MONITOR_STATE_INVALID')
    map.set(row.name,{name:row.name,state:row.state,code:row.code})
  }
  return map
}
function transition(previous, rows) {
  const next=validateRows(rows), prior=previous===null?new Map():validateRows(previous)
  const events=[]
  for (const name of allNames) {
    const row=next.get(name), old=prior.get(name)
    if (row.state==='ok') {
      if(old&&old.state!=='ok') events.push({name,event:'recovered',state:row.state,code:row.code})
    } else if (!old||old.state==='ok') events.push({name,event:'opened',state:row.state,code:row.code})
    else if(old.state!==row.state||old.code!==row.code) events.push({name,event:'changed',state:row.state,code:row.code})
  }
  return {state:[...next.values()],events}
}
async function safeState(filename, rows, scope) {
  if(typeof scope!=='string'||! /^[a-f0-9]{64}$/.test(scope)) throw Error('MONITOR_SCOPE_INVALID')
  if(typeof filename!=='string'||!path.isAbsolute(filename)) throw Error('MONITOR_STATE_INVALID')
  const full=path.resolve(filename), parent=path.dirname(full)
  if(await fs.realpath(parent)!==parent) throw Error('MONITOR_STATE_INVALID')
  const lock=full+'.lock', temp=full+'.'+crypto.randomUUID()+'.tmp'
  let handle, tempCreated=false
  try {
    handle=await fs.open(lock,'wx',0o600)
    let previous=null
    try {
      const stat=await fs.lstat(full)
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384) throw Error('MONITOR_STATE_INVALID')
      const data=JSON.parse(await fs.readFile(full,'utf8'))
      if(data.version!==1||data.scope!==scope) throw Error('MONITOR_STATE_INVALID')
      previous=data.state
      validateRows(previous)
    } catch(e) { if(e.code!=='ENOENT') throw e }
    const result=transition(previous,rows)
    const file=await fs.open(temp,'wx',0o600);tempCreated=true
    try { await file.writeFile(JSON.stringify({version:1,scope,state:result.state,events:result.events,checkedAt:new Date().toISOString()})+'\n');await file.sync() }
    finally { await file.close() }
    await fs.rename(temp,full);tempCreated=false
    return result.events
  } finally {
    if(tempCreated) await fs.unlink(temp).catch(()=>{})
    if(handle){await handle.close();await fs.unlink(lock)}
  }
}
function validateUri(uri,dbName) {
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(dbName||'')||['admin','config','local'].includes(dbName.toLowerCase())) throw Error()
  const parsed=new URL(uri)
  if(parsed.protocol!=='mongodb:'||parsed.hostname!=='127.0.0.1'||!parsed.port||!parsed.username||!parsed.password||
      decodeURIComponent(parsed.pathname.slice(1))!==dbName||parsed.hash||parsed.searchParams.get('authSource')!==dbName||
      [...parsed.searchParams.keys()].length!==1) throw Error()
}
async function main(args) {
  if(args.length===1&&args[0]==='--help'){console.log('Usage: MONITOR_MONGODB_URI=<approved loopback read-only URI> node monitor-queue.cjs PORT ABS_DISK_PATH DB_NAME ABS_STATE_FILE');return}
  let client
  try {
    if(args.length!==4||!/^\d+$/.test(args[0])||!path.isAbsolute(args[3])) throw Error()
    const uri=process.env.MONITOR_MONGODB_URI
    validateUri(uri,args[2])
    const health=await sample({port:Number(args[0]),diskPath:args[1]})
    const {MongoClient}=require('../../backend/node_modules/mongoose').mongo
    let queue
    try {
      client=new MongoClient(uri,{serverSelectionTimeoutMS:2000,connectTimeoutMS:2000,socketTimeoutMS:3000,maxPoolSize:2})
      await client.connect()
      queue=await queueSample(client.db(args[2]))
    } catch {queue=names.map(unknown)}
    const checks=[...health.checks,...queue]
    const scope=crypto.createHash('sha256').update(JSON.stringify([Number(args[0]),path.resolve(args[1]),args[2],new URL(uri).port])).digest('hex')
    const events=await safeState(args[3],checks,scope)
    const status=checks.some(x=>['critical','unknown'].includes(x.state))?'critical':checks.some(x=>x.state==='warning')?'warning':'ok'
    console.log(JSON.stringify({version:1,status,checks,events,deliveryConfigured:false,scope:'local-queue-sample'}))
    process.exitCode=status==='critical'?2:status==='warning'?1:0
  } catch {
    console.log(JSON.stringify({version:1,status:'critical',code:'MONITOR_CONFIG_OR_STATE_FAILED',deliveryConfigured:false}))
    process.exitCode=2
  } finally {if(client)await client.close().catch(()=>{})}
}
if(require.main===module)main(process.argv.slice(2))
module.exports={queueSample,transition,safeState,validateUri,names,allNames}
