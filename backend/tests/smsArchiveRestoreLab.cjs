'use strict'
// Authorized disposable Linux lab only. Never targets existing DBs/units.
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {MongoMemoryServer}=require('mongodb-memory-server'),{MongoClient}=require('mongoose').mongo
const {backupDatabase,restoreDatabase,validateBackup}=require('../services/backup')
const {COLLECTION,BUDGET_ID}=require('../services/smsBudget')
assert.equal(process.platform,'linux');assert.ok(process.getuid()>0);assert.equal(process.argv[2],'--disposable-lab');assert.equal(process.argv.length,3)
assert.equal(process.version,'v24.22.1');assert.equal(process.env.MONGOMS_RUNTIME_DOWNLOAD,'false')
const source=path.resolve(__dirname,'../services'),checks=[],users=[],groups=[],units=new Set()
function sh(c,a,t=30000){const r=spawnSync(c,a,{encoding:'utf8',timeout:t});assert.ifError(r.error);assert.equal(r.status,0,c+' '+r.stderr);return r.stdout.trim()}
const sudo=(...a)=>sh('sudo',['-n',...a])
const pass=n=>{checks.push(n);console.log('PASS '+n)}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-restore-lab-'))
let root,unit,socket,client,mongo,targetMongo,targetClient
const common=['NoNewPrivileges=yes','PrivateTmp=yes','ProtectSystem=strict','ProtectHome=yes','CapabilityBoundingSet=','RestrictSUIDSGID=yes','LockPersonality=yes','SystemCallFilter=@system-service','UMask=0077','KillMode=control-group','TimeoutStopSec=5','IPAddressDeny=any']
const props=x=>x.map(p=>'--property='+p)
const secure=s=>{assert.equal(s.CapEff,'0000000000000000');assert.equal(s.CapBnd,'0000000000000000');assert.equal(s.NoNewPrivs,'1');assert.equal(s.Seccomp,'2')}
function security(pid){return Object.fromEntries(fs.readFileSync('/proc/'+pid+'/status','utf8').split('\n').filter(x=>/^(CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(s=>s.trim())))}
function prop(k){return sudo('systemctl','show',unit+'.service','--value','--property='+k)||'0'}
const socketExists=()=>spawnSync('sudo',['-n','test','-S',socket]).status===0
function install(src,dest,mode='444'){sudo('install','-o','root','-g','root','-m',mode,src,dest)}
function issue(){
 const boot=fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim(),wall=Date.now(),uptime=Math.round(Number(fs.readFileSync('/proc/uptime','utf8').split(' ')[0])*1000)
 const id=crypto.randomBytes(16).toString('hex'),f=path.join(scratch,'permit')
 fs.writeFileSync(f,['phone-startup-v1',id,boot,wall,uptime,''].join('\n'),{mode:0o600})
 install(f,root+'/startup/permit')
}
function broker(){
 units.add(unit)
 sudo('systemd-run','--quiet','--collect','--unit='+unit,...props([...common,'User=61171','Group=61173','RestrictAddressFamilies=AF_UNIX','ReadWritePaths='+root+'/ledger '+root+'/startup/used','RuntimeDirectory='+unit,'RuntimeDirectoryMode=0750','RuntimeDirectoryPreserve=no','Restart=no']),root+'/node',root+'/broker.cjs',socket)
}
async function ready(){for(let i=0;i<100;i++){const p=prop('MainPID');if(p!=='0'&&socketExists()){secure(security(p));return p}await sleep(100)}throw Error('BROKER_READY_TIMEOUT')}
function stop(){sudo('systemctl','stop',unit+'.service');assert(!socketExists())}
function api(uri,n){
 const name=unit+'-api-'+crypto.randomBytes(3).toString('hex');units.add(name)
 const out=sudo('systemd-run','--quiet','--wait','--pipe','--collect','--unit='+name,...props([...common,'User=61172','Group=61172','SupplementaryGroups=61173','RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','IPAddressAllow=localhost']),root+'/node',root+'/api.cjs',socket,uri,String(n))
 units.delete(name)
 const r=JSON.parse(out);secure(r.status);return r
}
const count=dir=>Number(sudo('find',dir,'-maxdepth','1','-type','f','-printf','.').length)
function providerCalls(){const journal=sudo('journalctl','--unit='+unit+'.service','--no-pager','--output=cat');assert(!journal.includes('012345')&&!journal.includes('+212600000001'));return journal.split('\n').filter(x=>x==='SYNTHETIC_PROVIDER_CALL').length}
async function main(){
 for(const id of [61171,61172,61173])for(const type of ['passwd','group'])assert.equal(spawnSync('getent',[type,String(id)]).status,2)
 root=sudo('mktemp','-d','/opt/jomla-restore-lab-XXXXXXXX');assert.match(root,/^\/opt\/jomla-restore-lab-[A-Za-z0-9]+$/)
 unit='jomla-restore-'+crypto.randomBytes(4).toString('hex');socket='/run/'+unit+'/sms.sock'
 for(const [id,tag] of [[61172,'api'],[61173,'ipc']]){const n=unit+'-'+tag;sudo('groupadd','--gid',String(id),n);groups.push(n)}
 for(const [id,gid,tag] of [[61171,61173,'broker'],[61172,61172,'api']]){const n=unit+'-'+tag;sudo('useradd','--system','--uid',String(id),'--gid',String(gid),'--no-create-home','--home-dir','/nonexistent','--shell','/usr/sbin/nologin',n);users.push(n)}
 sudo('chmod','755',root);install(process.execPath,root+'/node','555')
 for(const f of ['smsIpc.js','smsBudget.js','smsBrokerBudget.js','phoneStartupPermit.js','phoneClockFence.js'])install(source+'/'+f,root+'/'+f)
 install(__dirname+'/smsArchiveBrokerProbe.cjs',root+'/broker.cjs')
 install(__dirname+'/smsArchiveApiProbe.cjs',root+'/api.cjs')
 sudo('install','-d','-m','755',root+'/startup',root+'/node_modules',root+'/node_modules/@mongodb-js')
 for(const dir of [root+'/ledger',root+'/startup/used'])sudo('install','-d','-m','700','-o','61171','-g','61173',dir)
 // Copy only pinned, already installed driver dependencies; root-owned read-only.
 const modules=fs.realpathSync(path.resolve(__dirname,'../node_modules'))
 for(const pkg of ['mongodb','bson','@mongodb-js/saslprep','sparse-bitfield','memory-pager','mongodb-connection-string-url','whatwg-url','tr46','webidl-conversions','punycode']){
  sudo('cp','-R','--',modules+'/'+pkg,root+'/node_modules/'+pkg)
 }
 sudo('chown','-R','root:root',root+'/node_modules');sudo('chmod','-R','a+rX,go-w',root+'/node_modules')
 fs.writeFileSync(scratch+'/cap','5\n',{mode:0o600});install(scratch+'/cap',root+'/cap')
 fs.writeFileSync(scratch+'/ipc.key',crypto.randomBytes(32),{mode:0o600});install(scratch+'/ipc.key',root+'/ipc.key','440');sudo('chgrp','61173',root+'/ipc.key')
 const newMongo=()=>MongoMemoryServer.create({instance:{storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 mongo=await newMongo();const uri=mongo.getUri('jomla_restore_source');assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:[0-9]+\/jomla_restore_source$/)
 client=new MongoClient(uri);await client.connect();const db=client.db()
 const budget=db.collection(COLLECTION)
 await budget.insertOne({_id:BUDGET_ID,version:1,enabled:true,maxMessages:5,used:0})
 await db.collection('synthetic_control').insertOne({_id:'marker',value:'archive-before-spend'})
 await db.collection('synthetic_control').createIndex({value:1},{name:'marker_value'})
 const archive=scratch+'/archive',backup=await backupDatabase({uri,output:archive,includeMedia:false})
 assert.equal(backup.manifest.collections.length,2);assert.equal(backup.manifest.collections.reduce((s,x)=>s+x.documents,0),2)
 await validateBackup(archive);pass('complete two-collection BSON archive created before spending')
 issue();broker();await ready();assert.equal(count(root+'/startup/used'),1)
 assert.equal(sudo('stat','-c','%u %g %a',socket),'61171 61173 660')
 pass('distinct restricted broker starts with one consumed permit')
 const first=api(uri,5);assert.deepEqual(first.results,[true,true,true,true,true]);assert.equal(first.used,5);assert.equal(count(root+'/ledger'),5);assert.equal(providerCalls(),5);pass('five irreversible synthetic sends via isolated API and broker')
 stop();pass('broker quiesced before restore')
 // New Mongo process and target database; no overwrite or original database access.
 targetMongo=await newMongo();const target=targetMongo.getUri('jomla_restore_target')
 const restored=await restoreDatabase({uri:target,configuredProductionUri:uri,archive,targetDatabase:'jomla_restore_target',confirmTarget:'jomla_restore_target'})
 assert.equal(restored.outcome.status,'complete');assert.equal(restored.outcome.restoredDocuments,2)
 targetClient=new MongoClient(target);await targetClient.connect()
 const tdb=targetClient.db(),tb=tdb.collection(COLLECTION)
 assert.equal((await tb.findOne({_id:BUDGET_ID})).used,0)
 assert.equal((await tdb.collection('synthetic_control').findOne()).value,'archive-before-spend')
 assert.ok((await tdb.collection('synthetic_control').indexes()).some(x=>x.name==='marker_value'))
 assert.equal((await budget.findOne({_id:BUDGET_ID})).used,5)
 pass('actual archive restored into fresh Mongo with old budget and preserved index')
 broker()
 for(let i=0;i<50;i++){if(prop('MainPID')==='0')break;await sleep(100)}
 assert.equal(prop('MainPID'),'0');assert(!socketExists());assert.equal(count(root+'/startup/used'),1)
 pass('consumed permit refuses restart after actual restore')
 const before=api(target,1);assert.deepEqual(before.results,[false]);assert.equal(before.used,1);assert.equal(providerCalls(),5);pass('no delivery while startup remains refused')
 // Explicit operator test permit only after observing the restored state and
 // persistent ledger; production issuance/reconciliation is NOT implemented.
 issue();broker();await ready();assert.equal(count(root+'/startup/used'),2)
 const after=api(target,4);assert.deepEqual(after.results,[false,false,false,false]);assert.equal(after.used,5);assert.equal(count(root+'/ledger'),5);assert.equal(providerCalls(),5)
 pass('fresh explicit permit cannot reopen exhausted independent spending ledger')
 assert.equal((await budget.findOne({_id:BUDGET_ID})).used,5)
 await validateBackup(archive);pass('source budget and archive unchanged by target attempts')
}
async function cleanup(){
 for(const n of units)spawnSync('sudo',['-n','systemctl','stop',n+'.service'])
 for(const c of [targetClient,client])if(c)await c.close()
 for(const m of [targetMongo,mongo])if(m)await m.stop()
 for(const n of users.reverse())sudo('userdel',n)
 for(const n of groups.reverse())if(spawnSync('getent',['group',n]).status===0)sudo('groupdel',n)
 if(root&&/^\/opt\/jomla-restore-lab-[A-Za-z0-9]+$/.test(root)){sudo('rm','-r','--',root);assert(!fs.existsSync(root))}
 if(scratch.startsWith(os.tmpdir()+'/jomla-restore-lab-'))await fsp.rm(scratch,{recursive:true,force:true})
 if(socket)assert(!socketExists())
}
(async()=>{try{await main()}finally{await cleanup()}pass('owned processes identities and disposable directories removed');console.log(JSON.stringify({status:'PASS',checks:checks.length,originalDeliveries:5,postRestoreAttempts:5,additionalDeliveries:0,realSms:0}))})().catch(e=>{console.error(e.message);process.exitCode=1})
