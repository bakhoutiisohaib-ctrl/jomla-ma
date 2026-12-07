'use strict'
// Native systemd TLS HTTP + Mongo + authenticated IPC + two startup permits.
// Authorized disposable lab only. No production provider or original database.
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),https=require('node:https'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {MongoMemoryServer}=require('mongodb-memory-server'),{MongoClient,ObjectId}=require('mongoose').mongo
const bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken')
const {COLLECTION:B,BUDGET_ID}=require('../services/smsBudget'),{COLLECTION:C,TTL_INDEX:CT}=require('../services/phoneChallenges'),{COLLECTION:A,TTL_INDEX:AT}=require('../services/phoneAbuseGuard')
const {INDEXES}=require('../services/externalIdentity')
const {captureRestoreReference}=require('../services/phoneRestoreReference')
const {phonePilotPrivileges}=require('../services/phonePilotPrivileges')
assert.equal(process.platform,'linux');assert.ok(process.getuid()>0);const caddyMode=process.argv[2]==='--caddy-lab',caddyBinary=process.argv[3];assert.ok(caddyMode?process.argv.length===4:process.argv[2]==='--disposable-lab'&&process.argv.length===3);assert.equal(process.version,'v24.22.1');assert.equal(process.env.MONGOMS_RUNTIME_DOWNLOAD,'false')
const backend=path.resolve(__dirname,'..'),checks=[],users=[],groups=[],units=new Set()
function sh(c,a,t=60000){const r=spawnSync(c,a,{encoding:'utf8',timeout:t});if(r.error||r.status!==0)throw Error('LAB_COMMAND_FAILED:'+c+':'+(c==='sudo'?a[1]:a[0])+':'+r.status+':'+String(r.stderr||r.error||'').split('\n')[0].slice(0,120));return r.stdout.trim()}
const sudo=(...a)=>sh('sudo',['-n',...a]),pass=n=>{checks.push(n);console.log('PASS '+n)},sleep=ms=>new Promise(r=>setTimeout(r,ms))
let root,prefix,brokerUnit,apiUnit,socket,runtime,client,restricted,anonymous,mongo,port,db,ca
const caddy=require('./phoneCaddyFixture.cjs'),netns=caddyMode?caddy.verifyNamespace(sudo,sh,caddyBinary):null
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-otp-lab-'))
let proxyUnit
const common=[...(netns?['NetworkNamespacePath='+netns]:[]),'NoNewPrivileges=yes','PrivateTmp=yes','ProtectSystem=strict','ProtectHome=yes','CapabilityBoundingSet=','RestrictSUIDSGID=yes','LockPersonality=yes','SystemCallFilter=@system-service','UMask=0077','KillMode=control-group','TimeoutStopSec=5','IPAddressDeny=any','Restart=no']
const props=x=>x.map(p=>'--property='+p)
const secure=pid=>{const s=Object.fromEntries(fs.readFileSync('/proc/'+pid+'/status','utf8').split('\n').filter(x=>/^(CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(y=>y.trim())));assert.equal(s.CapEff,'0000000000000000');assert.equal(s.CapBnd,'0000000000000000');assert.equal(s.NoNewPrivs,'1');assert.equal(s.Seccomp,'2')}
const exists=(p,kind='-e')=>spawnSync('sudo',['-n','test',kind,p]).status===0
const pid=n=>sudo('systemctl','show',n+'.service','--value','--property=MainPID')||'0'
const stop=n=>sudo('systemctl','stop',n+'.service')
const count=dir=>sudo('find',dir,'-maxdepth','1','-type','f','-printf','.').length
function install(src,dest,mode='444',group='root'){sudo('install','-o','root','-g',group,'-m',mode,src,dest)}
function privateFile(name,data,dest,group='root',mode='440'){const p=path.join(scratch,name);fs.writeFileSync(p,data,{mode:0o600});install(p,dest,mode,group)}
function issue(kind){
 const boot=fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim(),wall=Date.now(),uptime=Math.round(Number(fs.readFileSync('/proc/uptime','utf8').split(' ')[0])*1000)
 const permitId=crypto.randomBytes(16).toString('hex')
 privateFile(kind+'-permit',['phone-startup-v1',permitId,boot,wall,uptime,''].join('\n'),root+'/'+kind+'-startup/permit','root','444')
 return permitId
}
function startBroker(){
 units.add(brokerUnit)
 sudo('systemd-run','--quiet','--collect','--unit='+brokerUnit,...props([...common,'User=61171','Group=61173','RestrictAddressFamilies=AF_UNIX','ReadWritePaths='+root+'/ledger '+root+'/broker-startup/used '+root+'/mailbox','RuntimeDirectory='+brokerUnit,'RuntimeDirectoryMode=0750','RuntimeDirectoryPreserve=no']),root+'/node',root+'/broker.cjs',socket)
}
function startApi(uri){
 units.add(apiUnit)
 sudo('systemd-run','--quiet','--collect','--unit='+apiUnit,...props([...common,'User=61172','Group=61172','SupplementaryGroups=61173','RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','IPAddressAllow=localhost','ReadWritePaths='+root+'/api-startup/used','RuntimeDirectory='+apiUnit,'RuntimeDirectoryMode=0700','RuntimeDirectoryPreserve=no']),root+'/node',root+'/api.cjs',socket,uri,runtime,caddyMode?'proxy':'direct')
}
async function ready(n,file,kind='-e'){for(let i=0;i<100;i++){const p=pid(n);if(p!=='0'&&exists(file,kind)){secure(p);return}await sleep(100)}throw Error('READY_TIMEOUT:'+n)}
async function refused(n,file,kind='-e'){for(let i=0;i<50;i++){if(pid(n)==='0'&&!exists(file,kind))return;await sleep(100)}throw Error('RESTART_WAS_NOT_REFUSED:'+n)}
function calls(){return sudo('journalctl','--unit='+brokerUnit+'.service','--no-pager','--output=cat').split('\n').filter(x=>x==='SYNTHETIC_PROVIDER_CALL').length}
const otp=phone=>{const x=JSON.parse(sudo('cat',root+'/mailbox/last.json'));assert.equal(x.phone,phone);assert.match(x.code,/^[0-9]{6}$/);return x.code}
const cookie=r=>{const c=r.headers['set-cookie'][0];assert.match(c,/; Secure/i);assert.match(c,/; HttpOnly/i);assert.match(c,/; SameSite=Strict/i);return c.split(';')[0]}
const origin=caddyMode?caddy.origin:'https://synthetic.example.test',password='Synthetic-only-fixture-password!'
function request(endpoint,body,extra={}){
 return new Promise((resolve,reject)=>{
  const payload=Buffer.from(JSON.stringify(body))
  const q=https.request({hostname:'127.0.0.1',port,servername:'synthetic.example.test',ca,minVersion:'TLSv1.2',rejectUnauthorized:true,agent:false,method:'POST',path:'/api/auth/phone'+endpoint,headers:{...(caddyMode?{Host:'synthetic.example.test:8443'}:{}),'Content-Type':'application/json','Content-Length':payload.length,'Origin':origin,'x-jomla-auth-intent':'phone-v1',...extra}},r=>{
   const chunks=[];let size=0;r.on('data',b=>{size+=b.length;if(size>32768){r.destroy();reject(Error('RESPONSE_BOUND'))}else chunks.push(b)})
   r.on('error',reject);r.on('end',()=>{try{resolve({status:r.statusCode,headers:r.headers,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))})}catch{reject(Error('RESPONSE_INVALID'))}})
  });q.setTimeout(10000,()=>q.destroy(Error('REQUEST_TIMEOUT')));q.on('error',reject);q.end(payload)
 })
}
const status=(r,n,label)=>{if(r.status!==n)throw Error(label+':HTTP_'+r.status+'_EXPECTED_'+n);return r}
async function main(){
 for(const id of [61171,61172,61173,...(caddyMode?[61174]:[])])for(const type of ['passwd','group'])assert.equal(spawnSync('getent',[type,String(id)]).status,2)
 root=sudo('mktemp','-d','/opt/jomla-otp-lab-XXXXXXXX');assert.match(root,/^\/opt\/jomla-otp-lab-[A-Za-z0-9]+$/)
 prefix='jomla-otp-'+crypto.randomBytes(4).toString('hex');brokerUnit=prefix+'-broker';apiUnit=prefix+'-api';socket='/run/'+brokerUnit+'/sms.sock';runtime='/run/'+apiUnit
 for(const [id,tag] of [[61172,'api'],[61173,'ipc'],...(caddyMode?[[61174,'proxy']]:[])]){const n=prefix+'-'+tag;sudo('groupadd','--gid',String(id),n);groups.push(n)}
 for(const [id,gid,tag] of [[61171,61173,'broker'],[61172,61172,'api'],...(caddyMode?[[61174,61174,'proxy']]:[])]){const n=prefix+'-'+tag;sudo('useradd','--system','--uid',String(id),'--gid',String(gid),'--no-create-home','--home-dir','/nonexistent','--shell','/usr/sbin/nologin',n);users.push(n)}
 sudo('chmod','755',root);install(process.execPath,root+'/node','555')
 // Copy only tracked source directories from isolated archive; no .env/config.
 for(const dir of ['services','models','middleware','utils','routes'])sudo('cp','-R','--',backend+'/'+dir,root+'/'+dir)
 sudo('cp','-R','--',fs.realpathSync(backend+'/node_modules'),root+'/node_modules')
 sudo('chown','-R','root:root',root);sudo('chmod','-R','a+rX,go-w',root)
 install(__dirname+'/phoneFullApiProbe.cjs',root+'/api.cjs');install(__dirname+'/phoneFullBrokerProbe.cjs',root+'/broker.cjs')
 sudo('install','-d','-m','755',root+'/api-startup',root+'/broker-startup')
 for(const d of ['ledger','mailbox','broker-startup/used'])sudo('install','-d','-m','700','-o','61171','-g','61173',root+'/'+d)
 sudo('install','-d','-m','700','-o','61172','-g','61172',root+'/api-startup/used')
 sudo('install','-d','-m','750','-o','root','-g','61172',root+'/api-secrets',root+'/reference')
 privateFile('cap','5\n',root+'/cap','root','444');privateFile('ipc',crypto.randomBytes(32),root+'/ipc.key','61173')
 const secret=crypto.randomBytes(48).toString('hex')
 privateFile('jwt',secret,root+'/api-secrets/jwt','61172')
 for(const f of ['otp','cookie','abuse'])privateFile(f,crypto.randomBytes(32),root+'/api-secrets/'+f,'61172')
 sh('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',scratch+'/tls.key','-out',scratch+'/tls.crt','-days','1','-subj','/CN=synthetic.example.test','-addext','subjectAltName=DNS:synthetic.example.test'])
 if(caddyMode)caddy.prepareProxy({root,scratch,backend,binary:caddyBinary,install,privateFile,sudo})
 else{install(scratch+'/tls.key',root+'/api-secrets/tls.key','440','61172');install(scratch+'/tls.crt',root+'/api-secrets/tls.crt','440','61172')}
 ca=fs.readFileSync(scratch+'/tls.crt')
 const rootPassword=crypto.randomBytes(32).toString('hex'),apiPassword=crypto.randomBytes(32).toString('hex')
 mongo=await MongoMemoryServer.create({auth:{enable:true,customRootName:'fixture_root',customRootPwd:rootPassword},instance:{storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 const uri=mongo.getUri('jomla_otp_full_fixture');assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:[0-9]+\/jomla_otp_full_fixture$/)
 client=new MongoClient(uri,{auth:{username:'fixture_root',password:rootPassword},authSource:'admin'});await client.connect();db=client.db()
 const accounts=await db.createCollection('suppliers'),audit=await db.createCollection('auditlogs'),budget=await db.createCollection(B),challenges=await db.createCollection(C),abuse=await db.createCollection(A)
 await db.createCollection('organizations');await db.createCollection('memberships')
 await accounts.createIndex({email:1},{unique:true})
 for(const {key,...opts} of INDEXES)await accounts.createIndex(key,opts)
 await challenges.createIndex({retentionUntil:1},{name:CT,expireAfterSeconds:0});await abuse.createIndex({expiresAt:1},{name:AT,expireAfterSeconds:0})
 await budget.insertOne({_id:BUDGET_ID,version:1,enabled:true,maxMessages:5,used:0})
 const a=new ObjectId(),b=new ObjectId(),receipt=new ObjectId(),hash=await bcrypt.hash(password,4)
 const number1='+212600000001',number2='+212600000002'
 await accounts.insertMany([{_id:a,name:'Synthetic supplier',email:'supplier@example.test',password:hash,role:'supplier',isActive:true,tokenVersion:0,phone:'public-contact',authPhoneE164:number1,authPhoneLinkAuditId:String(receipt)},{_id:b,name:'Synthetic buyer',email:'buyer@example.test',password:hash,role:'buyer',isActive:true,tokenVersion:0,phone:'other-public-contact'}])
 await audit.insertOne({_id:receipt,action:'ACCOUNT_EXTERNAL_IDENTITY_LINKED',targetType:'Supplier',targetId:a,phase:'completed',details:{provider:'phone'},performedBy:{id:a,role:'supplier'}})
 const bearer='Bearer '+jwt.sign({id:String(b),tokenVersion:0},secret,{algorithm:'HS256',expiresIn:'1h'}),used=async()=>(await budget.findOne({_id:BUDGET_ID})).used
 await db.createCollection('unrelated_fixture')
 await db.collection('unrelated_fixture').insertOne({_id:'marker',value:1})
 await db.command({createRole:'otp_fixture_role',privileges:phonePilotPrivileges(db.databaseName),roles:[]})
 await db.command({createUser:'otp_fixture_api',pwd:apiPassword,roles:[{role:'otp_fixture_role',db:db.databaseName}]})
 privateFile('mongo',apiPassword,root+'/api-secrets/mongo','61172')
 restricted=new MongoClient(uri,{auth:{username:'otp_fixture_api',password:apiPassword},authSource:db.databaseName})
 await restricted.connect()
 const rd=restricted.db()
 const denied=async fn=>assert.rejects(fn,e=>e.code===13)
 anonymous=new MongoClient(uri)
 await anonymous.connect()
 await denied(()=>anonymous.db().collection('suppliers').findOne({}))
 pass('Mongo authorization enabled; anonymous account reads refused')
 await denied(()=>rd.collection('unrelated_fixture').findOne({}))
 await denied(()=>restricted.db('admin').collection('system.users').findOne({}))
 await denied(()=>restricted.db('other_fixture').collection('suppliers').findOne({}))
 pass('OTP role has no unrelated collection, admin or cross-database reads')
 for(const n of ['suppliers','auditlogs',C,A,B])await denied(()=>rd.collection(n).deleteOne({_id:'nonexistent_fixture'}))
 await denied(()=>rd.collection(B).insertOne({_id:'forbidden_fixture'}))
 await denied(()=>rd.collection('suppliers').insertOne({_id:'forbidden_fixture'}))
 await denied(()=>rd.collection('organizations').updateOne({_id:'nonexistent_fixture'},{$set:{name:'forbidden'}}))
 pass('OTP role cannot delete security rows, insert accounts or budgets, or modify organizations')
 await denied(()=>rd.createCollection('forbidden_fixture'))
 await denied(()=>rd.collection(C).createIndex({forbidden:1},{name:'forbidden_fixture'}))
 await denied(()=>rd.collection('unrelated_fixture').drop())
 await denied(()=>rd.command({createRole:'forbidden_fixture',privileges:[],roles:[]}))
 assert.equal((await db.collection('unrelated_fixture').findOne({_id:'marker'})).value,1)
 pass('OTP role cannot create or drop collections, create indexes or administer roles')
 const refKey=crypto.randomBytes(32),lineage=crypto.randomBytes(16).toString('hex')
 const reference=await captureRestoreReference(db,{key:refKey,lineage,quiescent:true})
 privateFile('ref-key',refKey,root+'/reference/reference.key','61172')
 function provision(id,extra={},mode='440'){
  privateFile('ref-json',JSON.stringify({version:1,permitId:id,database:db.databaseName,reference,...extra}),root+'/reference/reference.json','61172',mode)
 }
 async function rejectReference(label,prepare){
  const oldCount=count(root+'/api-startup/used'),id=issue('api')
  await prepare(id)
  startApi(uri);await refused(apiUnit,runtime+'/port')
  assert.equal(count(root+'/api-startup/used'),oldCount+1)
  assert.equal(await used(),0);assert.equal(calls(),0);pass(label)
 }
 issue('broker');startBroker();await ready(brokerUnit,socket,'-S')
 await rejectReference('missing reference blocks API before listener',async()=>{})
 await rejectReference('wrong permit binding blocks API',async()=>provision(crypto.randomBytes(16).toString('hex')))
 await rejectReference('wrong target database blocks API',async id=>provision(id,{database:'wrong_fixture'}))
 await rejectReference('writable reference blocks API',async id=>provision(id,{},'660'))
 await rejectReference('stale account reference blocks API',async id=>{
  await accounts.updateOne({_id:b},{$set:{isActive:false}})
  provision(id)
 })
 await accounts.updateOne({_id:b},{$set:{isActive:true}})
 await rejectReference('wrong reference key blocks API',async id=>{
  privateFile('ref-key',crypto.randomBytes(32),root+'/reference/reference.key','61172');provision(id)
 })
 privateFile('ref-key',refKey,root+'/reference/reference.key','61172')
 const apiId=issue('api');provision(apiId)
 startApi(uri);await ready(apiUnit,runtime+'/port');port=Number(sudo('cat',runtime+'/port'));assert.ok(Number.isInteger(port)&&port>0)
 assert.equal(count(root+'/api-startup/used'),7);assert.equal(count(root+'/broker-startup/used'),1)
 assert.equal(sudo('stat','-c','%u %g %a',socket),'61171 61173 660')
 pass('separate hardened broker and API consume distinct permits')
 if(caddyMode){
  assert.equal(port,5000);proxyUnit=prefix+'-proxy';units.add(proxyUnit)
  const rp='/run/'+proxyUnit
  const proxyProps=props([...common,'User=61174','Group=61174','RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','IPAddressAllow=localhost','RuntimeDirectory='+proxyUnit,'RuntimeDirectoryMode=0700','Environment=HOME='+rp,'Environment=XDG_CONFIG_HOME='+rp,'Environment=XDG_DATA_HOME='+rp])
  sudo('systemd-run','--quiet','--wait','--collect','--unit='+proxyUnit+'-validate',...proxyProps,root+'/caddy','validate','--config',root+'/Caddyfile','--adapter','caddyfile')
  sudo('systemd-run','--quiet','--collect','--unit='+proxyUnit,...proxyProps,root+'/caddy','run','--config',root+'/Caddyfile','--adapter','caddyfile')
  let online=false
  for(let i=0;i<60;i++){
   try{if((await caddy.raw(ca,'/products/synthetic')).status===200){online=true;break}}catch{}
   await sleep(100)
  }
  assert.ok(online);secure(pid(proxyUnit));port=8443
  pass('native Caddy v2.11.9 validates and serves TLS inside isolated namespace')
  await caddy.checkProxy(ca,pass)
  assert.equal(await used(),0);assert.equal(calls(),0)
 }
 status(await request('/login/challenge',{phone:number1},{Origin:'https://other.test'}),403,'origin')
 status(await request('/link/challenge',{phone:number2}),401,'missing bearer')
 assert.equal(await used(),0);assert.equal(calls(),0);pass('origin and missing bearer rejected before budget')
 const first=status(await request('/login/challenge',{phone:number1}),200,'login issue')
 const ck=cookie(first),code=otp(number1);assert.equal(first.headers['cache-control'],'private, no-store')
 status(await request('/login/complete',{phone:number1,id:first.body.id,code}),403,'missing browser cookie')
 const login=status(await request('/login/complete',{phone:number1,id:first.body.id,code},{Cookie:ck}),200,'login complete')
 assert.equal(login.body.account.id,String(a));assert.equal(login.body.account.role,'supplier')
 const claims=jwt.verify(login.body.token,secret,{algorithms:['HS256']});assert.equal(claims.id,String(a));assert.equal(claims.tokenVersion,0)
 status(await request('/login/complete',{phone:number1,id:first.body.id,code},{Cookie:ck}),401,'login replay')
 assert.equal(await used(),1);assert.equal(calls(),1);pass('linked supplier logs in over actual TLS and IPC; browser binding and replay protection')
 const link=status(await request('/link/challenge',{phone:number2},{Authorization:bearer}),200,'link issue')
 const lk=cookie(link),lc=otp(number2)
 const result=status(await request('/link/complete',{phone:number2,id:link.body.id,code:lc,password},{Authorization:bearer,Cookie:lk}),200,'link complete')
 assert.equal(result.body.id,String(b));assert.equal(result.body.linked,true)
 const row=await accounts.findOne({_id:b});assert.equal(row.authPhoneE164,number2);assert.equal(row.phone,'other-public-contact')
 const event=await audit.findOne({_id:new ObjectId(row.authPhoneLinkAuditId)});assert.equal(event.phase,'completed');assert.equal(String(event.targetId),String(b));assert.equal(event.details.provider,'phone')
 status(await request('/link/complete',{phone:number2,id:link.body.id,code:lc,password},{Authorization:bearer,Cookie:lk}),401,'link replay')
 assert.equal(await accounts.countDocuments(),2);assert.equal(await used(),2);assert.equal(calls(),2);pass('existing buyer links with password, durable receipt, no duplicate account or replay')
 stop(brokerUnit);assert(!exists(socket,'-S'));startBroker();await refused(brokerUnit,socket,'-S')
 status(await request('/login/challenge',{phone:'+212600000003'}),503,'broker unavailable')
 assert.equal(await used(),3);assert.equal(calls(),2);assert.equal(count(root+'/ledger'),2);assert.equal(count(root+'/broker-startup/used'),1)
 pass('broker restart without new permit refuses and ambiguous reservation is not refunded')
 issue('broker');startBroker();await ready(brokerUnit,socket,'-S')
 for(const n of ['+212600000004','+212600000005'])status(await request('/login/challenge',{phone:n}),200,'remaining budget')
 assert.equal(await used(),5);assert.equal(calls(),4);assert.equal(count(root+'/ledger'),4);assert.equal(count(root+'/broker-startup/used'),2)
 status(await request('/login/challenge',{phone:'+212600000006'}),503,'exhausted budget')
 assert.equal(await used(),5);assert.equal(calls(),4);pass('new explicit broker permit preserves spent ledger and shared database cap')
 if(caddyMode){stop(proxyUnit);await caddy.deniedDirect();pass('direct API remains denied with Caddy stopped')}
 stop(apiUnit);assert(!exists(runtime+'/port'));startApi(uri);await refused(apiUnit,runtime+'/port')
 assert.equal(count(root+'/api-startup/used'),7);assert.equal(calls(),4);pass('API restart refuses consumed permit independently of broker')
}
async function cleanup(){
 for(const n of units)spawnSync('sudo',['-n','systemctl','stop',n+'.service'])
 if(anonymous)await anonymous.close();if(restricted)await restricted.close();if(client)await client.close();if(mongo)await mongo.stop()
 for(const n of users.reverse())sudo('userdel',n)
 for(const n of groups.reverse())if(spawnSync('getent',['group',n]).status===0)sudo('groupdel',n)
 if(root&&/^\/opt\/jomla-otp-lab-[A-Za-z0-9]+$/.test(root)){sudo('rm','-r','--',root);assert(!fs.existsSync(root))}
 if(scratch.startsWith(os.tmpdir()+'/jomla-otp-lab-'))await fsp.rm(scratch,{recursive:true,force:true})
 if(socket)assert(!exists(socket,'-S'));if(runtime)assert(!exists(runtime))
}
(async()=>{try{await main()}finally{await cleanup()}pass('owned units, identities, temporary synthetic keys and mailbox removed');console.log(JSON.stringify({status:'PASS',checks:checks.length,syntheticSends:4,spentMongoReservations:5,realSms:0}))})().catch(e=>{console.error('OTP_INTEGRATION_FAILED:'+String(e.message).split('\n')[0].slice(0,180));process.exitCode=1})
