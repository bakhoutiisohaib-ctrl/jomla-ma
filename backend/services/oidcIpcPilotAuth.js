'use strict'
// Unmounted, Linux-only pilot assembly. No direct networking, provider secret,
// public capability or caller-supplied transport. Operator authorization and
// OS service acceptance remain separate operational prerequisites.
const mongoose=require('mongoose')
const {timingSafeEqual}=require('node:crypto')
const {createOidcIpcClient}=require('./oidcIpc')
const {createOidcAccountFlow}=require('./oidcAccountFlow')
const {createOidcAuthRouter}=require('../routes/oidcAuth')
const {inspectOidcReadiness}=require('./oidcReadiness')
const {consumeOidcStartupPermitReceipt}=require('./phoneStartupPermit')
const {oidcConfigDigest,requireOidcStartupReference}=require('./oidcStartupReference')
const {COLLECTION:CHALLENGES}=require('./oidcAuthorizationFlow')
const {COLLECTION:HANDOFFS}=require('./oidcHandoff')
const {COLLECTION:ABUSE}=require('./oidcAbuseGuard')
const fail=()=>Object.assign(Error('OIDC_IPC_PILOT_UNAVAILABLE'),{status:503})
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
async function createOidcIpcPilotRouters(options={}){
 try{
  if(process.platform!=='linux'||process.getuid()===0||!exact(options,['origin','abuseKey','providers','startupDirectory','referenceDirectory']))throw fail()
  const {origin,abuseKey,providers,startupDirectory,referenceDirectory}=options,url=new URL(origin)
  if(url.protocol!=='https:'||url.origin!==origin||!url.hostname.includes('.')||/^[0-9.]+$/.test(url.hostname)||!Array.isArray(providers)||providers.length<1||providers.length>2)throw fail()
  const db=mongoose.connection.db
  if(mongoose.connection.readyState!==1||!db)throw fail()
  const keys=[abuseKey],names=new Set(),sockets=new Set(),prepared=[]
  for(const p of providers){
   if(!exact(p,['provider','clientId','socketPath','ipcKey','cookieKey','handoffKey'])||!['apple','microsoft'].includes(p.provider)||names.has(p.provider)||sockets.has(p.socketPath))throw fail()
   names.add(p.provider);sockets.add(p.socketPath);keys.push(p.ipcKey,p.cookieKey,p.handoffKey)
   prepared.push({...p,ipc:createOidcIpcClient({provider:p.provider,socketPath:p.socketPath,key:p.ipcKey})})
  }
  if(!keys.every(k=>Buffer.isBuffer(k)&&k.length===32)||keys.some((k,i)=>keys.slice(0,i).some(other=>timingSafeEqual(k,other))))throw fail()
  if(startupDirectory===referenceDirectory)throw fail()
  // Freeze key/config inputs before asynchronous authorization.
  const stableAbuseKey=Buffer.from(abuseKey)
  const stableProviders=prepared.map(p=>({...p,ipcKey:Buffer.from(p.ipcKey),cookieKey:Buffer.from(p.cookieKey),handoffKey:Buffer.from(p.handoffKey)}))
  const configDigest=oidcConfigDigest({origin,abuseKey:stableAbuseKey,providers:stableProviders})
  const receipt=await consumeOidcStartupPermitReceipt({directory:startupDirectory})
  const clock=receipt.clock
  const check=()=>{if(mongoose.connection.readyState!==1||mongoose.connection.db!==db)throw fail();return clock()}
  check()
  await requireOidcStartupReference({directory:referenceDirectory,db,permitId:receipt.permitId,configDigest})
  if((await inspectOidcReadiness(db)).status!=='DATABASE_CHECK_PASS')throw fail()
  await receipt.assertFresh()
  check()
  const routers=Object.create(null)
  for(const p of stableProviders){
   const provider=p.provider
   const actual=createOidcAccountFlow({provider,clientId:p.clientId,...(provider==='microsoft'?{tenant:'common',microsoftCommon:true}:{}),redirectUri:origin+'/api/auth/oidc/'+provider+'/callback',brokerCredentials:true,collection:db.collection(CHALLENGES),resolveKey:p.ipc.resolveKey,exchange:p.ipc.exchange,clock:check})
   const flow=Object.freeze(Object.fromEntries(Object.entries(actual).map(([name,fn])=>[name,async(...args)=>{check();const result=await fn(...args);check();return result}])))
   routers[provider]=createOidcAuthRouter({enabled:true,provider,origin,flow,collection:db.collection(HANDOFFS),cookieKey:p.cookieKey,handoffKey:p.handoffKey,abuseCollection:db.collection(ABUSE),abuseKey:stableAbuseKey,clock:check})
  }
  return Object.freeze(routers)
 }catch{throw fail()}
}
module.exports={createOidcIpcPilotRouters}
