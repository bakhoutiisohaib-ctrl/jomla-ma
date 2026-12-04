'use strict'
// Isolated Linux acceptance fixture. No live provider or original database.
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {generateKeyPairSync,randomBytes,createHash}=require('node:crypto')
const {execFileSync}=require('node:child_process')
if(process.platform!=='linux'||process.getuid()===0||!process.env.MONGOMS_SYSTEM_BINARY)throw Error('Requires non-root Linux and explicit local disposable Mongo binary')
process.env.NODE_ENV='test'
process.env.JWT_SECRET='synthetic-only-local-oidc-ipc-pilot'
process.env.MONGODB_URI='mongodb://127.0.0.1:1/disabled_original_connection'
const mongoose=require('mongoose'),express=require('express'),request=require('supertest'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken')
const {MongoMemoryServer}=require('mongodb-memory-server')
const Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const {generateToken,authenticate}=require('../middleware/auth')
const {INDEXES}=require('../services/oidcAccountFlow')
const {createOidcIpcPilotRouters}=require('../services/oidcIpcPilotAuth')
const {createOidcCredentialBrokerTransport}=require('../services/oidcCredentialBroker')
const {createOidcIpcBroker,createOidcIpcClient}=require('../services/oidcIpc')
const {inspectOidcReadiness}=require('../services/oidcReadiness')
const {captureOidcReference,oidcConfigDigest}=require('../services/oidcStartupReference')
const origin='https://jomla.example.test',host='jomla.example.test',tenant='9188040d-6c67-4c5b-b112-36a304b66dad'
const ids={apple:'ma.synthetic.jomla.web',microsoft:'22222222-2222-2222-2222-222222222222'}
const password='Synthetic-fixture-password!'
const rand=()=>randomBytes(32)
const prefix=p=>'/api/auth/oidc/'+p
const cookie=(r,suffix)=>(r.headers['set-cookie']||[]).map(x=>x.split(';')[0]).find(x=>x.split('=')[0].endsWith('-'+suffix)&&x.split('=')[1])
function response(url,data){const r=new Response(JSON.stringify(data),{headers:{'content-type':'application/json','cache-control':'max-age=60'}});Object.defineProperty(r,'url',{value:url});return r}
test('actual Linux Unix IPC and Mongo pilot assembly with synthetic providers',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'oipa-')),brokers=[],mongo=await MongoMemoryServer.create({binary:{systemBinary:process.env.MONGOMS_SYSTEM_BINARY},instance:{dbName:'jomla_oidc_ipc_pilot_isolated',ip:'127.0.0.1',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 t.after(async()=>{for(const b of brokers)await b.close();await mongoose.disconnect();await mongo.stop();await fs.rm(dir,{recursive:true,force:true})})
 await mongoose.connect(mongo.getUri(),{autoIndex:false,dbName:'jomla_oidc_ipc_pilot_isolated'})
 const db=mongoose.connection.db
 a.equal(db.databaseName,'jomla_oidc_ipc_pilot_isolated')
 const configs=['apple','microsoft'].map(provider=>({provider,clientId:ids[provider],socketPath:path.join(dir,provider),ipcKey:rand(),cookieKey:rand(),handoffKey:rand()}))
 // Root provisioning is confined to a fresh operator-owned disposable directory.
 const sudo=(...args)=>execFileSync('sudo',['-n',...args],{encoding:'utf8'}).trim()
 const root=sudo('mktemp','-d','/opt/jomla-oidc-startup-lab-XXXXXXXX')
 a.match(root,/^\/opt\/jomla-oidc-startup-lab-[A-Za-z0-9]+$/)
 t.after(()=>{sudo('rm','-r','--',root)})
 sudo('chmod','755',root)
 const startupDirectory=path.join(root,'startup'),referenceDirectory=path.join(root,'reference')
 for(const d of [startupDirectory,referenceDirectory])sudo('install','-d','-o','root','-g','root','-m','755',d)
 sudo('install','-d','-o',String(process.getuid()),'-g',String(process.getgid()),'-m','700',path.join(startupDirectory,'used'))
 const opts={origin,abuseKey:rand(),providers:configs,startupDirectory,referenceDirectory}
 async function install(directory,name,bytes,mode='440'){
  const local=path.join(dir,'provision-'+name)
  await fs.writeFile(local,bytes,{mode:0o600})
  try{sudo('install','-o','root','-g',String(process.getgid()),'-m',mode,local,path.join(directory,name))}finally{await fs.unlink(local)}
 }
 const refKey=rand(),lineage=rand().toString('hex').slice(0,32)
 let expected
 async function authorize({domain='oidc-startup-v1',reference=expected,configDigest=oidcConfigDigest(opts),permitBinding=true,referenceMode='440'}={}){
  const id=rand().toString('hex').slice(0,32),boot=(await fs.readFile('/proc/sys/kernel/random/boot_id','utf8')).trim()
  const uptime=Math.round(Number((await fs.readFile('/proc/uptime','utf8')).split(' ')[0])*1000),wall=Date.now()
  await install(startupDirectory,'permit',[domain,id,boot,wall,uptime,''].join('\n'),'444')
  if(reference){
   await install(referenceDirectory,'reference.key',refKey)
   await install(referenceDirectory,'reference.json',JSON.stringify({version:1,permitId:permitBinding?id:'0'.repeat(32),database:db.databaseName,configDigest,reference}),referenceMode)
  }
  return id
 }
 const used=()=>fs.readdir(path.join(startupDirectory,'used'))
 await t.test('readiness blocks incomplete database before assembly',async()=>{await a.rejects(createOidcIpcPilotRouters(opts),{status:503})})
 await Supplier.createCollection();await AuditLog.createCollection();await db.createCollection('organizations');await db.createCollection('memberships')
 for(const {key,...options} of INDEXES)await Supplier.collection.createIndex(key,options)
 for(const service of ['oidcAuthorizationFlow','oidcHandoff','oidcAbuseGuard']){
  const {COLLECTION,TTL_INDEX}=require('../services/'+service)
  const c=await db.createCollection(COLLECTION);await c.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
 }
 a.equal((await inspectOidcReadiness(db)).status,'DATABASE_CHECK_PASS')
 expected=await captureOidcReference(db,{key:refKey,lineage,quiescent:true})
 await t.test('wrong permit domain cannot authorize OIDC startup',async()=>{
  await authorize({domain:'phone-startup-v1'})
  await a.rejects(createOidcIpcPilotRouters(opts),{status:503})
  a.equal((await used()).length,0)
 })
 await t.test('wrong reference binding, config and writable reference each burn only their permit',async()=>{
  for(const change of [{permitBinding:false},{configDigest:'0'.repeat(64)},{referenceMode:'644'}]){
   const id=await authorize(change)
   await a.rejects(createOidcIpcPilotRouters(opts),{status:503})
   a.ok((await used()).includes('permit-'+id))
   await a.rejects(createOidcIpcPilotRouters(opts),{status:503})
  }
 })
 await t.test('stale independent database reference blocks startup',async()=>{
  const id=await authorize()
  const row=await db.collection('memberships').insertOne({fixture:true})
  try{await a.rejects(createOidcIpcPilotRouters(opts),{status:503});a.ok((await used()).includes('permit-'+id))}
  finally{await db.collection('memberships').deleteOne({_id:row.insertedId})}
 })
 await t.test('rejects injected transport, credentials, reused keys and duplicate provider',async()=>{
  for(const bad of [{...opts,exchange:()=>{}},{...opts,providers:[{...configs[0],microsoftSecret:'fixture'}]},{...opts,abuseKey:configs[0].ipcKey},{...opts,providers:[configs[0],configs[0]]}])await a.rejects(createOidcIpcPilotRouters(bad),{status:503})
 })
 const rsa=generateKeyPairSync('rsa',{modulusLength:2048}),ec=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const nonces={},counts={apple:0,microsoft:0},ipcCounts={apple:0,microsoft:0}
 for(const p of configs){
  const m=p.provider==='microsoft',credential=m?{secret:'synthetic-broker-only'}:{teamId:'TEAM123456',keyId:'KEY1234567',privateKey:ec.privateKey.export({format:'pem',type:'pkcs8'})}
  const transport=createOidcCredentialBrokerTransport({provider:p.provider,clientId:p.clientId,...(m?{tenant:'common',microsoftCommon:true}:{}),redirectUri:origin+prefix(p.provider)+'/callback',credential,fetchImpl:async(url,opts)=>{
   if(opts.method==='GET')return response(url,{keys:[{...rsa.publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig',...(m?{issuer:'https://login.microsoftonline.com/{tenantid}/v2.0'}:{})}]})
   const form=new URLSearchParams(opts.body);counts[p.provider]++
   if(m){a.equal(form.get('client_secret'),credential.secret);a.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),nonces[p.provider].challenge)}
   else a.equal(jwt.verify(form.get('client_secret'),ec.publicKey,{algorithms:['ES256'],audience:'https://appleid.apple.com',issuer:credential.teamId,subject:p.clientId}).sub,p.clientId)
   const now=Math.floor(Date.now()/1000)
   return response(url,{id_token:jwt.sign({iss:m?'https://login.microsoftonline.com/'+tenant+'/v2.0':'https://appleid.apple.com',aud:p.clientId,sub:'fixture-subject',nonce:nonces[p.provider].nonce,iat:now,exp:now+300,...(m?{tid:tenant,ver:'2.0'}:{})},rsa.privateKey,{algorithm:'RS256',keyid:'test'}),access_token:'discard'})
  }})
  const broker=createOidcIpcBroker({socketPath:p.socketPath,key:p.ipcKey,provider:p.provider,transport:{resolveKey:transport.resolveKey,exchange:async arg=>{ipcCounts[p.provider]++;a.equal(new URLSearchParams(arg.body).has('client_secret'),false);return transport.exchange(arg)}}})
  brokers.push(broker);await broker.start()
 }
 const permit=await authorize()
 const routers=await createOidcIpcPilotRouters(opts)
 await t.test('fresh root-authorized startup succeeds once; replay denied',async()=>{
  a.ok((await used()).includes('permit-'+permit))
  await a.rejects(createOidcIpcPilotRouters(opts),{status:503})
 })
 const app=express();app.set('trust proxy',1)
 for(const p of configs)app.use(prefix(p.provider),routers[p.provider])
 app.get('/profile',authenticate,(req,res)=>res.json({id:String(req.account._id),role:req.account.role}))
 const send=(p,method,url)=>request(app)[method](prefix(p)+url).set('Host',host).set('X-Forwarded-Proto','https')
 const post=(p,url,body={},ck=[],token)=>{let r=send(p,'post',url).set('Origin',origin).set('x-jomla-auth-intent','oidc-v1').set('Cookie',ck.join('; '));if(token)r=r.set('Authorization','Bearer '+token);return r.send(body)}
 async function start(p,intent,token){
  const r=await post(p,'/'+intent+'/begin',{},[],token);a.equal(r.status,200)
  const q=new URL(r.body.authorizationUrl).searchParams
  nonces[p]={nonce:q.get('nonce'),challenge:q.get('code_challenge')}
  return {state:q.get('state'),first:cookie(r,'browser'),returned:cookie(r,'return')}
 }
 async function callback(p,v){
  const body=new URLSearchParams({state:v.state,code:'synthetic-code'}).toString()
  const ret=await (p==='microsoft'?send(p,'get','/callback?'+body):send(p,'post','/callback').type('form').send(body)).set('Cookie',v.returned)
  a.equal(ret.status,303);a.equal(ret.headers.location,'/auth/oidc/complete')
  return [v.first,cookie(ret,'handoff')]
 }
 for(const p of configs){
  const role=p.provider==='apple'?'buyer':'supplier'
  await t.test(p.provider+' explicit link and actual local login through Unix IPC',async()=>{
   const u=await Supplier.create({name:'Fixture',email:p.provider+'@example.test',password:await bcrypt.hash(password,4),role})
   const token=generateToken(u),linked=await callback(p.provider,await start(p.provider,'link',token))
   const link=await post(p.provider,'/link/complete',{password},linked,token)
   a.equal(link.status,200);a.deepEqual(link.body,{id:String(u._id),provider:p.provider,linked:true})
   const ck=await callback(p.provider,await start(p.provider,'login'))
   const r=await post(p.provider,'/login/complete',{},ck);a.equal(r.status,200);a.equal(r.body.account.id,String(u._id));a.equal(r.body.account.role,role)
   const profile=await request(app).get('/profile').set('Authorization','Bearer '+r.body.token);a.deepEqual(profile.body,{id:String(u._id),role})
   a.equal((await post(p.provider,'/login/complete',{},ck)).status,403)
   a.equal(counts[p.provider],2);a.equal(ipcCounts[p.provider],2)
  })
 }
 await t.test('wrong IPC key fails closed before upstream dispatch',async()=>{
  const p=configs[0],c=createOidcIpcClient({socketPath:p.socketPath,key:rand(),provider:p.provider})
  await a.rejects(c.resolveKey('test'),{status:503})
  a.equal(counts.apple,2)
 })
 await t.test('normal broker stop denies completion without direct-network fallback',async()=>{
  const p='microsoft',v=await start(p,'login'),ck=await callback(p,v)
  await brokers[1].close()
  a.equal((await post(p,'/login/complete',{},ck)).status,503)
  a.equal(counts.microsoft,2)
  a.equal((await post(p,'/login/complete',{},ck)).status,403)
 })
})
