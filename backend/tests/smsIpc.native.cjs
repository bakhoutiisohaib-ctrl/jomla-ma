const {test}=require('node:test')
const assert=require('node:assert/strict'),net=require('node:net'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {randomBytes,createHmac,createCipheriv}=require('node:crypto')
const {createSmsIpcBroker,createSmsIpcDelivery}=require('../services/smsIpc')
const key=randomBytes(32),phone='+212612345678',code='012345'
const denied={code:'SMS_DELIVERY_UNAVAILABLE',status:503}
const payload=(extra={})=>({phone,code,signal:new AbortController().signal,...extra})
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const mac=(...v)=>createHmac('sha256',key).update(JSON.stringify(['jomla-sms-ipc-v1',...v])).digest()
async function fixture(t,deliver){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sip-')),socketPath=path.join(dir,'sms.sock')
 const b=createSmsIpcBroker({socketPath,key,deliver})
 t.after(async()=>{await b.close();await fs.rm(dir,{recursive:true,force:true})})
 await b.start()
 return {dir,socketPath,b,send:createSmsIpcDelivery({socketPath,key})}
}
function raw(socketPath,make,client=randomBytes(32).toString('base64url')){
 return new Promise((resolve,reject)=>{
   const s=net.createConnection({path:socketPath}),timer=setTimeout(()=>s.destroy(Error('test timeout')),5000)
   let stage=0,data='',hello
   s.on('error',e=>{if(e.code==='ECONNRESET')resolve('');else reject(e)})
   s.on('close',()=>{clearTimeout(timer);resolve(data)})
   s.on('connect',()=>s.write(JSON.stringify({client})+'\n'))
   s.on('data',chunk=>{data+=chunk.toString();if(stage===0&&data.includes('\n')){try{hello=JSON.parse(data);data='';stage=1;s.end(make(hello.server,client))}catch(e){s.destroy();reject(e)}}})
 })
}
function packet(s,c,p={phone,code}){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',mac('encryption',c,s),iv)
 cipher.setAAD(Buffer.from(JSON.stringify([c,s])))
 return JSON.stringify({iv:iv.toString('hex'),data:Buffer.concat([cipher.update(JSON.stringify(p)),cipher.final()]).toString('hex'),tag:cipher.getAuthTag().toString('hex')})
}
test('native roundtrip authenticates and exposes only canonical payload and signal',async t=>{
 let received
 const f=await fixture(t,async v=>{received=v;return {accepted:true,secret:'discard'}})
 assert.deepEqual(await f.send(payload({extra:'ignored'})),{accepted:true})
 assert.deepEqual(Object.keys(received).sort(),['code','phone','signal'])
 assert.equal(received.phone,phone);assert.equal(received.code,code)
 assert.equal((await fs.stat(f.socketPath)).mode&0o777,0o660)
})
test('wrong key and malformed local payload never deliver',async t=>{
 let calls=0;const f=await fixture(t,async()=>{calls++;return {accepted:true}})
 await assert.rejects(createSmsIpcDelivery({socketPath:f.socketPath,key:randomBytes(32)})(payload()),denied)
 for(const p of [{phone:'0612345678'},{phone:'+33612345678'},{code:'12345'},{signal:null}])await assert.rejects(f.send(payload(p)),denied)
 assert.equal(calls,0)
})
test('tampered ciphertext, extra fields, invalid destination and malformed framing refused',async t=>{
 let calls=0;const f=await fixture(t,async()=>{calls++;return {accepted:true}})
 for(const make of [(s,c)=>{const p=JSON.parse(packet(s,c));p.tag='0'.repeat(32);return JSON.stringify(p)},(s,c)=>packet(s,c,{phone,code,url:'https://example.invalid'}),(s,c)=>packet(s,c,{phone:'+33612345678',code}),()=>'{bad',()=>'x'.repeat(513),(s,c)=>packet(s,c)+'{}',(s,c)=>{const p=JSON.parse(packet(s,c));p.iv+='\n';return JSON.stringify(p)}])assert.equal(await raw(f.socketPath,make),'')
 assert.equal(calls,0)
})
test('captured encrypted request cannot be replayed on fresh connection or broker restart',async t=>{
 let calls=0,captured
 const f=await fixture(t,async()=>{calls++;return {accepted:true}})
 const c=randomBytes(32).toString('base64url')
 assert.equal(JSON.parse(await raw(f.socketPath,(s,c)=>captured=packet(s,c),c)).accepted,true)
 assert(!captured.includes(phone)&&!captured.includes(code))
 assert.equal(await raw(f.socketPath,()=>captured,c),'')
 await f.b.close()
 const b=createSmsIpcBroker({socketPath:f.socketPath,key,deliver:async()=>{calls++;return {accepted:true}}})
 t.after(()=>b.close());await b.start()
 assert.equal(await raw(f.socketPath,()=>captured,c),'');assert.equal(calls,1)
})
test('provider refusal/error sanitized and never retried',async t=>{
 let calls=0;const f=await fixture(t,async()=>{calls++;if(calls===1)throw Error('private provider detail');return {accepted:false}})
 await assert.rejects(f.send(payload()),denied);await assert.rejects(f.send(payload()),denied);assert.equal(calls,2)
})
test('pre-aborted request never delivered',async t=>{
 let calls=0;const f=await fixture(t,async()=>{calls++;return {accepted:true}})
 const ctrl=new AbortController();ctrl.abort();await assert.rejects(f.send(payload({signal:ctrl.signal})),denied);assert.equal(calls,0)
})
test('abort after provider entry signals cancellation without retry',async t=>{
 let calls=0,enter,aborted;const entered=new Promise(r=>enter=r),stopped=new Promise(r=>aborted=r)
 const f=await fixture(t,async({signal})=>{calls++;enter();await new Promise(r=>signal.addEventListener('abort',r,{once:true}));aborted();return {accepted:true}})
 const ctrl=new AbortController(),result=assert.rejects(f.send(payload({signal:ctrl.signal})),denied)
 await entered;ctrl.abort();await result;await stopped;assert.equal(calls,1)
})
test('absolute deadline and four pending deliveries bound noncooperative provider',async t=>{
 let calls=0,release;const pending=new Promise(r=>release=r)
 const f=await fixture(t,async()=>{calls++;await pending;return {accepted:true}})
 const started=Date.now(),all=Promise.all(Array.from({length:4},()=>assert.rejects(f.send(payload()),denied)))
 try{
   for(let i=0;i<100&&calls!==4;i++)await delay(10)
   assert.equal(calls,4)
   await assert.rejects(f.send(payload()),denied)
   await all;assert(Date.now()-started<4800)
   await assert.rejects(f.send(payload()),denied);assert.equal(calls,4)
 }finally{release()}
})
test('fake broker cannot obtain plaintext or encrypted request without valid server proof',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sip-')),socketPath=path.join(dir,'sms.sock')
 let data=''
 const server=net.createServer(s=>{s.on('error',()=>{});s.on('data',c=>{data+=c.toString();s.write(JSON.stringify({server:randomBytes(32).toString('base64url'),mac:'a'.repeat(43)})+'\n')})})
 await new Promise(r=>server.listen(socketPath,r))
 t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true})})
 await assert.rejects(createSmsIpcDelivery({socketPath,key})(payload()),denied)
 assert.deepEqual(Object.keys(JSON.parse(data)),['client']);assert(!data.includes(phone))
})
test('shutdown and unavailable broker fail closed and socket is removed',async t=>{
 const f=await fixture(t,async()=>({accepted:true}));await f.b.close()
 await assert.rejects(f.send(payload()),denied);await assert.rejects(fs.stat(f.socketPath),{code:'ENOENT'})
})
test('unsafe directory and existing file refused; marker preserved',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sip-')),socketPath=path.join(dir,'sms.sock')
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const make=()=>createSmsIpcBroker({socketPath,key,deliver:async()=>({accepted:true})})
 await fs.chmod(dir,0o777);await assert.rejects(make().start(),denied)
 await fs.chmod(dir,0o700);await fs.writeFile(socketPath,'preserve')
 await assert.rejects(make().start(),denied);assert.equal(await fs.readFile(socketPath,'utf8'),'preserve')
})
test('invalid configuration refused',()=>{
 for(const socketPath of ['relative','/tmp/../tmp/sms.sock','/tmp/a\0b'])assert.throws(()=>createSmsIpcDelivery({socketPath,key}),denied)
 assert.throws(()=>createSmsIpcDelivery({socketPath:'/tmp/a.sock',key:Buffer.alloc(31)}),denied)
})

