'use strict'
// Run ONLY as root in the explicitly authorized disposable lab.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),net=require('node:net'),{spawnSync}=require('node:child_process')
const source=__dirname,checks=[],users=[],groups=[],units=new Set()
assert.equal(process.getuid(),0);assert.equal(process.argv[2],'--disposable-lab');assert.equal(process.version,'v24.22.1')
const root=fs.mkdtempSync('/opt/jomla-sms-lab-'),unit='jomla-sms-'+root.split('-').pop(),runtime='/run/'+unit,sock=runtime+'/sms.sock',ledger=root+'/ledger'
const common=['NoNewPrivileges=yes','PrivateTmp=yes','ProtectSystem=strict','ProtectHome=yes','CapabilityBoundingSet=','RestrictSUIDSGID=yes','LockPersonality=yes','SystemCallFilter=@system-service','UMask=0077','KillMode=control-group','TimeoutStopSec=5','IPAddressDeny=any']
const props=x=>x.map(p=>'--property='+p)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
function sh(c,a,t=20000){const r=spawnSync(c,a,{encoding:'utf8',timeout:t});assert.ifError(r.error);assert.equal(r.status,0,c+' '+r.stderr);return r.stdout.trim()}
function pass(name){checks.push(name);console.log('PASS '+name)}
function prop(k){return sh('systemctl',['show',unit+'.service','--value','--property='+k])}
async function ready(old='0'){for(let i=0;i<100;i++){const p=prop('MainPID');if(p!=='0'&&p!==old&&fs.existsSync(sock))return p;await sleep(100)}throw Error('readiness timeout')}
function client(mode,uid=61172,shared=true){
 const name=unit+'-cli-'+crypto.randomBytes(3).toString('hex');units.add(name)
 const p=[...common,'User='+uid,'Group='+uid,'RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','IPAddressAllow=localhost']
 if(shared)p.push('SupplementaryGroups=61173')
 const out=sh('systemd-run',['--quiet','--wait','--pipe','--collect','--unit='+name,...props(p),root+'/node',root+'/client.cjs',mode],25000)
 units.delete(name);return JSON.parse(out)
}
const slots=()=>fs.readdirSync(ledger).filter(x=>x.startsWith('slot-')).length
function security(pid){return Object.fromEntries(fs.readFileSync('/proc/'+pid+'/status','utf8').split('\n').filter(x=>/^(Uid|Gid|CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(s=>s.trim())))}
function secure(s){assert.equal(s.CapEff,'0000000000000000');assert.equal(s.CapBnd,'0000000000000000');assert.equal(s.NoNewPrivs,'1');assert.equal(s.Seccomp,'2')}
let loop
async function main(){
 for(const id of [61171,61172,61173,61174])for(const type of ['passwd','group'])assert.equal(spawnSync('getent',[type,String(id)]).status,2)
 for(const [id,tag] of [[61172,'api'],[61173,'ipc'],[61174,'out']]){const n=unit+'-'+tag;sh('groupadd',['--gid',String(id),n]);groups.push(n)}
 for(const [id,gid,tag] of [[61171,61173,'broker'],[61172,61172,'api'],[61174,61174,'out']]){const n=unit+'-'+tag;sh('useradd',['--system','--uid',String(id),'--gid',String(gid),'--no-create-home','--home-dir','/nonexistent','--shell','/usr/sbin/nologin',n]);users.push(n)}
 fs.chmodSync(root,0o755);fs.copyFileSync(process.execPath,root+'/node');fs.chmodSync(root+'/node',0o555)
 for(const f of ['smsIpc.js','smsBrokerBudget.js']){fs.copyFileSync(source+'/'+f,root+'/'+f);fs.chmodSync(root+'/'+f,0o444)}
 fs.mkdirSync(ledger,{mode:0o700});fs.chownSync(ledger,61171,61173)
 fs.writeFileSync(root+'/cap','5\n',{mode:0o444});fs.chmodSync(root+'/cap',0o444)
 fs.writeFileSync(root+'/shared.key',crypto.randomBytes(32),{mode:0o440});fs.chownSync(root+'/shared.key',0,61173);fs.chmodSync(root+'/shared.key',0o440)
 fs.writeFileSync(root+'/provider-private','synthetic marker',{mode:0o400});fs.chownSync(root+'/provider-private',61171,61173)
 loop=net.createServer(s=>s.destroy());await new Promise(r=>loop.listen(0,'127.0.0.1',r));fs.writeFileSync(root+'/port',String(loop.address().port),{mode:0o444})
 await new Promise((r,j)=>{const s=net.createConnection({host:'1.1.1.1',port:443});s.setTimeout(3000,()=>s.destroy(Error('host positive timeout')));s.once('error',j);s.once('connect',()=>{s.destroy();r()})})
 const pre="const fs=require('node:fs'),net=require('node:net'),assert=require('node:assert/strict'),crypto=require('node:crypto');const root=__dirname,sock="+JSON.stringify(sock)+";const tcp=(host,port)=>new Promise(r=>{try{const s=net.createConnection({host,port});s.setTimeout(900,()=>{s.destroy();r(false)});s.on('error',()=>r(false));s.on('connect',()=>{s.destroy();r(true)})}catch{r(false)}});"
 fs.writeFileSync(root+'/broker.cjs',pre+`
 const {createSmsIpcBroker}=require('./smsIpc'),{createSmsBrokerBudget}=require('./smsBrokerBudget');
 (async()=>{assert.equal(process.getuid(),61171);assert.equal(await tcp('1.1.1.1',443),false);assert.equal(await tcp('127.0.0.1',Number(fs.readFileSync(root+'/port'))),false);
 const deliver=createSmsBrokerBudget({directory:root+'/ledger',deliver:async({phone})=>{console.log('SYNTHETIC_PROVIDER_CALL');return {accepted:phone!=='+212600000002'}}});
 const b=createSmsIpcBroker({socketPath:sock,key:fs.readFileSync(root+'/shared.key'),deliver});await b.start();process.once('SIGTERM',async()=>{await b.close();process.exit(0)});})().catch(()=>process.exit(1));`,{mode:0o444})
 fs.writeFileSync(root+'/client.cjs',pre+`
 (async()=>{const mode=process.argv[2],deny=fn=>{try{fn();return false}catch(e){return ['EACCES','EPERM','EROFS'].includes(e.code)}};const out={uid:process.getuid()};
 if(mode==='outsider'){out.keyDenied=deny(()=>fs.readFileSync(root+'/shared.key'));out.connectDenied=await new Promise(r=>{const s=net.createConnection(sock);s.once('error',e=>r(e.code==='EACCES'));s.once('connect',()=>{s.destroy();r(false)})});}
 else {const {createSmsIpcDelivery}=require('./smsIpc'),send=createSmsIpcDelivery({socketPath:sock,key:mode==='wrong'?crypto.randomBytes(32):fs.readFileSync(root+'/shared.key')});
 const invoke=async i=>{try{await send({phone:'+2126'+String(i).padStart(8,'0'),code:'012345',signal:AbortSignal.timeout(4500)});return true}catch(e){assert.equal(e.code,'SMS_DELIVERY_UNAVAILABLE');return false}};
 if(mode==='probe'){out.externalDenied=!(await tcp('1.1.1.1',443));out.localAllowed=await tcp('127.0.0.1',Number(fs.readFileSync(root+'/port')));out.privateDenied=deny(()=>fs.readFileSync(root+'/provider-private'));out.ledgerDenied=deny(()=>fs.readdirSync(root+'/ledger'));out.capDenied=deny(()=>fs.writeFileSync(root+'/cap','999'));out.keyDenied=deny(()=>fs.writeFileSync(root+'/shared.key','x'));out.unlinkDenied=deny(()=>fs.unlinkSync(sock));out.sourceDenied=deny(()=>fs.writeFileSync(root+'/smsIpc.js','x'));out.status=Object.fromEntries(fs.readFileSync('/proc/self/status','utf8').split('\\n').filter(x=>/^(CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(s=>s.trim())));}
 else if(mode==='burst'){out.results=await Promise.all(Array.from({length:12},(_,i)=>invoke(i+10)))}
 else out.accepted=await invoke(mode==='reject'?2:1)}
 console.log(JSON.stringify(out));})().catch(()=>process.exit(1));`,{mode:0o444})
 units.add(unit)
 sh('systemd-run',['--quiet','--collect','--unit='+unit,...props([...common,'User=61171','Group=61173','RestrictAddressFamilies=AF_UNIX','ReadWritePaths='+ledger,'RuntimeDirectory='+unit,'RuntimeDirectoryMode=0750','RuntimeDirectoryPreserve=no','Restart=on-failure','RestartSec=3s']),root+'/node',root+'/broker.cjs'])
 const first=await ready();const st=fs.statSync(sock);assert.equal(st.uid,61171);assert.equal(st.gid,61173);assert.equal(st.mode&0o777,0o660);secure(security(first));pass('broker systemd identity, socket permissions, capabilities and seccomp')
 const p=client('probe');assert.equal(p.uid,61172);secure(p.status);for(const k of ['externalDenied','localAllowed','privateDenied','ledgerDenied','capDenied','keyDenied','unlinkDenied','sourceDenied'])assert.equal(p[k],true,k);pass('API egress restricted and cannot access broker ledger, secrets or modify source')
 const o=client('outsider',61174,false);assert(o.keyDenied&&o.connectDenied);assert.equal(client('wrong').accepted,false);assert.equal(slots(),0);pass('outsider and wrong credential denied before spending')
 fs.renameSync(root+'/cap',root+'/cap.disabled');assert.equal(client('good').accepted,false);assert.equal(slots(),0);fs.renameSync(root+'/cap.disabled',root+'/cap');pass('missing cap with unused slots fails closed');
 fs.writeFileSync(ledger+'/unexpected','x');assert.equal(client('good').accepted,false);assert.equal(slots(),0);fs.unlinkSync(ledger+'/unexpected');pass('unexpected ledger entry fails closed');
 assert.equal(client('good').accepted,true);assert.equal(slots(),1);assert.equal(client('reject').accepted,false);assert.equal(slots(),2);pass('accepted and rejected synthetic attempts both reserve irreversible slots')
 sh('systemctl',['kill','--kill-whom=main','--signal=SIGKILL',unit+'.service']);assert.equal(client('dead').accepted,false);assert.equal(slots(),2);const second=await ready(first);secure(security(second));assert(Number(prop('NRestarts'))>=1);pass('SIGKILL failure and automatic recovery preserve ledger')
 const b=client('burst');assert.equal(b.results.filter(Boolean).length<=3,true);while(slots()<5)assert.equal(client('good').accepted,true);assert.equal(slots(),5);assert.equal(client('good').accepted,false);pass('concurrent direct authenticated API calls cannot exceed independent cap')
 sh('systemctl',['restart',unit+'.service']);await ready(second);assert.equal(client('good').accepted,false);assert.equal(slots(),5);pass('controlled restart cannot reset cap')
 const journal=sh('journalctl',['--unit='+unit+'.service','--no-pager','--output=cat']);assert.equal(journal.split('\n').filter(x=>x==='SYNTHETIC_PROVIDER_CALL').length,5);assert(!journal.includes('+212600000002')&&!journal.includes('012345'));pass('exactly five synthetic calls across lifetimes, no OTP or destination in broker journal')
 fs.renameSync(root+'/cap',root+'/cap.disabled');assert.equal(client('good').accepted,false);assert.equal(slots(),5);pass('missing immutable cap fails closed')
}
async function cleanup(){
 for(const n of units)spawnSync('systemctl',['stop',n+'.service'])
 if(loop)await new Promise(r=>loop.close(r))
 for(const n of users.reverse())sh('userdel',[n])
 for(const n of groups.reverse())if(spawnSync('getent',['group',n]).status===0)sh('groupdel',[n])
 assert(!fs.existsSync(runtime))
 for(const id of [61171,61172,61173,61174]){assert.equal(spawnSync('getent',['passwd',String(id)]).status,2);assert.equal(spawnSync('getent',['group',String(id)]).status,2)}
 fs.rmSync(root,{recursive:true,force:true});assert(!fs.existsSync(root))
}
(async()=>{let ok=false;try{await main();ok=true}finally{await cleanup()}if(ok){pass('owned units identities runtime and ledger cleaned');console.log(JSON.stringify({status:'PASS',checks:checks.length,syntheticCalls:5,realSms:0}))}})().catch(e=>{console.error(e.stack);process.exitCode=1})
