'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),net=require('node:net'),https=require('node:https'),dns=require('node:dns/promises'),{spawnSync}=require('node:child_process')
const mode=process.argv[2],root=__dirname
const delay=ms=>new Promise(r=>setTimeout(r,ms))
function sh(cmd,args,timeout=30000){const r=spawnSync(cmd,args,{encoding:'utf8',timeout});assert.ifError(r.error);if(r.status!==0)throw Error(cmd+' failed exit '+r.status+': '+r.stderr.trim().slice(0,500));return r.stdout.trim()}
const tcp=(host,port)=>new Promise(r=>{const s=net.createConnection({host,port});s.setTimeout(1200,()=>{s.destroy();r(false)});s.on('error',()=>r(false));s.on('connect',()=>{s.destroy();r(true)})})
const status=()=>Object.fromEntries(fs.readFileSync('/proc/self/status','utf8').split('\n').filter(x=>/^(Uid|Gid|CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(x=>x.trim())))
function secured(){const s=status();assert.equal(s.CapEff,'0000000000000000');assert.equal(s.CapBnd,'0000000000000000');assert.equal(s.NoNewPrivs,'1');assert.equal(s.Seccomp,'2');return s}
function readConfig(name){return JSON.parse(fs.readFileSync(root+'/'+name+'.json','utf8'))}
const req=require('node:module').createRequire(root+'/backend/package.json')
async function broker(){
 const c=readConfig('broker'),{createGoogleKeyResolver,JWKS_URL}=req('./services/googleKeyResolver'),{createGoogleKeyIpcBroker}=req('./services/googleKeyIpc')
 assert.equal(process.getuid(),61161);const security=secured();assert.equal(await tcp('1.1.1.1',443),false)
 let upstream=0
 const resolver=createGoogleKeyResolver({fetchImpl:async(url,opts)=>{assert.equal(url,JWKS_URL);const r=await fetch(url,opts);console.log(JSON.stringify({event:'jwks',status:r.status,exact:r.url===JWKS_URL,redirected:r.redirected,count:++upstream}));return r}})
 const b=createGoogleKeyIpcBroker({socketPath:c.sock,key:fs.readFileSync(root+'/ipc.key'),resolveKey:resolver})
 await b.start();console.log(JSON.stringify({event:'broker-ready',security}))
 process.once('SIGTERM',async()=>{await b.close();process.exit(0)})
}
async function api(){
 const c=readConfig('api');assert.equal(process.getuid(),61162);const security=secured()
 assert.equal(await tcp(c.googleIp,443),false);assert.equal(await tcp('1.1.1.1',443),false)
 const directFetch=globalThis.fetch;let forbiddenFetch=0;globalThis.fetch=async()=>{forbiddenFetch++;throw Error('DIRECT_NETWORK_FORBIDDEN')}
 Object.assign(process.env,{NODE_ENV:'test',JWT_SECRET:c.jwt,LOG_DIR:process.env.RUNTIME_DIRECTORY,UPLOADS_DIR:process.env.RUNTIME_DIRECTORY,DISABLE_REDIS:'1',EXTERNAL_DISCOVERY_ENABLED:'false',MONGODB_URI:'mongodb://127.0.0.1:1/disabled_original_connection',MONGOMS_RUNTIME_DOWNLOAD:'false',MONGOMS_VERSION:'8.0.38',MONGOMS_SYSTEM_BINARY:root+'/mongod'})
 const express=req('express'),mongoose=req('mongoose'),bcrypt=req('bcryptjs'),{MongoMemoryServer}=req('mongodb-memory-server'),Supplier=req('./models/Supplier'),AuditLog=req('./models/AuditLog'),{INDEXES}=req('./services/externalIdentity'),{COLLECTION,TTL_INDEX}=req('./services/googleChallenges'),{createGooglePilotRouter}=req('./services/googlePilotAuth'),{createGoogleKeyIpcResolver}=req('./services/googleKeyIpc')
 let mongo,server,closing=false
 async function cleanup(){if(closing)return;closing=true;try{if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}await mongoose.disconnect();if(mongo)await mongo.stop();try{req('./middleware/logger').logger.close()}catch{}console.log('API_CLEANUP_OK')}catch{console.error('API_CLEANUP_FAILED');process.exitCode=1}}
 process.once('SIGTERM',()=>{void cleanup().then(()=>process.exit(process.exitCode||0))})
 try{
  const dbName='jomla_e4b4b2_isolated',dbPassword=crypto.randomBytes(32).toString('hex')
  mongo=await MongoMemoryServer.create({instance:{dbName,storageEngine:'wiredTiger',ip:'127.0.0.1',auth:true,args:['--wiredTigerCacheSizeGB','0.25']},auth:{customRootName:'isolatedRoot',customRootPwd:crypto.randomBytes(32).toString('hex'),extraUsers:[{createUser:'pilotApp',pwd:dbPassword,roles:[{role:'readWrite',db:dbName}],database:dbName}]}})
  const uri=mongo.getUri(dbName)
  await mongoose.connect(uri,{auth:{username:'pilotApp',password:dbPassword},authSource:dbName,autoIndex:false,serverSelectionTimeoutMS:6000})
  const unauth=new mongoose.mongo.MongoClient(uri,{serverSelectionTimeoutMS:2000});let denied=false;try{await unauth.db(dbName).collection('suppliers').findOne()}catch(e){denied=e.code===13}finally{await unauth.close()}assert(denied)
  await Supplier.createCollection();await AuditLog.createCollection();await Supplier.collection.createIndex({email:1},{unique:true});for(const {key,...opts} of INDEXES)await Supplier.collection.createIndex(key,opts)
  const collection=await mongoose.connection.db.createCollection(COLLECTION);await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
  const fixture=await Supplier.create({name:'Jomla pilot buyer',email:'pilot-buyer@example.test',password:await bcrypt.hash(c.password,12),role:'buyer'})
  const ipcKey=fs.readFileSync(root+'/ipc.key'),resolve=createGoogleKeyIpcResolver({socketPath:c.sock,key:ipcKey}),key=await resolve(c.kid)
  assert.equal(key.kid,c.kid);assert.equal(crypto.createPublicKey({key:{kty:key.kty,n:key.n,e:key.e},format:'jwk'}).asymmetricKeyDetails.modulusLength>=2048,true)
  const app=express();app.disable('x-powered-by')
  app.use((q,r,next)=>{r.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});const supplied=q.get('x-jomla-pilot-access')||'';if(q.get('host')!=='localhost:5138'||supplied.length!==c.access.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(c.access)))return r.status(403).json({code:'PILOT_ACCESS_DENIED'});next()})
  app.get('/api/auth/methods',(_q,r)=>r.json({google:true,phone:false,googleClientId:c.clientId}))
  app.use('/api/auth/google',createGooglePilotRouter({collection,clientId:c.clientId,origin:'https://localhost:5138',socketPath:c.sock,ipcKey,cookieKey:Buffer.from(c.cookie,'hex')}))
  const suppliers=req('./routes/suppliers')
  app.use('/api/suppliers',(q,r,next)=>{if(q.originalUrl.includes('?')||!['POST /login','GET /me/profile','POST /logout'].includes(q.method+' '+q.path))return r.status(404).end();if(q.method==='POST'&&q.get('origin')!=='https://localhost:5138')return r.status(403).end();next()},express.json({limit:'24kb',inflate:false}),suppliers)
  app.get('/pilot/status',async(_q,r)=>r.json({accounts:await Supplier.countDocuments(),linked:await Supplier.countDocuments({authGoogleSubject:{$type:'string'}}),completedLinkAudits:await AuditLog.countDocuments({action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',phase:'completed'}),challenges:await collection.countDocuments(),noDirectFetch:forbiddenFetch===0,authenticatedDb:denied,googleKeyViaIpc:true,security,fixtureId:String(fixture._id)}))
  app.use((_q,r)=>r.status(404).end());app.use((_e,_q,r,_next)=>r.status(503).json({code:'PILOT_UNAVAILABLE'}))
  server=https.createServer({key:fs.readFileSync(root+'/tls.key'),cert:fs.readFileSync(root+'/tls.crt')},app)
  await new Promise((r,j)=>{server.once('error',j);server.listen(5138,'127.0.0.1',r)})
  console.log('API_READY')
 }catch(e){console.error('API_SETUP_FAILED',e.name,e.code||'',/^[A-Za-z0-9 _-]{1,80}$/.test(e.message)?e.message:'redacted');await cleanup();process.exit(1)}
}
async function run(){
 assert.equal(process.getuid(),0);assert.equal(process.version,'v24.22.1')
 const work=process.argv[3],d2=process.argv[4],clientId=process.argv[5];assert(/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(clientId))
 const dir=fs.mkdtempSync('/run/jomla-e4b4b2-code-'),name='jomla-e4b4b2-'+path.basename(dir).split('-').pop(),brokerUnit=name+'-broker',apiUnit=name+'-api',sock='/run/'+brokerUnit+'/keys.sock'
 const users=[],groups=[],units=[];let result={checks:[],cleanup:false};const pass=(label,details={})=>{result.checks.push({label,...details});console.log('PASS '+label)}
 const common=['NoNewPrivileges=yes','PrivateTmp=yes','ProtectSystem=strict','ProtectHome=yes','CapabilityBoundingSet=','RestrictSUIDSGID=yes','LockPersonality=yes','RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','SystemCallFilter=@system-service','UMask=0077','KillMode=control-group','TimeoutStopSec=30','IPAccounting=yes','IPAddressDeny=any','RuntimeMaxSec=180']
 const props=x=>x.map(v=>'--property='+v)
 const journal=u=>sh('journalctl',['--unit='+u+'.service','--no-pager','--output=cat'])
 const ready=async(u,marker)=>{for(let i=0;i<120;i++){const j=journal(u);if(j.includes(marker))return;if(j.includes('API_SETUP_FAILED')||j.includes('SERVICE_FAILED'))throw Error(u+' failed: '+j.slice(-700));await delay(250)}throw Error('readiness timeout '+u+' '+journal(u).slice(-500))}
 try{
  for(const id of [61161,61162,61163]){assert.equal(spawnSync('getent',['passwd',String(id)]).status,2);assert.equal(spawnSync('getent',['group',String(id)]).status,2)}
  for(const [gid,tag] of [[61162,'api'],[61163,'ipc']]){const n=name+'-'+tag;sh('groupadd',['--gid',String(gid),n]);groups.push(n)}
  for(const [uid,gid,tag] of [[61161,61163,'broker'],[61162,61162,'api']]){const n=name+'-'+tag;sh('useradd',['--system','--uid',String(uid),'--gid',String(gid),'--no-create-home','--home-dir','/nonexistent','--shell','/usr/sbin/nologin',n]);users.push(n)}
  fs.chmodSync(dir,0o755);fs.cpSync(work+'/backend',dir+'/backend',{recursive:true});fs.cpSync(d2+'/repo/backend/node_modules',dir+'/backend/node_modules',{recursive:true,verbatimSymlinks:true});fs.copyFileSync(__filename,dir+'/verify.cjs');fs.copyFileSync(process.execPath,dir+'/node');fs.copyFileSync(d2+'/mongodb-linux-x86_64-ubuntu2404-8.0.38/bin/mongod',dir+'/mongod');fs.chmodSync(dir+'/node',0o555);fs.chmodSync(dir+'/mongod',0o555);sh('chmod',['-R','a+rX,go-w',dir+'/backend']);fs.chmodSync(dir+'/verify.cjs',0o444)
  const ip=(await dns.lookup('www.googleapis.com',{family:4})).address;assert(await tcp(ip,443));assert(await tcp('1.1.1.1',443))
  const response=await fetch('https://www.googleapis.com/oauth2/v3/certs',{redirect:'error',signal:AbortSignal.timeout(6000)});assert.equal(response.status,200);const kid=(await response.json()).keys[0].kid
  fs.writeFileSync(dir+'/hosts','127.0.0.1 localhost\n::1 localhost\n'+ip+' www.googleapis.com\n',{mode:0o444})
  const secret=crypto.randomBytes(32);fs.writeFileSync(dir+'/ipc.key',secret,{mode:0o440});fs.chownSync(dir+'/ipc.key',0,61163);fs.chmodSync(dir+'/ipc.key',0o440);secret.fill(0)
  const c={sock,googleIp:ip,kid,clientId,jwt:crypto.randomBytes(32).toString('hex'),cookie:crypto.randomBytes(32).toString('hex'),password:crypto.randomBytes(24).toString('hex'),access:crypto.randomBytes(32).toString('hex')}
  fs.writeFileSync(dir+'/api.json',JSON.stringify(c),{mode:0o400});fs.chownSync(dir+'/api.json',61162,61162)
  fs.writeFileSync(dir+'/broker.json',JSON.stringify({sock}),{mode:0o400});fs.chownSync(dir+'/broker.json',61161,61163)
  sh('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',dir+'/tls.key','-out',dir+'/tls.crt']);fs.chownSync(dir+'/tls.key',61162,61162);fs.chmodSync(dir+'/tls.key',0o400);fs.chmodSync(dir+'/tls.crt',0o444)
  units.push(brokerUnit);sh('systemd-run',['--quiet','--collect','--unit='+brokerUnit,...props([...common,'User=61161','Group=61163','IPAddressAllow='+ip,'BindReadOnlyPaths='+dir+'/hosts:/etc/hosts','RuntimeDirectory='+brokerUnit,'RuntimeDirectoryMode=0750','RuntimeDirectoryPreserve=no']),dir+'/node',dir+'/verify.cjs','broker'])
  await ready(brokerUnit,'broker-ready');pass('native broker starts with separate restricted identity')
  units.push(apiUnit);sh('systemd-run',['--quiet','--collect','--unit='+apiUnit,...props([...common,'User=61162','Group=61162','SupplementaryGroups=61163','IPAddressAllow=localhost','RuntimeDirectory='+apiUnit,'RuntimeDirectoryMode=0700','RuntimeDirectoryPreserve=no']),dir+'/node',dir+'/verify.cjs','api'])
  await ready(apiUnit,'API_READY');pass('native API starts with authenticated isolated Mongo and real key via IPC')
  const request=(url,opts={})=>new Promise((resolve,reject)=>{const body=opts.body===undefined?undefined:JSON.stringify(opts.body),headers={Host:'localhost:5138',Origin:'https://localhost:5138','X-Jomla-Auth-Intent':'google-v1','Sec-Fetch-Site':'same-origin',...(opts.noAccess?{}:{'X-Jomla-Pilot-Access':c.access}),...(body===undefined?{}:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}),...opts.headers};const q=https.request({hostname:'127.0.0.1',port:5138,servername:'localhost',path:url,method:opts.method||'GET',ca:fs.readFileSync(dir+'/tls.crt'),headers,timeout:10000},r=>{let s='';r.on('data',b=>s+=b);r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,body:s?JSON.parse(s):null}))});q.on('error',reject);q.on('timeout',()=>q.destroy(Error('request timeout')));q.end(body)})
  let r=await request('/pilot/status',{noAccess:true});assert.equal(r.status,403);pass('random pilot access guard refuses unapproved local request')
  r=await request('/pilot/status');assert.equal(r.status,200);const before=r.body;assert(before.authenticatedDb&&before.googleKeyViaIpc&&before.noDirectFetch);assert.equal(before.accounts,1);assert.equal(before.linked,0);assert.equal(before.challenges,0);pass('actual API is isolated, no direct fetch, one synthetic buyer')
  r=await request('/api/auth/methods');assert.equal(r.status,200);assert.deepEqual(r.body,{google:true,phone:false,googleClientId:clientId});pass('test-only method discovery, phone remains unavailable')
  r=await request('/api/suppliers/login',{method:'POST',body:{email:'pilot-buyer@example.test',password:c.password}});assert.equal(r.status,200);assert.equal(r.body.supplier.id,before.fixtureId);const auth={Authorization:'Bearer '+r.body.token};pass('actual email login uses synthetic account')
  r=await request('/api/auth/google/link/challenge',{method:'POST',headers:auth,body:{}});assert.equal(r.status,200);assert(/^[A-Za-z0-9_-]{43}$/.test(r.body.nonce));const ch=r.body,ck=r.headers['set-cookie'][0].split(';')[0];assert(/Secure/i.test(r.headers['set-cookie'][0])&&/HttpOnly/i.test(r.headers['set-cookie'][0])&&/SameSite=Strict/i.test(r.headers['set-cookie'][0]));pass('actual link challenge via real TLS with secure cookie')
  r=await request('/api/auth/google/link/complete',{method:'POST',headers:{...auth,Cookie:ck},body:{id:ch.id,token:'invalid.token.value',password:c.password}});assert.equal(r.status,401);pass('invalid provider proof refused')
  r=await request('/pilot/status');assert.equal(r.body.challenges,1);assert.equal(r.body.linked,0);assert.equal(r.body.completedLinkAudits,0);assert(r.body.noDirectFetch);pass('failed proof preserves challenge and creates no binding/audit')
  r=await request('/api/suppliers/logout',{method:'POST',headers:auth,body:{}});assert.equal(r.status,200);r=await request('/api/suppliers/me/profile',{headers:auth});assert.equal(r.status,401);pass('actual logout revokes existing session')
  const j=journal(brokerUnit).split('\n').filter(l=>l.startsWith('{"event":"jwks"')).map(JSON.parse);assert.equal(j.length,1);assert.equal(j[0].status,200);assert(j[0].exact&&!j[0].redirected);pass('broker made exactly one fixed HTTPS request to Google')
  result.security=before.security;result.googleUpstream=j;result.realGoogleAccount=false
 }catch(e){result.error=e.message;console.error('PREFLIGHT_FAILED',e.message);process.exitCode=1}
 finally{
  for(const unit of units.reverse()){spawnSync('systemctl',['stop',unit+'.service']);spawnSync('systemctl',['reset-failed',unit+'.service'])}
  const left=sh('ps',['-eo','uid=']).split('\n').filter(x=>/^\s*(61161|61162)\s*$/.test(x));assert.equal(left.length,0)
  assert(!fs.existsSync('/run/'+apiUnit));assert(!fs.existsSync('/run/'+brokerUnit))
  for(const n of users.reverse())sh('userdel',[n]);for(const n of groups.reverse()){if(spawnSync('getent',['group',n]).status===0)sh('groupdel',[n])}
  assert(dir.startsWith('/run/jomla-e4b4b2-code-'));fs.rmSync(dir,{recursive:true,force:true});assert(!fs.existsSync(dir));assert.equal(await tcp('127.0.0.1',5138),false)
  result.cleanup=true;result.status=process.exitCode?'FAIL':'PASS';fs.writeFileSync(work+'/native-preflight.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result))
 }
}
;(mode==='broker'?broker():mode==='api'?api():run()).catch(e=>{console.error('SERVICE_FAILED',e.name,e.code||'',mode==='run'?e.message:'redacted');process.exit(1)})
