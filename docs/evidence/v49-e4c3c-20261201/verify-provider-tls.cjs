'use strict'
// Disposable systemd lab only. TLS handshake, no HTTP request, no credentials.
const fs=require('node:fs'),assert=require('node:assert/strict'),dns=require('node:dns/promises'),net=require('node:net'),tls=require('node:tls'),{spawnSync}=require('node:child_process')
const HOST='api.envoisms.ma'
assert.equal(process.getuid(),0);assert.equal(process.argv[2],'--disposable-lab')
assert.equal(process.version,'v24.22.1')
const root=fs.mkdtempSync('/opt/jomla-sms-tls-'),unit='jomla-sms-tls-'+root.split('-').pop()
const common=['DynamicUser=yes','NoNewPrivileges=yes','PrivateTmp=yes','ProtectSystem=strict','ProtectHome=yes','CapabilityBoundingSet=','RestrictSUIDSGID=yes','LockPersonality=yes','SystemCallFilter=@system-service','RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6','IPAddressDeny=any','UMask=0077']
const check=async(ip)=>new Promise(r=>{const s=net.createConnection({host:ip,port:443});s.setTimeout(1500,()=>{s.destroy();r(false)});s.on('error',()=>r(false));s.on('connect',()=>{s.destroy();r(true)})})
async function main(){
 const {address}=await dns.lookup(HOST,{family:4})
 assert.equal(net.isIP(address),4);assert.notEqual(address,'1.1.1.1')
 assert(await check('1.1.1.1'),'unrelated host positive control failed')
 assert(await check(address),'provider TCP positive control failed')
 fs.chmodSync(root,0o755);fs.copyFileSync(process.execPath,root+'/node');fs.chmodSync(root+'/node',0o555)
 fs.writeFileSync(root+'/probe.cjs',`
 const net=require('node:net'),tls=require('node:tls'),fs=require('node:fs'),assert=require('node:assert/strict')
 const ip=process.argv[2],host='api.envoisms.ma'
 const tcp=()=>new Promise(r=>{const s=net.createConnection({host:'1.1.1.1',port:443});s.setTimeout(1200,()=>{s.destroy();r(false)});s.on('error',()=>r(false));s.on('connect',()=>{s.destroy();r(true)})})
 const handshake=(name)=>new Promise(r=>{const s=tls.connect({host:ip,port:443,servername:name,rejectUnauthorized:true,minVersion:'TLSv1.2'});s.setTimeout(3000,()=>{s.destroy();r(false)});s.once('error',()=>r(false));s.once('secureConnect',()=>{const result=s.authorized&&['TLSv1.2','TLSv1.3'].includes(s.getProtocol());s.end();r(result)})})
 ;(async()=>{const out={providerTls:await handshake(host),wrongHostnameDenied:!(await handshake('invalid.example')),unrelatedDenied:!(await tcp())}
 const status=fs.readFileSync('/proc/self/status','utf8');out.zeroCaps=/^CapEff:\\s+0000000000000000$/m.test(status)&&/^CapBnd:\\s+0000000000000000$/m.test(status);out.seccomp=/^Seccomp:\\s+2$/m.test(status);out.noNewPrivs=/^NoNewPrivs:\\s+1$/m.test(status);out.distinctUid=process.getuid()!==0;console.log(JSON.stringify(out));})().catch(()=>process.exit(1))
 `,{mode:0o444})
 const r=spawnSync('systemd-run',['--quiet','--wait','--pipe','--collect','--unit='+unit,...common.map(x=>'--property='+x),'--property=IPAddressAllow='+address,root+'/node',root+'/probe.cjs',address],{encoding:'utf8',timeout:20000})
 assert.ifError(r.error);assert.equal(r.status,0,r.stderr)
 const result=JSON.parse(r.stdout.trim());for(const [k,v] of Object.entries(result))assert.equal(v,true,k)
 console.log(JSON.stringify({status:'PASS',host:HOST,checks:result,httpRequests:0,credentialsSent:0}))
}
main().finally(()=>{spawnSync('systemctl',['stop',unit+'.service']);fs.rmSync(root,{recursive:true,force:true});assert(!fs.existsSync(root))}).catch(e=>{console.error(e.stack);process.exitCode=1})
