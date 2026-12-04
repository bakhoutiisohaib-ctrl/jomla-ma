// Same-origin JavaScript callback adapter, not the Google form-post endpoint.
// Production mount is deliberately disabled. Enabled instances are pilot-only.
const express=require('express')
const rateLimit=require('express-rate-limit')
const {randomBytes,createHmac,timingSafeEqual}=require('node:crypto')
const {authenticate}=require('../middleware/auth')
const COOKIE='__Host-jomla-google'
const COOKIE_MS=600000
const HEADER='x-jomla-auth-intent'
const headerValue='google-v1'
const part=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(o,k))
const reply=(res,status,code)=>res.status(status).json({code})
const denied=()=>Object.assign(Error('GOOGLE_BROWSER_INVALID'),{status:403})
function createGoogleAuthRouter({enabled=false,origin,flow,cookieKey,clock=Date.now}={}){
 const router=express.Router()
 router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');res.set('Pragma','no-cache');res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');next()})
 if(enabled!==true){router.use((_req,res)=>reply(res,404,'GOOGLE_AUTH_DISABLED'));return router}
 let parsed
 try{parsed=new URL(origin)}catch{throw Error('GOOGLE_AUTH_CONFIG_INVALID')}
 if(parsed.protocol!=='https:'||parsed.origin!==origin||!Buffer.isBuffer(cookieKey)||cookieKey.length<32||
    typeof clock!=='function'||!flow||!['beginLogin','beginLink','completeLogin','completeLink'].every(k=>typeof flow[k]==='function'))
   throw Error('GOOGLE_AUTH_CONFIG_INVALID')
 const key=Buffer.from(cookieKey)
 const mac=(secret,t)=>createHmac('sha256',key).update('jomla-google-browser-v1:'+secret+':'+t).digest('base64url')
 const timestamp=()=>{const t=clock();if(!Number.isSafeInteger(t)||t<=0)throw Error('GOOGLE_AUTH_CLOCK_INVALID');return t}
 function browser(req,res,begin){
   const raw=req.headers.cookie||''
   if(typeof raw!=='string'||raw.length>8192)throw denied()
   const matches=raw.split(';').map(x=>x.trim()).filter(x=>x.split('=')[0]===COOKIE)
   if(matches.length>1)throw denied()
   let secret
   const t=timestamp()
   if(matches.length){
     const value=matches[0].slice(COOKIE.length+1),pieces=value.split('.')
     if(pieces.length!==3||!part.test(pieces[0])||! /^[0-9]{1,16}(?![\s\S])/.test(pieces[1])||!part.test(pieces[2]))throw denied()
     const [s,at,sig]=pieces,issued=Number(at)
     if(!Number.isSafeInteger(issued)||issued<=0||issued>t||t-issued>=COOKIE_MS||!timingSafeEqual(Buffer.from(sig),Buffer.from(mac(s,at))))throw denied()
     secret=s
   }else if(begin)secret=randomBytes(32).toString('base64url')
   else throw denied()
   if(begin)res.cookie(COOKIE,secret+'.'+t+'.'+mac(secret,String(t)),{maxAge:COOKIE_MS,secure:true,httpOnly:true,sameSite:'strict',path:'/'})
   return secret
 }
 router.use(rateLimit({windowMs:15*60*1000,max:30,standardHeaders:true,legacyHeaders:false,handler:(_req,res)=>reply(res,429,'GOOGLE_AUTH_RATE_LIMITED')}))
 router.use((req,res,next)=>{
   if(req.method!=='POST')return reply(res,405,'GOOGLE_METHOD_INVALID')
   if(!req.secure||req.get('origin')!==origin||req.get(HEADER)!==headerValue||
      (req.get('sec-fetch-site')&&req.get('sec-fetch-site')!=='same-origin'))return reply(res,403,'GOOGLE_REQUEST_FORBIDDEN')
   if(req.originalUrl.includes('?'))return reply(res,400,'GOOGLE_REQUEST_INVALID')
   if(!req.is('application/json'))return reply(res,415,'GOOGLE_CONTENT_TYPE_INVALID')
   next()
 })
 router.use(express.json({limit:'24kb',inflate:false,strict:true}))
 const session=req=>({id:String(req.account._id),tokenVersion:req.account.tokenVersion||0})
 const run=(keys,begin,link,action)=>async(req,res,next)=>{
   try{
     if(!exact(req.body,keys))return reply(res,400,'GOOGLE_REQUEST_INVALID')
     const secret=browser(req,res,begin)
     const result=await action(req.body,secret,link?session(req):undefined)
     return res.json(result)
   }catch(e){next(e instanceof Error?e:new Error('GOOGLE_AUTH_UNAVAILABLE'))}
 }
 router.post('/login/challenge',run([],true,false,(_b,s)=>flow.beginLogin(s)))
 router.post('/login/complete',run(['id','token'],false,false,(b,s)=>flow.completeLogin({id:b.id,token:b.token,browserSecret:s})))
 router.post('/link/challenge',authenticate,run([],true,true,(_b,s,a)=>flow.beginLink(s,a)))
 router.post('/link/complete',authenticate,run(['id','token','password'],false,true,(b,s,a)=>flow.completeLink({id:b.id,token:b.token,password:b.password,browserSecret:s,session:a})))
 router.use((_req,res)=>reply(res,404,'GOOGLE_ROUTE_NOT_FOUND'))
 // Never forward raw parser, provider, Mongo or password-bearing errors to the global logger.
 router.use((error,_req,res,next)=>{
   if(res.headersSent)return next(new Error('GOOGLE_AUTH_UNAVAILABLE'))
   if(error.type==='entity.too.large')return reply(res,413,'GOOGLE_REQUEST_TOO_LARGE')
   if(error.type==='encoding.unsupported'||error.type==='charset.unsupported')return reply(res,415,'GOOGLE_CONTENT_TYPE_INVALID')
   if(error.type==='entity.parse.failed'||error.type==='request.aborted'||error.type==='request.size.invalid')return reply(res,400,'GOOGLE_REQUEST_INVALID')
   const code=Number.isInteger(error.status)?{400:'GOOGLE_REQUEST_INVALID',401:'GOOGLE_AUTH_REJECTED',403:'GOOGLE_REQUEST_FORBIDDEN',409:'GOOGLE_LINK_CONFLICT',503:'GOOGLE_AUTH_UNAVAILABLE'}[error.status]:undefined
   return reply(res,code?error.status:503,code||'GOOGLE_AUTH_UNAVAILABLE')
 })
 return router
}
module.exports={COOKIE,COOKIE_MS,HEADER,headerValue,createGoogleAuthRouter}
