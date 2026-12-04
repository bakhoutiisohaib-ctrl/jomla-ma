// Unmounted Linux-only IPC for the dedicated OIDC broker. No outbound networking here.
// One authenticated challenge per connection; never retry a token exchange.
const net=require('node:net'),path=require('node:path'),fs=require('node:fs/promises')
const {randomBytes,createHmac,timingSafeEqual}=require('node:crypto')
const DEADLINE=7000,MAX_REQUEST=35000,MAX_RESPONSE=18000,MAX_ACTIVE=16
const nonce=/^[A-Za-z0-9_-]{43}(?![\s\S])/,kid=/^[A-Za-z0-9_-]{1,128}(?![\s\S])/,b64=/^[A-Za-z0-9_-]+(?![\s\S])/
const fail=()=>Object.assign(Error('OIDC_IPC_UNAVAILABLE'),{code:'OIDC_IPC_UNAVAILABLE',status:503})
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
const token=()=>randomBytes(32).toString('base64url')
const mac=(key,...v)=>createHmac('sha256',key).update(JSON.stringify(['jomla-oidc-ipc-v1',...v])).digest('base64url')
const matches=(v,e)=>typeof v==='string'&&nonce.test(v)&&timingSafeEqual(Buffer.from(v),Buffer.from(e))
function config(socketPath,key,provider){
 if(process.platform!=='linux'||typeof socketPath!=='string'||!path.isAbsolute(socketPath)||path.resolve(socketPath)!==socketPath||Buffer.byteLength(socketPath)>100||socketPath.includes('\0')||!Buffer.isBuffer(key)||key.length!==32||!['apple','microsoft'].includes(provider))throw fail()
 return Buffer.from(key)
}
function validRequest(op,arg){
 if(op==='key')return typeof arg==='string'&&kid.test(arg)
 return op==='exchange'&&exact(arg,['url','body','timeoutMs','maxBytes'])&&typeof arg.url==='string'&&arg.url.length<=512&&typeof arg.body==='string'&&arg.body.length<=32768&&arg.timeoutMs===5000&&arg.maxBytes===65536
}
function validResult(provider,op,arg,v){
 if(op==='exchange')return exact(v,['status','idToken'])&&v.status===200&&typeof v.idToken==='string'&&v.idToken.length<=16384&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![\s\S])/.test(v.idToken)
 const ms=provider==='microsoft'
 return v===null||(exact(v,['kid','kty','alg','use','n','e',...(ms?['issuer']:[])])&&v.kid===arg&&v.kty==='RSA'&&v.alg==='RS256'&&v.use==='sig'&&typeof v.n==='string'&&v.n.length<=1024&&b64.test(v.n)&&typeof v.e==='string'&&v.e.length<=16&&b64.test(v.e)&&(!ms||typeof v.issuer==='string'&&v.issuer.length<=128))
}
const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))
function createOidcIpcBroker({socketPath,key,provider,transport}={}){
 const secret=config(socketPath,key,provider)
 if(!transport||typeof transport.exchange!=='function'||typeof transport.resolveKey!=='function')throw fail()
 let active=0,working=0
 const sockets=new Set()
 const server=net.createServer({allowHalfOpen:true},s=>{
  if(active>=MAX_ACTIVE){s.destroy();return}
  active++;sockets.add(s)
  let hello=null,challenge=null,buf=Buffer.alloc(0),done=false
  const timer=setTimeout(()=>s.destroy(),DEADLINE)
  s.on('error',()=>{})
  s.once('close',()=>{done=true;clearTimeout(timer);active--;sockets.delete(s)})
  s.on('data',chunk=>{
   if(done)return
   if(buf.length+chunk.length>(hello?MAX_REQUEST:512)){s.destroy();return}
   buf=Buffer.concat([buf,chunk])
   if(hello)return
   const i=buf.indexOf(10);if(i<0)return
   try{
    if(i!==buf.length-1)throw fail()
    const v=parse(buf.subarray(0,i));buf=Buffer.alloc(0)
    if(!exact(v,['nonce'])||typeof v.nonce!=='string'||!nonce.test(v.nonce))throw fail()
    hello=v.nonce;challenge=token()
    s.write(JSON.stringify({challenge,mac:mac(secret,'challenge',provider,hello,challenge)})+'\n')
   }catch{s.destroy()}
  })
  s.once('end',async()=>{
   if(done||s.destroyed||!hello||working>=MAX_ACTIVE){s.destroy();return}
   try{
    const v=parse(buf);buf=Buffer.alloc(0)
    if(!exact(v,['op','arg','mac'])||!validRequest(v.op,v.arg)||!matches(v.mac,mac(secret,'request',provider,hello,challenge,v.op,v.arg)))throw fail()
    working++
    let result
    try{result=await (v.op==='key'?transport.resolveKey(v.arg):transport.exchange(v.arg))}finally{working--}
    if(done||s.destroyed)return
    if(!validResult(provider,v.op,v.arg,result))throw fail()
    s.end(JSON.stringify({result,mac:mac(secret,'response',provider,hello,challenge,v.op,v.arg,result)}))
   }catch{s.destroy()}
  })
 })
 async function start(){
  const dir=path.dirname(socketPath)
  try{
   const st=await fs.lstat(dir)
   if(!st.isDirectory()||await fs.realpath(dir)!==dir||st.uid!==process.getuid()||(st.mode&0o027)!==0)throw fail()
   await new Promise((r,j)=>{server.once('error',j);server.listen(socketPath,()=>{server.removeListener('error',j);r()})})
   await fs.chmod(socketPath,0o660)
  }catch{if(server.listening)await new Promise(r=>server.close(r));throw fail()}
 }
 async function close(){for(const s of sockets)s.destroy();if(server.listening)await new Promise((r,j)=>server.close(e=>e?j(e):r()))}
 return Object.freeze({start,close})
}
function createOidcIpcClient({socketPath,key,provider}={}){
 const secret=config(socketPath,key,provider)
 function request(op,arg){
  if(!validRequest(op,arg))return Promise.reject(fail())
  return new Promise((resolve,reject)=>{
   const hello=token(),s=net.createConnection({path:socketPath})
   let challenge=null,buf=Buffer.alloc(0),done=false
   const timer=setTimeout(()=>finish(fail()),DEADLINE)
   function finish(e,v){if(done)return;done=true;clearTimeout(timer);s.destroy();e?reject(e):resolve(v)}
   s.on('error',()=>finish(fail()))
   s.once('connect',()=>s.write(JSON.stringify({nonce:hello})+'\n'))
   s.on('data',chunk=>{
    if(done)return
    if(buf.length+chunk.length>(challenge?MAX_RESPONSE:512))return finish(fail())
    buf=Buffer.concat([buf,chunk])
    if(challenge)return
    const i=buf.indexOf(10);if(i<0)return
    try{
     if(i!==buf.length-1)throw fail()
     const v=parse(buf.subarray(0,i));buf=Buffer.alloc(0)
     if(!exact(v,['challenge','mac'])||typeof v.challenge!=='string'||!nonce.test(v.challenge)||!matches(v.mac,mac(secret,'challenge',provider,hello,v.challenge)))throw fail()
     challenge=v.challenge
     s.end(JSON.stringify({op,arg,mac:mac(secret,'request',provider,hello,challenge,op,arg)}))
    }catch{finish(fail())}
   })
   s.once('end',()=>{try{const v=parse(buf);if(!challenge||!exact(v,['result','mac'])||!validResult(provider,op,arg,v.result)||!matches(v.mac,mac(secret,'response',provider,hello,challenge,op,arg,v.result)))throw fail();finish(null,v.result)}catch{finish(fail())}})
   s.once('close',()=>{if(!done)finish(fail())})
  })
 }
 return Object.freeze({exchange:arg=>request('exchange',arg),resolveKey:k=>typeof k==='string'&&kid.test(k)?request('key',k):Promise.resolve(null)})
}
module.exports={createOidcIpcBroker,createOidcIpcClient}
