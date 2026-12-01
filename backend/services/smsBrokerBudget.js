'use strict'
// Closed-pilot local spending fence; operator provisions a fixed root-owned cap
// and persistent private ledger. Never creates/resets/deletes the ledger.
const fs=require('node:fs/promises'),path=require('node:path')
const {constants}=require('node:fs')
const unavailable=()=>Object.assign(Error('SMS_DELIVERY_UNAVAILABLE'),{code:'SMS_DELIVERY_UNAVAILABLE',status:503})
function createSmsBrokerBudget({directory,deliver}={}){
 if(process.platform!=='linux'||typeof directory!=='string'||!path.isAbsolute(directory)||path.resolve(directory)!==directory||typeof deliver!=='function')throw unavailable()
 const parent=path.dirname(directory)
 async function reserve(){
   const p=await fs.lstat(parent),d=await fs.lstat(directory)
   if(!p.isDirectory()||p.uid!==0||(p.mode&0o022)||!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o777)!==0o700||await fs.realpath(directory)!==directory)throw unavailable()
   const manifest=await fs.open(path.join(parent,'cap'),constants.O_RDONLY|constants.O_NOFOLLOW)
   let cap
   try{
     const st=await manifest.stat()
     if(!st.isFile()||st.uid!==0||(st.mode&0o222)||st.size>5)throw unavailable()
     const raw=await manifest.readFile('utf8')
     if(!/^[1-9][0-9]{0,3}\n(?![\s\S])/.test(raw))throw unavailable()
     cap=Number(raw);if(cap>1000)throw unavailable()
   }finally{await manifest.close()}
   const names=await fs.readdir(directory,{withFileTypes:true})
   if(names.some(e=>!e.isFile()||!/^slot-[0-9]{4}(?![\s\S])/.test(e.name)||Number(e.name.slice(5))<1||Number(e.name.slice(5))>cap))throw unavailable()
   for(let i=1;i<=cap;i++){
     let f
     try{f=await fs.open(path.join(directory,'slot-'+String(i).padStart(4,'0')),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600)}
     catch(e){if(e.code==='EEXIST')continue;throw e}
     // Empty exclusive slot is itself the irreversible reservation.
     try{await f.sync()}finally{await f.close()}
     const dir=await fs.open(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW)
     try{await dir.sync()}finally{await dir.close()}
     return
   }
   throw unavailable()
 }
 return async function send({phone,code,signal}={}){
   if(typeof phone!=='string'||!/^\+212[67][0-9]{8}(?![\s\S])/.test(phone)||typeof code!=='string'||!/^[0-9]{6}(?![\s\S])/.test(code)||!(signal instanceof AbortSignal)||signal.aborted)throw unavailable()
   try{
     await reserve()
     if(signal.aborted)throw unavailable()
     const result=await deliver({phone,code,signal})
     if(signal.aborted||result?.accepted!==true)throw unavailable()
     return {accepted:true}
   }catch{throw unavailable()}
 }
}
module.exports={createSmsBrokerBudget}
