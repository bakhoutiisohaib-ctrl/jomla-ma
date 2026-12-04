'use strict'
// Test-only isolated Caddy rehearsal. Never changes the host network namespace.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),https=require('node:https'),http=require('node:http'),net=require('node:net')
const BINARY_HASH='a563843e11cbce39c557bd429ebb787d56f49d51d9bbb3292cd9b36b37a60cdf'
const origin='https://synthetic.example.test:8443'
function verifyNamespace(sudo,sh,binary){
 assert.match(binary,/^\/home\/laborant\/jomla-caddy-bin\.[A-Za-z0-9]+\/caddy$/)
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),BINARY_HASH)
 const current=fs.readlinkSync('/proc/self/ns/net')
 assert.notEqual(current,sudo('readlink','/proc/1/ns/net'))
 assert.match(sh('ip',['-o','link','show']),/^1: lo: [^\n]+$/)
 assert.equal(sudo('nft','list','tables'),'')
 return '/proc/'+process.pid+'/ns/net'
}
function prepareProxy({root,scratch,backend,binary,install,privateFile,sudo}){
 install(binary,root+'/caddy','555')
 sudo('install','-d','-o','root','-g','61174','-m','750',root+'/proxy-tls')
 install(scratch+'/tls.key',root+'/proxy-tls/tls.key','440','61174')
 install(scratch+'/tls.crt',root+'/proxy-tls/tls.crt','440','61174')
 sudo('install','-d','-m','755',root+'/static')
 privateFile('index','synthetic frontend only\n',root+'/static/index.html','root','444')
 let config=fs.readFileSync(path.resolve(backend,'../ops/pilot/Caddyfile.example'),'utf8')
 for(const [from,to] of [
 ['admin 127.0.0.1:2019','admin off'],
 ['https://pilot.example.invalid',origin],
 ['bind 10.77.0.1','bind 127.0.0.1'],
 ['10.77.0.2/32 10.77.0.3/32','127.0.0.1/32'],
 ['/etc/jomla-pilot-tls/fullchain.pem',root+'/proxy-tls/tls.crt'],
 ['/etc/jomla-pilot-tls/privkey.pem',root+'/proxy-tls/tls.key'],
 ['/srv/jomla-pilot/releases/REPLACE_WITH_REVIEWED_RELEASE_ID/frontend/build',root+'/static']
 ]){assert.equal(config.split(from).length,2);config=config.replace(from,to)}
 privateFile('Caddyfile',config,root+'/Caddyfile','root','444')
 // Apply only inside the fresh checked namespace, not on the host.
 const rules=path.join(scratch,'proxy-fixture.nft')
 fs.writeFileSync(rules,'table inet jomla_fixture {\n chain output {\n  type filter hook output priority 0; policy accept;\n  tcp dport 5000 meta skuid != 61174 reject with tcp reset\n }\n}\n',{mode:0o600})
 sudo('nft','-f',rules)
 assert.match(sudo('nft','-nn','list','table','inet','jomla_fixture'),/tcp dport 5000 meta skuid != 61174 reject/)
}
function raw(ca,pathname,{localAddress='127.0.0.1',headers={},method='GET'}={}){
 return new Promise((resolve,reject)=>{
  const r=https.request({hostname:'127.0.0.1',port:8443,servername:'synthetic.example.test',localAddress,ca,rejectUnauthorized:true,agent:false,method,path:pathname,headers:{Host:'synthetic.example.test:8443',...headers}},res=>{
   const chunks=[];let bytes=0
   res.on('data',b=>{bytes+=b.length;if(bytes>65536)res.destroy(Error('RESPONSE_BOUND'));else chunks.push(b)})
   res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}))
  });r.setTimeout(1500,()=>r.destroy(Error('PROXY_TIMEOUT')));r.on('error',reject);r.end()
 })
}
function direct(){
 return new Promise((resolve,reject)=>{
  const q=http.get({host:'127.0.0.1',port:5000,path:'/api/auth/phone/__fixture_proxy',headers:{'X-Forwarded-For':'127.0.0.1','X-Forwarded-Proto':'https'},agent:false},r=>{r.resume();resolve(r.statusCode)})
  q.setTimeout(1500,()=>q.destroy(Error('DIRECT_TIMEOUT')));q.on('error',reject)
 })
}
async function deniedDirect(){await assert.rejects(direct,e=>['ECONNREFUSED','ECONNRESET','EACCES','EPERM'].includes(e.code))}
async function checkProxy(ca,pass){
 const forged={'X-Forwarded-For':'198.51.100.9, 203.0.113.7','X-Forwarded-Host':'evil.example.test','X-Forwarded-Proto':'http','Forwarded':'for=198.51.100.9;proto=http','X-Real-IP':'198.51.100.9',Authorization:'Bearer synthetic-proxy-marker'}
 const r=await raw(ca,'/api/auth/phone/__fixture_proxy',{headers:forged})
 assert.equal(r.status,200);assert.deepEqual(JSON.parse(r.body),{ip:'127.0.0.1',protocol:'https',hostname:'synthetic.example.test',xff:'127.0.0.1',xfp:'https',xfh:'synthetic.example.test',forwarded:false,realIp:false,bearer:true})
 assert.equal(r.headers['cache-control'],'private, no-store');assert.equal(r.headers.pragma,'no-cache');assert.equal(r.headers.expires,'0');assert.equal(r.headers['x-content-type-options'],'nosniff')
 pass('Caddy overwrites forwarded identity, preserves bearer and forces no-store')
 assert.equal((await raw(ca,'/api/auth/phone/__fixture_proxy',{localAddress:'127.0.0.2',headers:forged})).status,403)
 pass('uninvited source denied despite forged forwarded headers')
 for(const p of ['/uploads/test','/API/PRODUCT-AI/ENHANCE','/api/suppliers/me/verify','/api-docs','/__audit','/.env','/.git/config','/backend/server.js','/ops/Caddyfile','/node_modules/test','/release-manifest.json','/api'])assert.equal((await raw(ca,p)).status,404,p)
 const fallback=await raw(ca,'/products/synthetic');assert.equal(fallback.status,200);assert.equal(fallback.body,'synthetic frontend only\n')
 pass('original blocked-path rules and synthetic SPA fallback through native Caddy')
 await deniedDirect()
 await new Promise((resolve,reject)=>{const s=net.connect({host:'::1',port:5000});s.on('connect',()=>{s.destroy();reject(Error('IPV6_API_OPEN'))});s.on('error',e=>{if(e.code==='ECONNREFUSED')resolve();else reject(e)})})
 pass('direct IPv4 and IPv6 API connections denied while proxy works')
}
module.exports={verifyNamespace,prepareProxy,raw,deniedDirect,checkProxy,origin}