test('valid server proof followed by forged acceptance is refused',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sip-')),socketPath=path.join(dir,'sms.sock')
 let received=false
 const server=net.createServer({allowHalfOpen:true},s=>{
  s.on('error',()=>{});let stage=0,data=''
  s.on('data',chunk=>{data+=chunk.toString();if(stage===0&&data.includes('\n')){
   const c=JSON.parse(data).client,n=randomBytes(32).toString('base64url')
   data='';stage=1;s.write(JSON.stringify({server:n,mac:mac('hello',c,n).toString('base64url')})+'\n')
  }})
  s.on('end',()=>{received=stage===1&&!!JSON.parse(data).tag;s.end(JSON.stringify({accepted:true,mac:'a'.repeat(43)}))})
 })
 await new Promise(r=>server.listen(socketPath,r))
 t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true})})
 await assert.rejects(createSmsIpcDelivery({socketPath,key})(payload()),denied);assert(received)
})
test('separate Node process broker receives synthetic request and exits cleanly',async t=>{
 const {spawn}=require('node:child_process')
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sip-')),socketPath=path.join(dir,'sms.sock')
 const source=`const {createSmsIpcBroker}=require(process.argv[1]);let b;process.once('message',async m=>{
 b=createSmsIpcBroker({socketPath:m.path,key:Buffer.from(m.key,'base64url'),deliver:async v=>{
 process.send({event:'accepted',shape:Object.keys(v).sort()});return {accepted:true}
 }});await b.start();process.send({event:'ready'})
 });process.on('message',async m=>{if(m==='close'){await b.close();process.exit(0)}})`
 const child=spawn(process.execPath,['-e',source,require.resolve('../services/smsIpc')],{stdio:['ignore','ignore','ignore','ipc']})
 const messages=[],exit=new Promise(r=>child.once('exit',(code,signal)=>r({code,signal})))
 child.on('message',m=>messages.push(m));child.on('error',()=>{})
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await exit;await fs.rm(dir,{recursive:true,force:true})})
 child.send({path:socketPath,key:key.toString('base64url')})
 for(let i=0;i<200&&!messages.some(m=>m.event==='ready');i++)await delay(10)
 assert(messages.some(m=>m.event==='ready'));assert.notEqual(child.pid,process.pid)
 assert.deepEqual(await createSmsIpcDelivery({socketPath,key})(payload()),{accepted:true})
 for(let i=0;i<100&&!messages.some(m=>m.event==='accepted');i++)await delay(10)
 assert.deepEqual(messages.filter(m=>m.event==='accepted'),[{event:'accepted',shape:['code','phone','signal']}])
 child.send('close');assert.deepEqual(await exit,{code:0,signal:null})
 await assert.rejects(fs.stat(socketPath),{code:'ENOENT'})
})
