'use strict'
// Read only an operator-provisioned independent reference. Never capture a
// replacement reference from the database being opened.
const fs=require('node:fs/promises'),path=require('node:path'),{constants}=require('node:fs')
const {inspectRestoredReference}=require('./phoneRestoreReference')
const {verifyRootPath}=require('./phoneStartupPermit')
const unavailable=()=>Object.assign(Error('PHONE_STARTUP_REFERENCE_UNAVAILABLE'),{status:503})
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
async function read(directory,name,maxBytes){
 const f=await fs.open(path.join(directory,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{
  const s=await f.stat()
  if(!s.isFile()||s.uid!==0||(s.mode&0o777)!==0o440||s.nlink!==1||s.size<1||s.size>maxBytes)throw unavailable()
  const bytes=await f.readFile()
  if(bytes.length!==s.size)throw unavailable()
  return bytes
 }finally{await f.close()}
}
async function requireStartupReference({directory,db,permitId}={}){
 let key
 try{
  if(process.platform!=='linux'||process.getuid()===0||typeof directory!=='string'||!path.isAbsolute(directory)||path.resolve(directory)!==directory||directory==='/')throw unavailable()
  await verifyRootPath(directory)
  key=await read(directory,'reference.key',32)
  if(key.length!==32)throw unavailable()
  const envelope=JSON.parse((await read(directory,'reference.json',4096)).toString('utf8'))
  if(!exact(envelope,['version','permitId','database','reference'])||envelope.version!==1||envelope.permitId!==permitId||envelope.database!==db?.databaseName)throw unavailable()
  const result=await inspectRestoredReference(db,{key,lineage:envelope.reference?.lineage,quiescent:true,reference:envelope.reference})
  if(result.status!=='REFERENCE_MATCH')throw unavailable()
 }catch{throw unavailable()}finally{key?.fill(0)}
}
module.exports={requireStartupReference}
