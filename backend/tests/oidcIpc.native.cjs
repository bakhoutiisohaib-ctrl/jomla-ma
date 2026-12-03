const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),net=require('node:net')
const {randomBytes,createHmac}=require('node:crypto')
const {createOidcIpcBroker,createOidcIpcClient}=require('../services/oidcIpc')
const key=randomBytes(32),denied={code:'OIDC_IPC_UNAVAILABLE',status:503}
const arg={url:'https://appleid.apple.com/auth/token',body:'synthetic',timeoutMs:5000,maxBytes:65536}
const pub={kid:'known',kty:'RSA',alg:'RS256',use:'sig',n:'abc',e:'AQAB'}
const signed=(...v)=>createHmac('sha256',key).update(JSON.stringify(['jomla-oidc-ipc-v1',...v])).digest('base64url')
async function fixture(t,transport,provider='apple'){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'oip-')),socketPath=path.join(dir,'s')
 const b=createOidcIpcBroker({socketPath,key,provider,transport})
 t.after(async()=>{await b.close();await fs.rm(dir,{recursive:true,force:true})})
 await b.start()
 return {dir,socketPath,b,c:createOidcIpcClient({socketPath,key,provider})}
}
const defaults={exchange:async()=>({status:200,idToken:'a.b.c'}),resolveKey:async k=>k==='known'?pub:null}
test('real Unix exchange and lookup, unknown and invalid keys',async t=>{
 const f=await fixture(t,defaults)
 a.deepEqual(await f.c.exchange(arg),{status:200,idToken:'a.b.c'})
 a.deepEqual(await f.c.resolveKey('known'),pub)
 a.equal(await f.c.resolveKey('unknown'),null)
 a.equal(await f.c.resolveKey('https://bad'),null)
 a.equal((await fs.stat(f.socketPath)).mode&0o777,0o660)
})
test('wrong HMAC key and cross-provider access never dispatch',async t=>{
 let calls=0
 const f=await fixture(t,{...defaults,exchange:async()=>{calls++;return defaults.exchange()}})
 for(const c of [{key:randomBytes(32),provider:'apple'},{key,provider:'microsoft'}]){
  await a.rejects(createOidcIpcClient({socketPath:f.socketPath,...c}).exchange(arg),denied)
 }
 a.equal(calls,0)
})
test('request replay on a different connection cannot spend twice',async t=>{
 let calls=0
 const f=await fixture(t,{...defaults,exchange:async()=>{calls++;return defaults.exchange()}})
 const hello=randomBytes(32).toString('base64url');let recorded
 function raw(replay){return new Promise((resolve,reject)=>{
  const s=net.createConnection(f.socketPath);let buf='',sent=false
  s.on('error',e=>e.code==='ECONNRESET'?resolve(''):reject(e))
  s.on('connect',()=>s.write(JSON.stringify({nonce:hello})+'\n'))
  s.on('data',c=>{buf+=c;if(!sent&&buf.includes('\n')){const v=JSON.parse(buf);buf='';sent=true
   if(!replay)recorded=JSON.stringify({op:'exchange',arg,mac:signed('request','apple',hello,v.challenge,'exchange',arg)})
   s.end(recorded)
  }})
  s.on('end',()=>resolve(buf));s.setTimeout(9000,()=>s.destroy(Error('timeout')))
 })}
 a.equal(JSON.parse(await raw(false)).result.idToken,'a.b.c')
 a.equal(await raw(true),'');a.equal(calls,1)
})
test('fake broker cannot obtain the request before authentication',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'oip-')),socketPath=path.join(dir,'s')
 let received=''
 const server=net.createServer(s=>{s.on('data',c=>{received+=c;s.write(JSON.stringify({challenge:randomBytes(32).toString('base64url'),mac:'a'.repeat(43)})+'\n')});s.on('error',()=>{})})
 await new Promise(r=>server.listen(socketPath,r))
 t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true})})
 await a.rejects(createOidcIpcClient({socketPath,key,provider:'apple'}).exchange(arg),denied)
 a.deepEqual(Object.keys(JSON.parse(received)),['nonce'])
 a.ok(!received.includes('synthetic'))
})
test('malformed responses and private exception are sanitized',async t=>{
 const f=await fixture(t,{exchange:async()=>{throw Error('secret')},resolveKey:async()=>({...pub,d:'private'})})
 await a.rejects(f.c.exchange(arg),denied);await a.rejects(f.c.resolveKey('known'),denied)
})
test('bounded concurrent valid requests and shutdown',async t=>{
 const f=await fixture(t,defaults)
 a.equal((await Promise.all(Array.from({length:12},()=>f.c.exchange(arg)))).length,12)
 await f.b.close();await a.rejects(f.c.exchange(arg),denied)
 await a.rejects(fs.stat(f.socketPath),{code:'ENOENT'})
})
test('unsafe directory and existing socket marker preserved',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'oip-')),socketPath=path.join(dir,'s')
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const b=createOidcIpcBroker({socketPath,key,provider:'apple',transport:defaults})
 await fs.chmod(dir,0o777);await a.rejects(b.start(),denied)
 await fs.chmod(dir,0o700);await fs.writeFile(socketPath,'keep');await a.rejects(b.start(),denied)
 a.equal(await fs.readFile(socketPath,'utf8'),'keep')
})
test('unresponsive transport has an absolute client deadline',async t=>{
 const f=await fixture(t,{...defaults,exchange:()=>new Promise(()=>{})})
 const start=Date.now();await a.rejects(f.c.exchange(arg),denied)
 a.ok(Date.now()-start>=6500&&Date.now()-start<9000)
})
