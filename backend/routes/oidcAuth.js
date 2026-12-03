// Candidate only: mount before any request loggers/parsers, after trusted TLS
// configuration. Real browser, proxy logging and provider acceptance pending.
const express=require('express'),rateLimit=require('express-rate-limit')
const {randomBytes,createHmac,timingSafeEqual}=require('node:crypto')
const {authenticate}=require('../middleware/auth')
const {createOidcHandoff,TTL_MS}=require('../services/oidcHandoff')
const {createOidcAbuseGuard}=require('../services/oidcAbuseGuard')
const part=/^[A-Za-z0-9_-]{43}(?![\s\S])/
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
const reply=(res,status,code)=>res.status(status).json({code})
const fail=(status=403)=>Object.assign(Error('OIDC_HTTP_REJECTED'),{status})
function parseForm(raw){
 if(typeof raw!=='string'||!raw.length||Buffer.byteLength(raw)>8192)throw fail(400)
 const out=Object.create(null)
 for(const pair of raw.split('&')){
  const i=pair.indexOf('=')
  if(i<=0)throw fail(400)
  let k,v
  try{k=decodeURIComponent(pair.slice(0,i).replace(/\+/g,' '));v=decodeURIComponent(pair.slice(i+1).replace(/\+/g,' '))}catch{throw fail(400)}
  if(!/^[a-z_]{1,32}$/.test(k)||Object.hasOwn(out,k)||/[\x00-\x1f\x7f]/.test(v))throw fail(400)
  out[k]=v
 }
 return out
}
function createOidcAuthRouter({enabled=false,provider,origin,flow,collection,cookieKey,handoffKey,abuseCollection,abuseKey,clock=Date.now}={}){
 const router=express.Router()
 router.use((_req,res,next)=>{res.set({'Cache-Control':'private, no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'X-Frame-Options':'DENY'});next()})
 if(enabled!==true){router.use((_req,res)=>reply(res,404,'OIDC_AUTH_DISABLED'));return router}
 let url
 try{url=new URL(origin)}catch{throw fail(503)}
 if(url.protocol!=='https:'||url.origin!==origin||!['apple','microsoft'].includes(provider)||!Buffer.isBuffer(cookieKey)||cookieKey.length!==32||!Buffer.isBuffer(handoffKey)||handoffKey.length!==32||timingSafeEqual(cookieKey,handoffKey)||!flow||!['beginLogin','beginLink','completeLogin','completeLink'].every(k=>typeof flow[k]==='function'))throw fail(503)
 if(!Buffer.isBuffer(abuseKey)||abuseKey.length!==32||timingSafeEqual(abuseKey,cookieKey)||timingSafeEqual(abuseKey,handoffKey))throw fail(503)
 const guard=createOidcAbuseGuard({collection:abuseCollection,key:abuseKey,clock})
 const key=Buffer.from(cookieKey),store=createOidcHandoff({provider,collection,key:handoffKey,clock})
 const prefix='__Host-jomla-'+provider+'-',first=prefix+'browser',returned=prefix+'return',handoff=prefix+'handoff'
 const callbackPath='/api/auth/oidc/'+provider+'/callback',finishPath='/auth/oidc/complete'
 const attrs={secure:true,httpOnly:true,path:'/'}
 const returnSite=provider==='apple'?'none':'lax'
 const mac=(name,secret,t)=>createHmac('sha256',key).update(JSON.stringify(['jomla-oidc-browser-v1',provider,origin,name,secret,t])).digest('base64url')
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<=0)throw fail(503);return t}
 function readCookie(req,name){
  const raw=req.headers.cookie||''
  if(typeof raw!=='string'||raw.length>8192)throw fail()
  const matches=raw.split(';').map(x=>x.trim()).filter(x=>x.split('=')[0]===name)
  if(matches.length!==1)throw fail()
  const [s,t,sig,...rest]=matches[0].slice(name.length+1).split('.')
  if(rest.length||!part.test(s||'')||!part.test(sig||'')||!/^[0-9]{1,16}$/.test(t||''))throw fail()
  const issued=Number(t),time=now()
  if(!Number.isSafeInteger(issued)||issued<=0||issued>time||time-issued>=TTL_MS||!timingSafeEqual(Buffer.from(sig),Buffer.from(mac(name,s,t))))throw fail()
  return s
 }
 function set(res,name,s,sameSite){const t=String(now());res.cookie(name,s+'.'+t+'.'+mac(name,s,t),{...attrs,sameSite,maxAge:TTL_MS})}
 function clear(res,name,sameSite){res.clearCookie(name,{...attrs,sameSite})}
 function session(req){const a=req.account;if(!a||!['buyer','supplier'].includes(a.role))throw fail();return {id:String(a._id),tokenVersion:a.tokenVersion===undefined?0:a.tokenVersion}}
 const limiter=rateLimit({windowMs:15*60*1000,max:30,standardHeaders:true,legacyHeaders:false,handler:(_req,res)=>reply(res,429,'OIDC_RATE_LIMITED')})
 router.use(limiter)
 router.use((req,res,next)=>{if(!req.secure||req.get('host')!==url.host)return reply(res,403,'OIDC_REQUEST_FORBIDDEN');next()})
 const wrap=fn=>async(req,res,next)=>{try{await fn(req,res,next)}catch(e){next(e instanceof Error?e:fail(503))}}
 const budget=action=>wrap(async(req,_res,next)=>{
  if(action==='begin'&&!exact(req.body,[]))throw fail(400)
  if(action==='complete'){readCookie(req,first);readCookie(req,handoff)}
  await guard({action,ip:req.ip});next()
 })
 // Callback accepts only the provider's configured response mode. Never trust
 // account/session context or issue a login token here.
 router.all('/callback',(req,res,next)=>{
  if(req.method!==(provider==='apple'?'POST':'GET'))return reply(res,405,'OIDC_METHOD_INVALID')
  if(provider==='apple'&&(req.originalUrl.includes('?')||!req.is('application/x-www-form-urlencoded')))return reply(res,400,'OIDC_REQUEST_INVALID')
  if(provider==='microsoft'&&(req.get('content-length')&&req.get('content-length')!=='0'||req.get('transfer-encoding')))return reply(res,400,'OIDC_REQUEST_INVALID')
  next()
 },express.text({type:'application/x-www-form-urlencoded',limit:'8kb',inflate:false}),wrap(async(req,res)=>{
  const fields=parseForm(provider==='apple'?req.body:req.originalUrl.slice(req.originalUrl.indexOf('?')+1))
  const keys=Object.keys(fields)
  if(!part.test(fields.state||''))throw fail(400)
  const cancel=Object.hasOwn(fields,'error')
  const allowed=cancel?['state','error',...(provider==='microsoft'?['error_description','error_codes','timestamp','trace_id','correlation_id','error_uri','suberror']:[])]:['state','code',...(provider==='microsoft'?['session_state']:[])]
  if(keys.some(k=>!allowed.includes(k))||(cancel?!fields.error:!fields.code))throw fail(400)
  const browser=readCookie(req,returned)
  await guard({action:'callback',ip:req.ip})
  await store.receive({state:fields.state,browser,code:fields.code,cancel})
  clear(res,returned,returnSite)
  if(cancel)clear(res,handoff,'strict')
  else set(res,handoff,fields.state,'strict')
  res.redirect(303,finishPath)
 }))
 router.use((req,res,next)=>{
  if(req.method!=='POST')return reply(res,405,'OIDC_METHOD_INVALID')
  if(req.get('origin')!==origin||req.get('x-jomla-auth-intent')!=='oidc-v1'||(req.get('sec-fetch-site')&&req.get('sec-fetch-site')!=='same-origin'))return reply(res,403,'OIDC_REQUEST_FORBIDDEN')
  if(req.originalUrl.includes('?')||!req.is('application/json'))return reply(res,400,'OIDC_REQUEST_INVALID')
  next()
 })
 router.use(express.json({limit:'2kb',inflate:false,strict:true}))
 for(const intent of ['login','link']){
  const middleware=intent==='link'?[authenticate]:[]
  router.post('/'+intent+'/begin',budget('begin'),...middleware,wrap(async(req,res)=>{
   if(!exact(req.body,[]))throw fail(400)
   const browser=randomBytes(32).toString('base64url')
   const result=await (intent==='link'?flow.beginLink(browser,session(req)):flow.beginLogin(browser))
   const auth=new URL(result.authorizationUrl)
   const target=provider==='apple'?/^https:\/\/appleid\.apple\.com\/auth\/authorize$/:/^https:\/\/login\.microsoftonline\.com\/(?:common|[a-f0-9-]{36})\/oauth2\/v2\.0\/authorize$/
   const state=auth.searchParams.get('state')
   if(!target.test(auth.origin+auth.pathname)||auth.username||auth.password||auth.hash||auth.searchParams.getAll('state').length!==1||!part.test(state||'')||auth.searchParams.get('redirect_uri')!==origin+callbackPath)throw fail(503)
   await store.begin({state,browser,intent,expiresAt:result.expiresAt})
   set(res,first,browser,'strict');set(res,returned,browser,returnSite);clear(res,handoff,'strict')
   res.json(result)
  }))
  router.post('/'+intent+'/complete',budget('complete'),...middleware,wrap(async(req,res)=>{
   if(!exact(req.body,intent==='link'?['password']:[]))throw fail(400)
   if(intent==='link'&&(typeof req.body.password!=='string'||!req.body.password||Buffer.byteLength(req.body.password)>72))throw fail(400)
   const browser=readCookie(req,first),state=readCookie(req,handoff)
   const account=intent==='link'?session(req):undefined
   const code=await store.consume({state,browser,intent})
   clear(res,handoff,'strict');clear(res,first,'strict')
   const result=await (intent==='link'?flow.completeLink({state,code,browserSecret:browser,session:account,password:req.body.password}):flow.completeLogin({state,code,browserSecret:browser}))
   res.json(result)
  }))
 }
 router.use((_req,res)=>reply(res,404,'OIDC_ROUTE_NOT_FOUND'))
 router.use((e,_req,res,next)=>{
  if(res.headersSent)return next(fail(503))
  const status=e.type==='entity.too.large'?413:['encoding.unsupported','charset.unsupported'].includes(e.type)?415:['entity.parse.failed','request.aborted','request.size.invalid'].includes(e.type)?400:[400,401,403,409,429,503].includes(e.status)?e.status:503
  reply(res,status,status===503?'OIDC_AUTH_UNAVAILABLE':status===429?'OIDC_RATE_LIMITED':'OIDC_AUTH_REJECTED')
 })
 return router
}
module.exports={createOidcAuthRouter}
