'use strict'
// Disposable iximiuz-only systemd acceptance; no application route activation.
const {createAddressReconciler,resolveGoogleA,normalize}=require('./google-address-refresh.cjs')
const fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),net=require('node:net'),dns=require('node:dns/promises'),{spawnSync}=require('node:child_process')
const work=__dirname,root=fs.mkdtempSync('/run/jomla-e4b2b-code-'),unit='jomla-e4b2b-'+root.split('-').pop(),runtime='/run/'+unit,sock=runtime+'/keys.sock'
const checks=[],observations={},units=new Set(),users=[],groups=[];let loopback
function pass(name,details={}){checks.push({name,pass:true,...details});console.log('PASS '+name)}
function sh(cmd,args,timeout=15000){const r=spawnSync(cmd,args,{encoding:'utf8',timeout});assert.ifError(r.error);assert.equal(r.status,0,cmd+': '+r.stderr.trim());return r.stdout.trim()}
function prop(name){return sh('systemctl',['show',unit+'.service','--value','--property='+name])}
const props=items=>items.map(x=>'--property='+x)
const common=['NoNewPrivileges=yes','PrivateTmp=yes','ProtectSystem=strict','ProtectHome=yes','CapabilityBoundingSet=','RestrictSUIDSGID=yes','LockPersonality=yes','RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','SystemCallFilter=@system-service','UMask=0077','KillMode=control-group','TimeoutStopSec=10','IPAccounting=yes','IPAddressDeny=any']
function client(mode,uid=61162,group=true){const name=unit+'-client-'+crypto.randomBytes(3).toString('hex');units.add(name);const p=[...common,'User='+uid,'Group='+uid,'IPAddressAllow=localhost'];if(group)p.push('SupplementaryGroups=61163');const out=sh('systemd-run',['--quiet','--wait','--pipe','--collect','--unit='+name,...props(p),root+'/node',root+'/client.cjs',mode],16000);units.delete(name);return JSON.parse(out)}
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function ready(old='0'){for(let i=0;i<100;i++){const pid=prop('MainPID');if(pid!=='0'&&pid!==old&&fs.existsSync(sock))return pid;await delay(100)}throw Error('broker readiness timeout')}
async function main(){
 assert.equal(process.getuid(),0);assert.equal(process.platform,'linux');assert(process.version.startsWith('v24.22.1'))
 for(const id of [61161,61162,61163,61164]){assert.equal(spawnSync('getent',['passwd',String(id)]).status,2);assert.equal(spawnSync('getent',['group',String(id)]).status,2)}
 for(const [gid,tag] of [[61162,'api'],[61163,'ipc'],[61164,'out']]){const name=unit+'-'+tag;assert.equal(spawnSync('getent',['group',name]).status,2);sh('groupadd',['--gid',String(gid),name]);groups.push(name)}
 for(const [uid,gid,tag] of [[61161,61163,'broker'],[61162,61162,'api'],[61164,61164,'out']]){const name=unit+'-'+tag;assert.equal(spawnSync('getent',['passwd',name]).status,2);sh('useradd',['--system','--uid',String(uid),'--gid',String(gid),'--no-create-home','--home-dir','/nonexistent','--shell','/usr/sbin/nologin',name]);users.push(name)}
 fs.chmodSync(root,0o755);fs.copyFileSync(process.execPath,root+'/node');fs.chmodSync(root+'/node',0o555)
 for(const f of ['googleKeyIpc','googleKeyResolver']){fs.copyFileSync(work+'/backend/services/'+f+'.js',root+'/'+f+'.js');fs.chmodSync(root+'/'+f+'.js',0o444)}
 const key=crypto.randomBytes(32);fs.writeFileSync(root+'/shared.key',key,{mode:0o440});fs.chownSync(root+'/shared.key',0,61163);fs.chmodSync(root+'/shared.key',0o440);key.fill(0)
 fs.writeFileSync(root+'/broker-only','synthetic isolation marker',{mode:0o400});fs.chownSync(root+'/broker-only',61161,61163)
 const ips=normalize(await resolveGoogleA()).addresses
 assert(ips.length>=2,'two distinct current DNS A records required')
 const [ip,alternate]=ips
 await new Promise((r,j)=>{const s=net.createConnection({host:alternate,port:443});s.setTimeout(3000,()=>s.destroy(Error('alternate positive control timeout')));s.once('error',j);s.once('connect',()=>{s.destroy();r()})})
 observations.alternateHostPositive=true
 await new Promise((r,j)=>{const s=net.createConnection({host:ip,port:443});s.setTimeout(3000,()=>s.destroy(Error('positive control timeout')));s.once('error',j);s.once('connect',()=>{s.destroy();r()})})
 await new Promise((r,j)=>{const s=net.createConnection({host:'1.1.1.1',port:443});s.setTimeout(3000,()=>s.destroy(Error('unrelated egress positive control timeout')));s.once('error',j);s.once('connect',()=>{s.destroy();r()})})
 observations.hostPositiveControls={googleIp443:true,unrelatedIp443:true}
 const url='https://www.googleapis.com/oauth2/v3/certs',res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6000)});assert.equal(res.status,200)
 const data=await res.json(),keys=data.keys.map(k=>({kid:k.kid,kty:'RSA',alg:'RS256',use:'sig',n:k.n,e:k.e}));assert(keys.length>0)
 fs.writeFileSync(root+'/hosts','127.0.0.1 localhost\n::1 localhost\n'+ip+' www.googleapis.com\n',{mode:0o444})
 fs.writeFileSync(root+'/public.json',JSON.stringify({keys,ip,otherIp:alternate}),{mode:0o444})
 loopback=net.createServer(s=>s.destroy());await new Promise(r=>loopback.listen(0,'127.0.0.1',r));fs.writeFileSync(root+'/port',String(loopback.address().port),{mode:0o444})
 const preamble="const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),net=require('node:net');const root=__dirname,sock="+JSON.stringify(sock)+";const {createGoogleKeyIpcBroker,createGoogleKeyIpcResolver}=require('./googleKeyIpc');const status=()=>Object.fromEntries(fs.readFileSync('/proc/self/status','utf8').split('\\n').filter(x=>/^(Uid|Gid|CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(x=>x.trim())));const tcp=(host,port)=>new Promise(r=>{const s=net.createConnection({host,port});s.setTimeout(1000,()=>{s.destroy();r(false)});s.on('error',()=>r(false));s.on('connect',()=>{s.destroy();r(true)})});"
 const broker=[
 "const {createGoogleKeyResolver,JWKS_URL}=require('./googleKeyResolver');",
 "(async()=>{assert.equal(process.getuid(),61161);let requests=0;",
 "const r=createGoogleKeyResolver({fetchImpl:async(url,options)=>{assert.equal(url,JWKS_URL);requests++;const res=await fetch(url,options);console.log(JSON.stringify({event:'upstream',requests,status:res.status,exactUrl:res.url===JWKS_URL,redirected:res.redirected}));return res}});",
 "const info=JSON.parse(fs.readFileSync(root+'/public.json'));assert.equal(await tcp('1.1.1.1',443),false);assert.equal(await tcp(info.otherIp,443),false);assert.equal(await tcp(info.ip,443),true);console.log(JSON.stringify({event:'security',status:status(),nonGoogleEgressDenied:true,otherGoogleIpDenied:true,currentGoogleIpAllowed:true}));",
 "const b=createGoogleKeyIpcBroker({socketPath:sock,key:fs.readFileSync(root+'/shared.key'),resolveKey:r});await b.start();console.log(JSON.stringify({event:'ready'}));",
 "process.once('SIGTERM',async()=>{await b.close();process.exit(0)});})().catch(e=>{console.error('BROKER_FAILED',e.name,e.code);process.exit(1)});"
 ].join('\n')
 fs.writeFileSync(root+'/broker.cjs',preamble+broker,{mode:0o444})
 const cli=[
 "(async()=>{const mode=process.argv[2],out={uid:process.getuid(),status:status()};const deny=fn=>{try{fn();return false}catch(e){return ['EACCES','EPERM','EROFS'].includes(e.code)}};",
 "if(mode==='outsider'){out.keyDenied=deny(()=>fs.readFileSync(root+'/shared.key'));out.connectDenied=await new Promise(r=>{const s=net.createConnection(sock);s.once('error',e=>r(e.code==='EACCES'));s.once('connect',()=>{s.destroy();r(false)})})}",
 "else{const secret=mode==='wrong'?crypto.randomBytes(32):fs.readFileSync(root+'/shared.key');const r=createGoogleKeyIpcResolver({socketPath:sock,key:secret}),info=JSON.parse(fs.readFileSync(root+'/public.json')),kid=info.keys[0].kid;",
 "if(mode==='dead'||mode==='wrong'){try{await r(kid);out.refused=false}catch(e){out.refused=e.code==='GOOGLE_KEYS_UNAVAILABLE'&&e.status===503}}",
 "else{const key=await r(kid);assert.deepEqual(key,info.keys[0]);out.keyMatches=true;out.rsaBits=crypto.createPublicKey({key:{kty:key.kty,n:key.n,e:key.e},format:'jwk'}).asymmetricKeyDetails.modulusLength;out.keyDigests=[];",
 "for(const k of info.keys){assert.deepEqual(await r(k.kid),k);out.keyDigests.push(crypto.createHash('sha256').update(JSON.stringify(k)).digest('hex'))}",
 "out.unknownNull=await r('jomla_unknown_20261201')===null;out.invalidNull=await r('https://evil.example')===null;",
 "out.googleDirectDenied=!(await tcp(info.ip,443));out.alternateGoogleDirectDenied=!(await tcp(info.otherIp,443));out.loopbackAllowed=await tcp('127.0.0.1',Number(fs.readFileSync(root+'/port','utf8')));out.otherEgressDenied=!(await tcp('1.1.1.1',443));",
 "out.brokerFileDenied=deny(()=>fs.readFileSync(root+'/broker-only'));out.keyWriteDenied=deny(()=>fs.writeFileSync(root+'/shared.key','x'));out.unlinkDenied=deny(()=>fs.unlinkSync(sock));out.sourceWriteDenied=deny(()=>fs.writeFileSync(root+'/googleKeyIpc.js','x'));}}",
 "console.log(JSON.stringify(out));})().catch(e=>{console.error('CLIENT_FAILED',e.name,e.code,e.message);process.exit(1)});"
 ].join('\n')
 fs.writeFileSync(root+'/client.cjs',preamble+cli,{mode:0o444})

 // All service names and paths are generated by this disposable harness.
 const controller=unit+'-controller',control=controller+'.service',brokerService=unit+'.service'
 units.add(unit);units.add(controller)
 fs.copyFileSync(work+'/google-address-refresh.cjs',root+'/google-address-refresh.cjs');fs.chmodSync(root+'/google-address-refresh.cjs',0o444)
 fs.writeFileSync(root+'/controller.lock','',{mode:0o600,flag:'wx'})
 const config={unit,controller,root,runtime,sock,ip,alternate,keys,common}
 fs.writeFileSync(root+'/controller.json',JSON.stringify(config),{mode:0o400})
 const fixture=(address)=>{const f=root+'/dns-fixture.next';fs.writeFileSync(f,JSON.stringify(address?[{address,ttl:15}]:null),{mode:0o600,flag:'wx'});fs.renameSync(f,root+'/dns-fixture.json')}
 fixture(ip)
 const controllerCode="'use strict'\nconst fs=require('node:fs'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto')\nconst {createAddressReconciler}=require('./google-address-refresh.cjs')\nconst c=JSON.parse(fs.readFileSync(__dirname+'/controller.json','utf8'))\nassert.equal(process.getuid(),0);assert.equal(c.root,__dirname);assert(/^\\/run\\/jomla-e4b2b-code-[A-Za-z0-9]+$/.test(c.root))\nassert.equal(c.controller,c.unit+'-controller')\nconst svc=c.unit+'.service',delay=ms=>new Promise(r=>setTimeout(r,ms))\nfunction sh(cmd,args,timeout=12000){const r=spawnSync(cmd,args,{encoding:'utf8',timeout});assert.ifError(r.error);assert.equal(r.status,0,cmd+' failed');return r.stdout.trim()}\nconst prop=n=>sh('systemctl',['show',svc,'--value','--property='+n])\nconst props=a=>a.map(x=>'--property='+x)\nasync function stop(){\n if(prop('LoadState')!=='not-found')sh('systemctl',['stop',svc])\n for(let i=0;i<40&&prop('LoadState')!=='not-found';i++)await delay(100)\n assert.equal(prop('LoadState'),'not-found');assert(!fs.existsSync(c.runtime));assert(!fs.existsSync(c.sock));return true\n}\nasync function launch(address){\n assert([c.ip,c.alternate].includes(address));assert.equal(prop('LoadState'),'not-found');assert(!fs.existsSync(c.runtime))\n const other=address===c.ip?c.alternate:c.ip\n const write=(name,data)=>{const f=c.root+'/'+name+'.next';fs.writeFileSync(f,data,{mode:0o444,flag:'wx'});fs.chmodSync(f,0o444);fs.renameSync(f,c.root+'/'+name)}\n write('hosts','127.0.0.1 localhost\\n::1 localhost\\n'+address+' www.googleapis.com\\n');write('public.json',JSON.stringify({keys:c.keys,ip:address,otherIp:other}))\n sh('systemd-run',['--quiet','--collect','--unit='+c.unit,...props([...c.common,'User=61161','Group=61163','IPAddressAllow='+address,'BindReadOnlyPaths='+c.root+'/hosts:/etc/hosts','RuntimeDirectory='+c.unit,'RuntimeDirectoryMode=0750','RuntimeDirectoryPreserve=no','BindsTo='+c.controller+'.service','After='+c.controller+'.service','Restart=no','RuntimeMaxSec=90']),c.root+'/node',c.root+'/broker.cjs'])\n for(let i=0;i<60;i++){if(prop('MainPID')!=='0'&&fs.existsSync(c.sock))return true;await delay(100)}\n return false\n}\nasync function check(address){\n if(![address,address+'/32'].includes(prop('IPAddressAllow')))return false\n // Same immutable client as preceding native acceptance, distinct sandbox identity.\n const name=c.unit+'-check-'+crypto.randomBytes(4).toString('hex')\n const out=sh('systemd-run',['--quiet','--wait','--pipe','--collect','--unit='+name,...props([...c.common,'User=61162','Group=61162','SupplementaryGroups=61163','IPAddressAllow=localhost','RuntimeMaxSec=12']),c.root+'/node',c.root+'/client.cjs','good'],14000)\n const x=JSON.parse(out);return x.keyMatches&&x.googleDirectDenied&&x.alternateGoogleDirectDenied&&x.otherEgressDenied&&x.loopbackAllowed\n}\nconst reconciler=createAddressReconciler({resolveRecords:async()=>{const x=JSON.parse(fs.readFileSync(c.root+'/dns-fixture.json','utf8'));if(x===null)throw Error('simulated DNS outage');return x},stop,launch,check})\n;(async()=>{while(true){\n const r=await reconciler.reconcile()\n if(r.state!=='not_due')console.log(JSON.stringify({event:'tick',state:r.state,address:r.address,pid:process.pid,at:Number(process.hrtime.bigint()/1000000n)}))\n if(r.state==='locked')throw Error('STOP_UNCONFIRMED')\n sh('systemd-notify',['WATCHDOG=1'],3000)\n await delay(500)\n}})().catch(()=>{console.error('CONTROLLER_FAILED');process.exit(1)})\n"
 fs.writeFileSync(root+'/controller.cjs',controllerCode,{mode:0o400})
 const cprop=n=>sh('systemctl',['show',control,'--value','--property='+n])
 const brokerGone=()=>prop('LoadState')==='not-found'&&!fs.existsSync(runtime)&&!fs.existsSync(sock)
 const wait=async(fn,label,ms=45000)=>{const until=Date.now()+ms;while(Date.now()<until){const v=await fn();if(v)return v;await delay(150)}throw Error(label+' timeout')}
 const records=()=>sh('journalctl',['--unit='+control,'--no-pager','--output=cat']).split('\n').filter(l=>l.startsWith('{"event":"tick"')).map(JSON.parse)
 const ticks=(state,after=0)=>records().slice(after).find(x=>x.state===state)
 const nativeHealth=address=>{assert([address,address+'/32'].includes(prop('IPAddressAllow')));const x=client('good');assert(x.keyMatches&&x.googleDirectDenied&&x.alternateGoogleDirectDenied&&x.otherEgressDenied&&x.loopbackAllowed);for(const k of ['CapEff','CapBnd'])assert.equal(x.status[k],'0000000000000000');assert.equal(x.status.NoNewPrivs,'1');assert.equal(x.status.Seccomp,'2');return x}
 sh('systemd-run',['--quiet','--collect','--unit='+controller,...props(['Type=exec','NotifyAccess=all','WatchdogSec=15s','WatchdogSignal=SIGKILL','Restart=on-failure','RestartSec=8s','StartLimitIntervalSec=90','StartLimitBurst=5','KillMode=control-group','TimeoutStopSec=5s','RuntimeMaxSec=150','UMask=0077','NoNewPrivileges=yes']),'/usr/bin/flock','--nonblock','--no-fork',root+'/controller.lock',root+'/node',root+'/controller.cjs'])
 await wait(()=>ticks('started'),'first scheduled start')
 const firstPid=cprop('MainPID');assert.notEqual(firstPid,'0');nativeHealth(ip)
 assert(sh('systemctl',['show',brokerService,'--value','--property=BindsTo']).split(' ').includes(control))
 assert(sh('systemctl',['show',brokerService,'--value','--property=After']).split(' ').includes(control))
 pass('native controller schedules first reconciliation using real monotonic clock; broker bound to controller')
 const lockProbe=spawnSync('/usr/bin/flock',['--nonblock',root+'/controller.lock','/usr/bin/true'],{timeout:2000});assert.equal(lockProbe.status,1);pass('second process cannot acquire controller lock')
 const bpid=prop('MainPID');await wait(()=>ticks('retained'),'scheduled healthy retention',35000);assert.equal(prop('MainPID'),bpid)
 pass('real-time periodic reconciliation retains healthy broker without restart')
 let mark=records().length;fixture(alternate)
 await wait(()=>ticks('rotated',mark),'scheduled address rotation',35000);nativeHealth(alternate)
 pass('scheduled DNS subset change rotates actual TLS broker and retains API isolation')
 mark=records().length;fixture(null)
 await wait(()=>ticks('dns_unavailable',mark),'scheduled DNS outage',35000);assert(brokerGone());assert(client('dead').refused)
 pass('scheduled simulated DNS outage shuts down actual broker and refuses IPC')
 mark=records().length;fixture(ip)
 await wait(()=>ticks('started',mark),'scheduled DNS recovery',25000);nativeHealth(ip)
 pass('scheduled recovery restores real Google keys without manual reconciliation')
 mark=records().length;const oldController=cprop('MainPID');const oldBroker=prop('MainPID')
 sh('systemctl',['kill','--kill-whom=main','--signal=SIGKILL',control])
 await wait(brokerGone,'broker bound stop after controller kill',7000);assert(client('dead').refused)
 await wait(()=>cprop('MainPID')!=='0'&&cprop('MainPID')!==oldController&&ticks('started',mark),'controller restart',30000);assert.notEqual(prop('MainPID'),oldBroker);nativeHealth(ip)
 pass('actual controller SIGKILL closes broker and IPC before automatic recovery')
 mark=records().length;const stalled=cprop('MainPID')
 sh('systemctl',['kill','--kill-whom=main','--signal=SIGSTOP',control])
 await wait(brokerGone,'watchdog broker stop',23000);assert(client('dead').refused)
 await wait(()=>cprop('MainPID')!=='0'&&cprop('MainPID')!==stalled&&ticks('started',mark),'watchdog recovery',30000);nativeHealth(ip)
 const j=sh('journalctl',['--unit='+control,'--no-pager','--output=cat']);assert(/watchdog/i.test(j))
 pass('actual controller hang triggers systemd watchdog, broker shutdown and fresh recovery')
 const rec=sh('journalctl',['--unit='+brokerService,'--no-pager','--output=cat']).split('\n').filter(l=>l.startsWith('{"event"')).map(JSON.parse)
 const upstream=rec.filter(x=>x.event==='upstream'),security=rec.filter(x=>x.event==='security')
 assert(upstream.length>=5&&upstream.every(x=>x.status===200&&x.exactUrl&&!x.redirected&&x.requests===1));assert(security.every(x=>x.nonGoogleEgressDenied&&x.otherGoogleIpDenied&&x.currentGoogleIpAllowed))
 observations.controller={realClock:true,syntheticDnsSubsetAndOutage:true,watchdogSec:15,lockExclusive:true,ticks:records(),upstream,securityLifetimes:security.length,controllerRestarts:Number(cprop('NRestarts'))}
 pass('all observed broker lifetimes use exact Google TLS and single-address egress')
 sh('systemctl',['stop',control]);await wait(brokerGone,'final broker stop',10000)
 assert(client('dead').refused);pass('controller stop propagates to broker and removes socket')
 observations.sourceDigests=Object.fromEntries(['googleKeyIpc','googleKeyResolver'].map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(root+'/'+f+'.js')).digest('hex')]))

}
main().catch(e=>{console.error(e.stack);observations.error=e.message;process.exitCode=1}).finally(async()=>{
 if(loopback)await new Promise(r=>loopback.close(r))
 for(const n of [...units].reverse()){spawnSync('systemctl',['stop',n+'.service']);spawnSync('systemctl',['reset-failed',n+'.service'])}
 assert(!fs.existsSync(runtime),'runtime cleanup')
 const left=sh('ps',['-eo','uid=,args=']).split('\n').filter(x=>/^\s*(61161|61162|61164)\s/.test(x));assert.equal(left.length,0,'test process cleanup')
 for(const name of users.reverse())sh('userdel',[name])
 for(const name of groups.reverse()){const found=spawnSync('getent',['group',name]);if(found.status===0)sh('groupdel',[name]);else assert.equal(found.status,2)}
 for(const id of [61161,61162,61163,61164]){assert.equal(spawnSync('getent',['passwd',String(id)]).status,2);assert.equal(spawnSync('getent',['group',String(id)]).status,2)}
 assert(root.startsWith('/run/jomla-e4b2b-code-'));fs.rmSync(root,{recursive:true,force:true})
 const out={status:process.exitCode?'FAIL':'PASS',node:process.version,kernel:os.release(),checks,observations,cleanup:{temporaryAccountsRemoved:true,testProcesses:left.length,runtimeRemoved:!fs.existsSync(runtime),codeAndSecretRemoved:!fs.existsSync(root)},limits:['unwired prototype; no OAuth login or ID token','API-equivalent systemd sandbox client, not production API service','real-time scheduled lab controller; DNS subset/outage synthetic, root-owned orchestration; no production installation or strict TTL lease proof','no production or UI changes']}
 fs.writeFileSync(work+'/summary.json',JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out))
})
