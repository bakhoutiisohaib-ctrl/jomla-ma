'use strict'
// Unwired Linux pilot protocol: one authenticated encrypted SMS request per socket.
// No provider SDK, arbitrary URL, automatic retry, or delivery receipt claim.
const net=require('node:net'),path=require('node:path'),fs=require('node:fs/promises')
const {randomBytes,createHmac,timingSafeEqual,createCipheriv,createDecipheriv}=require('node:crypto')
const DEADLINE=3500,MAX=512,MAX_CONNECTIONS=16,MAX_DELIVERIES=4
const token=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const phonePattern=/^\+212[67][0-9]{8}(?![\s\S])/
const codePattern=/^[0-9]{6}(?![\s\S])/
const unavailable=()=>Object.assign(Error('SMS_DELIVERY_UNAVAILABLE'),{code:'SMS_DELIVERY_UNAVAILABLE',status:503})
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const valid=(phone,code)=>typeof phone==='string'&&phonePattern.test(phone)&&typeof code==='string'&&codePattern.test(code)
const nonce=()=>randomBytes(32).toString('base64url')
const mac=(key,...v)=>createHmac('sha256',key).update(JSON.stringify(['jomla-sms-ipc-v1',...v])).digest()
const sign=(key,...v)=>mac(key,...v).toString('base64url')
const matches=(value,key,...v)=>typeof value==='string'&&token.test(value)&&timingSafeEqual(Buffer.from(value),Buffer.from(sign(key,...v)))
function config(socketPath,key){
 if(process.platform!=='linux'||typeof socketPath!=='string'||!path.isAbsolute(socketPath)||path.resolve(socketPath)!==socketPath||Buffer.byteLength(socketPath)>100||socketPath.includes('\0')||!Buffer.isBuffer(key)||key.length!==32)throw unavailable()
 return Buffer.from(key)
}
function encrypt(key,c,s,phone,code){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',mac(key,'encryption',c,s),iv)
 cipher.setAAD(Buffer.from(JSON.stringify([c,s])))
 const data=Buffer.concat([cipher.update(JSON.stringify({phone,code}),'utf8'),cipher.final()])
 return {iv:iv.toString('hex'),data:data.toString('hex'),tag:cipher.getAuthTag().toString('hex')}
}
function decrypt(key,c,s,v){
 if(!exact(v,['iv','data','tag'])||typeof v.iv!=='string'||!/^[a-f0-9]{24}(?![\s\S])/.test(v.iv)||typeof v.tag!=='string'||!/^[a-f0-9]{32}(?![\s\S])/.test(v.tag)||typeof v.data!=='string'||!/^(?:[a-f0-9]{2}){1,128}(?![\s\S])/.test(v.data))throw unavailable()
 const cipher=createDecipheriv('aes-256-gcm',mac(key,'encryption',c,s),Buffer.from(v.iv,'hex'))
 cipher.setAAD(Buffer.from(JSON.stringify([c,s])));cipher.setAuthTag(Buffer.from(v.tag,'hex'))
 const decoded=JSON.parse(Buffer.concat([cipher.update(Buffer.from(v.data,'hex')),cipher.final()]).toString('utf8'))
 if(!exact(decoded,['phone','code'])||!valid(decoded.phone,decoded.code))throw unavailable()
 return decoded
}
function createSmsIpcBroker({socketPath,key,deliver}={}){
 const secret=config(socketPath,key)
 if(typeof deliver!=='function')throw unavailable()
 let inFlight=0,started=false,closed=false
 const sockets=new Set()
 const server=net.createServer({allowHalfOpen:true},socket=>{
   if(sockets.size>=MAX_CONNECTIONS||closed){socket.destroy();return}
   sockets.add(socket)
   let stage=0,buf=Buffer.alloc(0),c,s
   const ctrl=new AbortController(),timer=setTimeout(()=>socket.destroy(),DEADLINE)
   socket.on('error',()=>{})
   socket.once('close',()=>{clearTimeout(timer);ctrl.abort();sockets.delete(socket)})
   socket.on('data',chunk=>{
     if(buf.length+chunk.length>MAX){socket.destroy();return}
     buf=Buffer.concat([buf,chunk])
     if(stage!==0)return
     const end=buf.indexOf(10)
     if(end<0)return
     try{
       if(end!==buf.length-1)throw unavailable()
       const v=JSON.parse(buf.subarray(0,end).toString('utf8'))
       if(!exact(v,['client'])||typeof v.client!=='string'||!token.test(v.client))throw unavailable()
       c=v.client;s=nonce();buf=Buffer.alloc(0);stage=1
       socket.write(JSON.stringify({server:s,mac:sign(secret,'hello',c,s)})+'\n')
     }catch{socket.destroy()}
   })
   socket.once('end',async()=>{
     if(stage!==1||socket.destroyed||inFlight>=MAX_DELIVERIES){socket.destroy();return}
     stage=2
     try{
       const {phone,code}=decrypt(secret,c,s,JSON.parse(buf.toString('utf8')));buf=Buffer.alloc(0)
       if(ctrl.signal.aborted||socket.destroyed)throw unavailable()
       inFlight++
       try{
         const result=await deliver({phone,code,signal:ctrl.signal})
         if(result?.accepted!==true||ctrl.signal.aborted||socket.destroyed)throw unavailable()
         socket.end(JSON.stringify({accepted:true,mac:sign(secret,'accepted',c,s)}))
       }finally{inFlight--}
     }catch{socket.destroy()}
   })
 })
 async function start(){
   if(started||closed)throw unavailable()
   started=true
   try{
     const dir=path.dirname(socketPath),st=await fs.lstat(dir)
     if(!st.isDirectory()||await fs.realpath(dir)!==dir||st.uid!==process.getuid()||(st.mode&0o027)!==0)throw unavailable()
     // No unlink of stale paths; use a fresh protected directory.
     await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(socketPath,()=>{server.removeListener('error',reject);resolve()})})
     await fs.chmod(socketPath,0o660)
   }catch{await close();throw unavailable()}
 }
 async function close(){
   closed=true
   for(const socket of sockets)socket.destroy()
   if(server.listening)await new Promise(r=>server.close(r))
 }
 return Object.freeze({start,close})
}
function createSmsIpcDelivery({socketPath,key}={}){
 const secret=config(socketPath,key)
 return async function send({phone,code,signal}={}){
   if(!valid(phone,code)||!(signal instanceof AbortSignal)||signal.aborted)throw unavailable()
   return new Promise((resolve,reject)=>{
     const c=nonce(),socket=net.createConnection({path:socketPath})
     let stage=0,buf=Buffer.alloc(0),s,settled=false
     const timer=setTimeout(()=>finish(false),DEADLINE)
     const abort=()=>finish(false)
     function finish(ok){
       if(settled)return
       settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);socket.destroy()
       ok?resolve({accepted:true}):reject(unavailable())
     }
     signal.addEventListener('abort',abort,{once:true})
     if(signal.aborted)return finish(false)
     socket.on('error',abort)
     socket.once('close',abort)
     socket.once('connect',()=>{if(!settled)socket.write(JSON.stringify({client:c})+'\n')})
     socket.on('data',chunk=>{
       if(settled)return
       if(buf.length+chunk.length>MAX)return finish(false)
       buf=Buffer.concat([buf,chunk])
       if(stage!==0)return
       const end=buf.indexOf(10)
       if(end<0)return
       try{
         if(end!==buf.length-1)throw unavailable()
         const v=JSON.parse(buf.subarray(0,end).toString('utf8'))
         if(!exact(v,['server','mac'])||typeof v.server!=='string'||!token.test(v.server)||!matches(v.mac,secret,'hello',c,v.server))throw unavailable()
         s=v.server;stage=1;buf=Buffer.alloc(0)
         socket.end(JSON.stringify(encrypt(secret,c,s,phone,code)))
       }catch{finish(false)}
     })
     socket.once('end',()=>{
       try{
         const v=JSON.parse(buf.toString('utf8'))
         finish(stage===1&&exact(v,['accepted','mac'])&&v.accepted===true&&matches(v.mac,secret,'accepted',c,s)&&!signal.aborted)
       }catch{finish(false)}
     })
   })
 }
}
module.exports={createSmsIpcBroker,createSmsIpcDelivery}
