'use strict'
// Read-only offline comparison; NOT a permit issuer. Caller must hold a fresh,
// independently protected reference and confirm all writers are quiescent.
const {createHmac,timingSafeEqual}=require('node:crypto')
const {COLLECTION:C}=require('./phoneChallenges')
const {COLLECTION:A}=require('./phoneAbuseGuard')
const {COLLECTION:B}=require('./smsBudget')
const NAMES=Object.freeze(['suppliers','organizations','memberships','auditlogs',C,A,B])
const MAX_ROWS=10000,MAX_BYTES=64*1024*1024
const pattern=/^[a-f0-9]{64}(?![\s\S])/
const lineagePattern=/^[a-f0-9]{32}(?![\s\S])/
const unavailable=()=>Object.assign(Error('RESTORE_REFERENCE_UNAVAILABLE'),{status:503})
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const valid=(key,lineage,quiescent)=>Buffer.isBuffer(key)&&key.length===32&&typeof lineage==='string'&&lineagePattern.test(lineage)&&quiescent===true
async function captureRestoreReference(db,{key,lineage,quiescent}={}){
 if(!valid(key,lineage,quiescent))throw unavailable()
 const secret=Buffer.from(key)
 try{
  const metadata=await db.listCollections({name:{$in:NAMES}},{nameOnly:false,maxTimeMS:5000}).toArray()
  if(metadata.length!==NAMES.length||NAMES.some(n=>!metadata.some(m=>m.name===n&&m.type==='collection')))throw unavailable()
  let total=0
  const digests={}
  for(const name of NAMES){
   const mac=createHmac('sha256',secret).update('jomla-restore-reference-v1\0'+lineage+'\0'+name+'\0')
   const cursor=db.collection(name).find({},{raw:true,promoteValues:false,readPreference:'primary',maxTimeMS:5000,collation:{locale:'simple'}}).sort({_id:1}).limit(MAX_ROWS+1).batchSize(32)
   let rows=0
   try{
    for await(const raw of cursor){
     if(!Buffer.isBuffer(raw)||raw.length<5||++rows>MAX_ROWS||(total+=raw.length)>MAX_BYTES)throw unavailable()
     mac.update(raw)
    }
   }finally{await cursor.close()}
   const size=Buffer.alloc(8);size.writeBigUInt64BE(BigInt(rows));mac.update(size)
   digests[name]=mac.digest('hex')
  }
  return Object.freeze({version:1,lineage,digests:Object.freeze(digests)})
 }catch{throw unavailable()}finally{secret.fill(0)}
}
async function inspectRestoredReference(db,{key,lineage,quiescent,reference}={}){
 const blocked=code=>({status:'BLOCKED',blockers:[code],changed:[]})
 if(!valid(key,lineage,quiescent)||!exact(reference,['version','lineage','digests'])||reference.version!==1||reference.lineage!==lineage||!exact(reference.digests,NAMES)||!NAMES.every(n=>typeof reference.digests[n]==='string'&&pattern.test(reference.digests[n])))return blocked('TRUSTED_REFERENCE_REQUIRED')
 try{
  const expected=Object.fromEntries(NAMES.map(n=>[n,Buffer.from(reference.digests[n],'hex')]))
  const observed=await captureRestoreReference(db,{key,lineage,quiescent})
  const changed=NAMES.filter(n=>!timingSafeEqual(expected[n],Buffer.from(observed.digests[n],'hex')))
  return {status:changed.length?'BLOCKED':'REFERENCE_MATCH',blockers:changed.length?['RESTORED_STATE_DIFFERS']:[],changed}
 }catch{return blocked('INSPECTION_UNAVAILABLE')}
}
module.exports={captureRestoreReference,inspectRestoredReference,NAMES}
