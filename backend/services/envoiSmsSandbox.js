'use strict'
// Sandbox only. Never mounted by the production server. No live key support.
const https=require('node:https'),{isIP}=require('node:net'),{randomUUID}=require('node:crypto')
const HOST='api.envoisms.ma',ENDPOINT='/v1/messages',LIMIT=8192,DEADLINE=2500
const unavailable=()=>Object.assign(Error('SMS_DELIVERY_UNAVAILABLE'),{code:'SMS_DELIVERY_UNAVAILABLE',status:503})
// Provider support confirmed both sandbox prefixes on 2026-12-01.
 // Local bounded character/length policy, not a claim of exhaustive provider grammar.
 const keyPattern=/^(?:env_test_[A-Za-z0-9_-]{8,256}|esms_test_ws_(?=[A-Za-z0-9_-]{8,256}(?![\s\S]))[A-Za-z0-9-]+_[A-Za-z0-9_-]+)(?![\s\S])/
const number=/^\+21260000000[1-5](?![\s\S])/
const codePattern=/^[0-9]{6}(?![\s\S])/
function validResponse(v,phone){
 return v&&typeof v==='object'&&!Array.isArray(v)&&typeof v.id==='string'&&/^msg_[A-Za-z0-9_-]{1,128}(?![\s\S])/.test(v.id)&&
 v.to===phone&&v.channel==='sms'&&v.cascade===false&&v.status==='queued'&&v.segments===1&&v.sandbox===true&&
 v.cost?.mad===0&&v.cost?.eur===0&&
 (v.warnings===undefined||(Array.isArray(v.warnings)&&v.warnings.length===0))
}
function createEnvoiSmsSandboxDelivery({apiKey,ip,requestImpl=https.request}={}){
 if(typeof apiKey!=='string'||!keyPattern.test(apiKey)||typeof ip!=='string'||isIP(ip)!==4||typeof requestImpl!=='function')throw unavailable()
 return async function send({phone,code,signal}={}){
   if(typeof phone!=='string'||!number.test(phone)||typeof code!=='string'||!codePattern.test(code)||!(signal instanceof AbortSignal)||signal.aborted)throw unavailable()
   const body=Buffer.from(JSON.stringify({to:phone,message:'Code de verification: '+code+'. Ne le partagez pas.',channel:'sms',cascade:false}))
   const combined=AbortSignal.any([signal,AbortSignal.timeout(DEADLINE)])
   return new Promise((resolve,reject)=>{
     let req,res,done=false
     function finish(ok){
       if(done)return
       done=true;combined.removeEventListener('abort',abort)
       if(!ok){res?.destroy();req?.destroy();reject(unavailable())}else resolve({accepted:true})
     }
     const abort=()=>finish(false)
     combined.addEventListener('abort',abort,{once:true})
     if(combined.aborted)return abort()
     try{
       req=requestImpl({protocol:'https:',hostname:HOST,port:443,path:ENDPOINT,method:'POST',
         servername:HOST,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false,family:4,autoSelectFamily:false,
         lookup(host,opts,cb){if(host!==HOST)return cb(unavailable());if(opts.all)return cb(null,[{address:ip,family:4}]);cb(null,ip,4)},
         signal:combined,headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Accept':'application/json',
           'Content-Length':body.length,'Idempotency-Key':randomUUID()}},response=>{
         res=response
         if(done){res.destroy();return}
         if(res.statusCode!==202||!/^application\/json(?:\s*;|$)/i.test(res.headers['content-type']||'')||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){finish(false);return}
         let size=0;const chunks=[]
         res.on('error',abort);res.on('aborted',abort);res.on('close',()=>{if(!res.complete)abort()})
         res.on('data',b=>{size+=b.length;if(size>LIMIT){abort();return}chunks.push(b)})
         res.on('end',()=>{try{finish(!combined.aborted&&res.complete&&validResponse(JSON.parse(Buffer.concat(chunks).toString('utf8')),phone))}catch{abort()}})
       })
       req.on('error',abort);req.on('close',()=>{if(!done)abort()})
       if(done){req.destroy();return}req.end(body)
     }catch{abort()}
   })
 }
}
module.exports={createEnvoiSmsSandboxDelivery}
