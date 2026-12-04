// Unwired pilot component. Only a key ID, nonce and message authentication codes cross this
// Unix socket, authenticated in both directions without transmitting the key.
// The caller supplies the existing Google key resolver on the
// broker side; this module has no general outbound HTTP/proxy operation.
const net = require('node:net')
const path = require('node:path')
const { timingSafeEqual, createHmac, randomBytes } = require('node:crypto')
const fs = require('node:fs/promises')
const KID = /^[A-Za-z0-9_-]{1,128}(?![\s\S])/
const B64 = /^[A-Za-z0-9_-]+(?![\s\S])/
const TOKEN = /^[A-Za-z0-9_-]{43}(?![\s\S])/
const MAX_REQUEST = 512, MAX_RESPONSE = 2048, DEADLINE = 7000
const unavailable = () => Object.assign(Error('GOOGLE_KEYS_UNAVAILABLE'), { status: 503, code: 'GOOGLE_KEYS_UNAVAILABLE' })
const exact = (v, fields) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v,k))
function config(socketPath, key) {
  if (process.platform !== 'linux' || typeof socketPath !== 'string' || !path.isAbsolute(socketPath) || path.resolve(socketPath) !== socketPath || Buffer.byteLength(socketPath) > 100 || socketPath.includes('\0') || !Buffer.isBuffer(key) || key.length !== 32) throw unavailable()
  return Buffer.from(key)
}
function mac(key,...fields) {return createHmac('sha256',key).update(JSON.stringify(fields)).digest('base64url')}
function matches(value,expected) {return typeof value==='string' && TOKEN.test(value) && timingSafeEqual(Buffer.from(value),Buffer.from(expected))}
function validKey(key, kid) {
  return key === null || (exact(key,['kid','kty','alg','use','n','e']) && key.kid === kid && key.kty === 'RSA' && key.alg === 'RS256' && key.use === 'sig' && typeof key.n === 'string' && key.n.length <= 1024 && B64.test(key.n) && typeof key.e === 'string' && key.e.length <= 16 && B64.test(key.e))
}
function createGoogleKeyIpcBroker({socketPath,key,resolveKey}={}) {
  const secret = config(socketPath,key)
  if (typeof resolveKey !== 'function') throw unavailable()
  let active = 0
  const server = net.createServer({allowHalfOpen:true}, socket => {
    active++
    let done = false, bytes = 0, chunks = []
    const timer = setTimeout(() => socket.destroy(), DEADLINE)
    socket.on('error', () => {})
    socket.once('close', () => {clearTimeout(timer);done=true;active--})
    const finish = value => {if(done || socket.destroyed) return;done=true;socket.end(JSON.stringify(value))}
    const refuse = () => finish({status:'unavailable'})
    if(active > 16){socket.destroy();return}
    socket.on('data', chunk => {bytes+=chunk.length;if(bytes>MAX_REQUEST){socket.destroy();return}chunks.push(chunk)})
    socket.once('end', async () => {
      if(done || socket.destroyed) return
      try {
        const input = JSON.parse(Buffer.concat(chunks,bytes).toString('utf8'));chunks=[]
        if(!exact(input,['kid','nonce','mac']) || typeof input.kid !== 'string' || !KID.test(input.kid) || typeof input.nonce !== 'string' || !TOKEN.test(input.nonce) || !matches(input.mac,mac(secret,'jomla-google-key-request-v1',input.nonce,input.kid))) return refuse()
        const result = await resolveKey(input.kid)
        if(!validKey(result,input.kid)) return refuse()
        finish({status:'ok',key:result,mac:mac(secret,'jomla-google-key-response-v1',input.nonce,input.kid,result)})
      } catch {refuse()}
    })
  })
  // No TCP listen API is exposed. A fresh operator-provisioned directory is
  // required; never remove an existing socket or reuse an untrusted directory.
  async function start(){
    const dir=path.dirname(socketPath)
    try {
      const stat=await fs.lstat(dir)
      if(!stat.isDirectory() || await fs.realpath(dir)!==dir || (stat.mode&0o007)!==0 || (stat.mode&0o020)!==0 || stat.uid!==process.getuid()) throw unavailable()
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(socketPath,()=>{server.removeListener('error',reject);resolve()})})
      await fs.chmod(socketPath,0o660)
    } catch {if(server.listening)await new Promise(r=>server.close(r));throw unavailable()}
  }
  async function close(){if(server.listening)await new Promise((r,j)=>server.close(e=>e?j(e):r()))}
  return Object.freeze({start,close})
}
function createGoogleKeyIpcResolver({socketPath,key}={}) {
  const secret=config(socketPath,key)
  return async kid => {
    if(typeof kid !== 'string' || !KID.test(kid)) return null
    return new Promise((resolve,reject)=>{
      const nonce=randomBytes(32).toString('base64url')
      const socket=net.createConnection({path:socketPath})
      let chunks=[],bytes=0,settled=false
      const timer=setTimeout(()=>finish(unavailable()),DEADLINE)
      function finish(error,value){if(settled)return;settled=true;clearTimeout(timer);socket.destroy();error?reject(error):resolve(value)}
      socket.on('error',()=>finish(unavailable()))
      socket.once('connect',()=>socket.end(JSON.stringify({kid,nonce,mac:mac(secret,'jomla-google-key-request-v1',nonce,kid)})))
      socket.on('data',chunk=>{bytes+=chunk.length;if(bytes>MAX_RESPONSE)return finish(unavailable());chunks.push(chunk)})
      socket.once('end',()=>{try{const v=JSON.parse(Buffer.concat(chunks,bytes).toString('utf8'));if(!exact(v,['status','key','mac'])||v.status!=='ok'||!validKey(v.key,kid)||!matches(v.mac,mac(secret,'jomla-google-key-response-v1',nonce,kid,v.key)))return finish(unavailable());finish(null,v.key)}catch{finish(unavailable())}})
      socket.once('close',()=>{if(!settled)finish(unavailable())})
    })
  }
}
module.exports={createGoogleKeyIpcBroker,createGoogleKeyIpcResolver}
