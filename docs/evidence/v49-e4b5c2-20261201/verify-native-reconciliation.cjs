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
 units.add(unit)
 const launch=address=>sh('systemd-run',['--quiet','--collect','--unit='+unit,...props([...common,'User=61161','Group=61163','IPAddressAllow='+address,'BindReadOnlyPaths='+root+'/hosts:/etc/hosts','RuntimeDirectory='+unit,'RuntimeDirectoryMode=0750','RuntimeDirectoryPreserve=no','Restart=on-failure','RestartSec=3s','StartLimitIntervalSec=60','StartLimitBurst=5','RuntimeMaxSec=180']),root+'/node',root+'/broker.cjs'])
 launch(ip)
 const first=await ready();let st=fs.lstatSync(sock),dir=fs.lstatSync(runtime)
 assert(st.isSocket());assert.equal(st.uid,61161);assert.equal(st.gid,61163);assert.equal(st.mode&0o777,0o660)
 assert.equal(dir.uid,61161);assert.equal(dir.gid,61163);assert.equal(dir.mode&0o777,0o750)
 pass('systemd starts broker with owned 0750 RuntimeDirectory and 0660 Unix socket')
 const good=client('good');assert(good.keyMatches&&good.rsaBits>=2048&&good.unknownNull&&good.invalidNull)
 pass('distinct API identity retrieves live Google RSA keys via authenticated IPC',{keys:good.keyDigests.length})
 assert.equal(good.uid,61162)
 const bs=Object.fromEntries(fs.readFileSync('/proc/'+first+'/status','utf8').split('\n').filter(x=>/^(Uid|Gid|CapEff|CapBnd|NoNewPrivs|Seccomp):/.test(x)).map(x=>x.split(':').map(x=>x.trim())))
 for(const s of [bs,good.status]){assert.equal(s.CapEff,'0000000000000000');assert.equal(s.CapBnd,'0000000000000000');assert.equal(s.NoNewPrivs,'1');assert.equal(s.Seccomp,'2')}
 pass('separate identities retain zero capabilities no-new-privileges and seccomp',{broker:bs,client:good.status})
 assert(good.googleDirectDenied&&good.alternateGoogleDirectDenied&&good.otherEgressDenied&&good.loopbackAllowed)
 pass('API localhost egress succeeds while real Google address and other Internet egress are denied')
 assert(good.brokerFileDenied&&good.keyWriteDenied&&good.unlinkDenied&&good.sourceWriteDenied)
 pass('API cannot read broker-private file rewrite credential unlink socket or modify source')
 const outsider=client('outsider',61164,false);assert(outsider.keyDenied&&outsider.connectDenied);pass('unrelated UID cannot read credential or connect')
 assert(client('wrong').refused);pass('incorrect HMAC fails closed despite authorized filesystem group')
 observations.unitProperties=sh('systemctl',['show',unit+'.service','--property=User,Group,NoNewPrivileges,ProtectSystem,ProtectHome,PrivateTmp,CapabilityBoundingSet,RestrictSUIDSGID,RestrictAddressFamilies,SystemCallFilter,IPAddressAllow,IPAddressDeny,Restart,RestartUSec,RuntimeDirectory,RuntimeDirectoryMode,RuntimeDirectoryPreserve,KillMode'])
 observations.keyDigests=good.keyDigests
 sh('systemctl',['kill','--kill-whom=main','--signal=SIGKILL',unit+'.service'])
 assert(client('dead').refused);pass('actual SIGKILL produces fail-closed lookup during restart delay')
 const second=await ready(first);assert.notEqual(second,first);assert(Number(prop('NRestarts'))>=1)
 const recovered=client('good');assert(recovered.keyMatches&&recovered.googleDirectDenied&&recovered.loopbackAllowed)
 st=fs.lstatSync(sock);assert(st.isSocket());assert.equal(st.uid,61161);assert.equal(st.gid,61163);assert.equal(st.mode&0o777,0o660)
 pass('automatic restart restores authenticated lookup and safe socket lifecycle without widening API egress')
 sh('systemctl',['restart',unit+'.service']);assert.notEqual(await ready(second),second);assert(client('good').keyMatches)
 pass('second controlled restart restores lookup with fresh resolver')
 const journal=sh('journalctl',['--unit='+unit+'.service','--no-pager','--output=cat'])
 const records=journal.split('\n').filter(l=>l.startsWith('{"event"')).map(l=>JSON.parse(l)),upstream=records.filter(x=>x.event==='upstream'),security=records.filter(x=>x.event==='security')
 assert.equal(upstream.length,3);for(const r of upstream){assert.equal(r.requests,1);assert.equal(r.status,200);assert(r.exactUrl);assert.equal(r.redirected,false)}
 assert.equal(security.length,3);assert(security.every(r=>r.nonGoogleEgressDenied))
 observations.upstream=upstream;observations.googleIp=ip
 assert(security.every(x=>x.otherGoogleIpDenied&&x.currentGoogleIpAllowed))
 assert([ip,ip+'/32'].includes(prop('IPAddressAllow')));pass('first broker only permits first selected Google A address; alternate denied')
 let now=1000,answer=[{address:ip,ttl:10}],dnsFailed=false,launches=[],confirmedStops=0
 const reconcile=createAddressReconciler({
  clock:()=>now,
  resolveRecords:async()=>{if(dnsFailed)throw Error('simulated DNS failure');return answer},
  stop:async()=>{
   if(prop('LoadState')!=='not-found')sh('systemctl',['stop',unit+'.service'])
   for(let i=0;i<40&&prop('LoadState')!=='not-found';i++)await delay(100)
   assert.equal(prop('LoadState'),'not-found');assert(!fs.existsSync(runtime));assert(!fs.existsSync(sock))
   assert(client('dead').refused);confirmedStops++;return true
  },
  launch:async address=>{
   assert([ip,alternate].includes(address));assert.equal(prop('LoadState'),'not-found');assert(!fs.existsSync(runtime))
   const other=address===ip?alternate:ip
   fs.writeFileSync(root+'/hosts.next','127.0.0.1 localhost\n::1 localhost\n'+address+' www.googleapis.com\n',{mode:0o444,flag:'wx'});fs.renameSync(root+'/hosts.next',root+'/hosts')
   fs.writeFileSync(root+'/public.json.next',JSON.stringify({keys,ip:address,otherIp:other}),{mode:0o444,flag:'wx'});fs.renameSync(root+'/public.json.next',root+'/public.json')
   launch(address);await ready();launches.push(address);return true
  },
  check:async address=>{
   assert([address,address+'/32'].includes(prop('IPAddressAllow')))
   const x=client('good');assert(x.keyMatches&&x.googleDirectDenied&&x.alternateGoogleDirectDenied&&x.otherEgressDenied&&x.loopbackAllowed)
   return true
  }
 })
 const firstAuto=await reconcile.reconcile();assert.equal(firstAuto.state,'started');assert.equal(firstAuto.address,ip)
 pass('reconciler stops existing native unit and starts exactly one verified address')
 assert.equal((await reconcile.reconcile()).state,'not_due');assert.equal(launches.length,1)
 now+=10000;assert.equal((await reconcile.reconcile()).state,'retained');assert.equal(launches.length,1)
 pass('reconciler retains healthy broker and avoids premature or unnecessary restart')
 now+=10000;answer=[{address:alternate,ttl:10}]
 const switched=await reconcile.reconcile();assert.equal(switched.state,'rotated');assert.equal(switched.address,alternate)
 pass('changed synthetic DNS subset triggers native TLS and IPC rotation without union allowlist')
 now+=10000;dnsFailed=true;assert.equal((await reconcile.reconcile()).state,'dns_unavailable');assert.equal(prop('LoadState'),'not-found');assert(client('dead').refused)
 pass('simulated DNS outage stops real broker and returns sanitized unavailable')
 now+=5000;dnsFailed=false;answer=[{address:ip,ttl:10}]
 const restored=await reconcile.reconcile();assert.equal(restored.state,'started');assert.equal(restored.address,ip);assert.deepEqual(launches,[ip,alternate,ip])
 pass('bounded subsequent reconciliation recovers real broker after DNS availability returns')
 const rec=sh('journalctl',['--unit='+unit+'.service','--no-pager','--output=cat']).split('\n').filter(l=>l.startsWith('{"event"')).map(JSON.parse)
 const newUp=rec.filter(x=>x.event==='upstream'),newSec=rec.filter(x=>x.event==='security')
 assert.equal(newUp.length,6);assert(newUp.every(x=>x.status===200&&x.exactUrl&&!x.redirected&&x.requests===1))
 assert.equal(newSec.length,6);assert(newSec.every(x=>x.nonGoogleEgressDenied&&x.otherGoogleIpDenied&&x.currentGoogleIpAllowed))
 observations.reconciliation={actualDnsCandidates:ips.length,syntheticDnsSubsets:true,simulatedClock:true,launches,confirmedStops,actualTls:true,upstream:newUp,apiBothDenied:true}
 pass('six native broker lifetimes retain single-address isolation and exact Google JWKS TLS')
 sh('systemctl',['stop',unit+'.service']);assert(!fs.existsSync(runtime));pass('graceful stop removes socket and complete runtime directory')
 observations.sourceDigests=Object.fromEntries(['googleKeyIpc','googleKeyResolver'].map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(root+'/'+f+'.js')).digest('hex')]))
}
main().catch(e=>{console.error(e.stack);observations.error=e.message;process.exitCode=1}).finally(async()=>{
 if(loopback)await new Promise(r=>loopback.close(r))
 for(const n of units){spawnSync('systemctl',['stop',n+'.service']);spawnSync('systemctl',['reset-failed',n+'.service'])}
 assert(!fs.existsSync(runtime),'runtime cleanup')
 const left=sh('ps',['-eo','uid=,args=']).split('\n').filter(x=>/^\s*(61161|61162|61164)\s/.test(x));assert.equal(left.length,0,'test process cleanup')
 for(const name of users.reverse())sh('userdel',[name])
 for(const name of groups.reverse()){const found=spawnSync('getent',['group',name]);if(found.status===0)sh('groupdel',[name]);else assert.equal(found.status,2)}
 for(const id of [61161,61162,61163,61164]){assert.equal(spawnSync('getent',['passwd',String(id)]).status,2);assert.equal(spawnSync('getent',['group',String(id)]).status,2)}
 assert(root.startsWith('/run/jomla-e4b2b-code-'));fs.rmSync(root,{recursive:true,force:true})
 const out={status:process.exitCode?'FAIL':'PASS',node:process.version,kernel:os.release(),checks,observations,cleanup:{temporaryAccountsRemoved:true,testProcesses:left.length,runtimeRemoved:!fs.existsSync(runtime),codeAndSecretRemoved:!fs.existsSync(root)},limits:['unwired prototype; no OAuth login or ID token','API-equivalent systemd sandbox client, not production API service','manual reconcile invocations with real service adapters, simulated DNS subsets/outage and monotonic clock; no timer or installed production controller','no production or UI changes']}
 fs.writeFileSync(work+'/summary.json',JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out))
})
