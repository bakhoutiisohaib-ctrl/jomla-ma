'use strict'
// Offline capture is an operator tool, never called as a replacement for the
// independent expected reference by API startup. No repair or mutation.
const fs=require('node:fs/promises'),path=require('node:path'),{constants}=require('node:fs')
const {createHmac,createHash,timingSafeEqual}=require('node:crypto')
const {verifyRootPath}=require('./phoneStartupPermit')
const {COLLECTION:C}=require('./oidcAuthorizationFlow')
const {COLLECTION:H}=require('./oidcHandoff')
const {COLLECTION:A}=require('./oidcAbuseGuard')
const NAMES=Object.freeze(['suppliers','organizations','memberships','auditlogs',C,H,A])
const MAX_ROWS=10000,MAX_BYTES=64*1024*1024
const hash=/^[a-f0-9]{64}(?![\s\S])/,lineagePattern=/^[a-f0-9]{32}(?![\s\S])/
const fail=()=>Object.assign(Error('OIDC_STARTUP_REFERENCE_UNAVAILABLE'),{status:503})
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
// Bind the reviewed origin, providers, socket locations and key identities.
// No private key material or actual secret is serialized to the reference.
function oidcConfigDigest({origin,abuseKey,providers}){
 const fingerprint=k=>{if(!Buffer.isBuffer(k)||k.length!==32)throw fail();return createHash('sha256').update(k).digest('hex')}
 return createHash('sha256').update(JSON.stringify(['jomla-oidc-config-v1',origin,fingerprint(abuseKey),providers.map(p=>[p.provider,p.clientId,p.socketPath,fingerprint(p.ipcKey),fingerprint(p.cookieKey),fingerprint(p.handoffKey)]).sort((a,b)=>a[0].localeCompare(b[0]))])).digest('hex')
}
async function captureOidcReference(db,{key,lineage,quiescent}={}){
 if(!Buffer.isBuffer(key)||key.length!==32||typeof lineage!=='string'||!lineagePattern.test(lineage)||quiescent!==true)throw fail()
 const secret=Buffer.from(key)
 try{
  const meta=await db.listCollections({name:{$in:NAMES}},{nameOnly:false,maxTimeMS:5000}).toArray()
  if(meta.length!==NAMES.length||NAMES.some(n=>!meta.some(m=>m.name===n&&m.type==='collection')))throw fail()
  let total=0
  const digests={}
  for(const name of NAMES){
   const mac=createHmac('sha256',secret).update(JSON.stringify(['jomla-oidc-reference-v1',lineage,db.databaseName,name])+'\0')
   const cursor=db.collection(name).find({},{raw:true,promoteValues:false,readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}}).sort({_id:1}).limit(MAX_ROWS+1).batchSize(32)
   let rows=0
   try{for await(const raw of cursor){if(!Buffer.isBuffer(raw)||raw.length<5||++rows>MAX_ROWS||(total+=raw.length)>MAX_BYTES)throw fail();mac.update(raw)}}finally{await cursor.close()}
   const size=Buffer.alloc(8);size.writeBigUInt64BE(BigInt(rows));mac.update(size);digests[name]=mac.digest('hex')
  }
  return Object.freeze({version:1,lineage,digests:Object.freeze(digests)})
 }catch{throw fail()}finally{secret.fill(0)}
}
async function read(directory,name,maxBytes){
 const f=await fs.open(path.join(directory,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{const s=await f.stat();if(!s.isFile()||s.uid!==0||(s.mode&0o777)!==0o440||s.nlink!==1||s.size<1||s.size>maxBytes)throw fail()
  const bytes=await f.readFile();if(bytes.length!==s.size)throw fail();return bytes
 }finally{await f.close()}
}
async function requireOidcStartupReference({directory,db,permitId,configDigest}={}){
 let key
 try{
  if(process.platform!=='linux'||process.getuid()===0||typeof directory!=='string'||!path.isAbsolute(directory)||path.resolve(directory)!==directory||directory==='/'||typeof permitId!=='string'||!lineagePattern.test(permitId)||typeof configDigest!=='string'||!hash.test(configDigest))throw fail()
  await verifyRootPath(directory)
  key=await read(directory,'reference.key',32)
  if(key.length!==32)throw fail()
  const envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await read(directory,'reference.json',4096)))
  if(!exact(envelope,['version','permitId','database','configDigest','reference'])||envelope.version!==1||envelope.permitId!==permitId||envelope.database!==db?.databaseName||envelope.configDigest!==configDigest)throw fail()
  const r=envelope.reference
  if(!exact(r,['version','lineage','digests'])||r.version!==1||typeof r.lineage!=='string'||!lineagePattern.test(r.lineage)||!exact(r.digests,NAMES)||!NAMES.every(n=>typeof r.digests[n]==='string'&&hash.test(r.digests[n])))throw fail()
  const observed=await captureOidcReference(db,{key,lineage:r.lineage,quiescent:true})
  if(NAMES.some(n=>!timingSafeEqual(Buffer.from(r.digests[n],'hex'),Buffer.from(observed.digests[n],'hex'))))throw fail()
 }catch{throw fail()}finally{key?.fill(0)}
}
module.exports={oidcConfigDigest,captureOidcReference,requireOidcStartupReference,NAMES}
