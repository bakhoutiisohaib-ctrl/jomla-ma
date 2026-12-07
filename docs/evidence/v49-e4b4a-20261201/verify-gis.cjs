'use strict'
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn,execFileSync}=require('node:child_process')
const repo='C:/JomlaLocal/v49-integration',ref='3cd05dcaf2e6d2213ce5b68910bc6995a5f5b287'
const source=execFileSync('git',['-C',repo,'show',ref+':frontend/src/components/auth/externalAuth.js'])
const blob=execFileSync('git',['-C',repo,'rev-parse',ref+':frontend/src/components/auth/externalAuth.js'],{encoding:'utf8'}).trim()
const actual=crypto.createHash('sha1').update('blob '+source.length+'\0').update(source).digest('hex');assert.equal(actual,blob)
const root=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-e4b4-gis-'))
const chromePath='C:/Program Files/Google/Chrome/Application/chrome.exe',openssl='C:/Program Files/Git/usr/bin/openssl.exe',key=path.join(root,'key.pem'),cert=path.join(root,'cert.pem')
let server,chrome,ws
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function until(fn,ms=15000){const deadline=Date.now()+ms;while(Date.now()<deadline){try{const r=await fn();if(r)return r}catch{}await delay(100)}throw Error('bounded wait expired')}
async function main(){
 execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',key,'-out',cert],{stdio:'ignore'})
 const pin=crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({type:'spki',format:'der'})).digest('base64')
 const nonce=crypto.randomBytes(18).toString('base64')
 const html='<!doctype html><html><head><meta charset="utf-8"><script type="importmap" nonce="'+nonce+'">{"imports":{"react":"/react-stub.js"}}</script><script type="module" src="/probe.js"></script></head><body>GIS public SDK preflight</body></html>'
 const probe="import {loadGoogleIdentity} from '/externalAuth.js';window.__probe={state:'pending',violations:[]};document.addEventListener('securitypolicyviolation',e=>window.__probe.violations.push(e.effectiveDirective));try{const sdk=await loadGoogleIdentity();window.__probe.state=(typeof sdk.initialize==='function'&&typeof sdk.renderButton==='function')?'pass':'fail'}catch{window.__probe.state='fail'}"
 server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(q,r)=>{
  if(q.headers.host!=='localhost:5138'){r.writeHead(400);return r.end()}
  r.setHeader('Cache-Control','no-store')
  r.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'nonce-"+nonce+"' https://accounts.google.com/gsi/client; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; style-src 'self' https://accounts.google.com/gsi/style; base-uri 'none'; object-src 'none'; frame-ancestors 'none'")
  r.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');r.setHeader('Referrer-Policy','strict-origin-when-cross-origin');r.setHeader('X-Content-Type-Options','nosniff')
  const entries={'/':['text/html',html],'/externalAuth.js':['text/javascript',source],'/react-stub.js':['text/javascript','export function useEffect(){throw Error("not a React render")} export function useState(){throw Error("not a React render")}'], '/probe.js':['text/javascript',probe]}
  const e=entries[q.url];if(!e){r.writeHead(404);return r.end()}r.setHeader('Content-Type',e[0]);r.end(e[1])
 })
 await new Promise((r,j)=>{server.once('error',j);server.listen(5138,'127.0.0.1',r)})
 chrome=spawn(chromePath,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--no-proxy-server','--ignore-certificate-errors-spki-list='+pin,'--remote-debugging-port=0','--user-data-dir='+path.join(root,'chrome'),'about:blank'],{stdio:'ignore'})
 const port=await until(()=>{const p=path.join(root,'chrome','DevToolsActivePort');return fs.existsSync(p)&&Number(fs.readFileSync(p,'utf8').split(/\r?\n/)[0])})
 const target=await until(async()=>{const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();return pages.find(p=>p.type==='page')})
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})})
 let serial=0;const pending=new Map(),network=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const {r,j}=pending.get(m.id);pending.delete(m.id);m.error?j(Error('CDP error')):r(m.result)}if(m.method==='Network.responseReceived'&&m.params.response.url==='https://accounts.google.com/gsi/client')network.push({status:m.params.response.status,mime:m.params.response.mimeType})})
 const call=(method,params={})=>new Promise((r,j)=>{const id=++serial;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}))})
 await call('Page.enable');await call('Network.enable');await call('Runtime.enable');await call('Page.navigate',{url:'https://localhost:5138/'})
 const observed=await until(async()=>{const x=(await call('Runtime.evaluate',{expression:'JSON.stringify({probe:window.__probe,secure:isSecureContext,protocol:location.protocol})',returnByValue:true})).result.value;const v=JSON.parse(x||'{}');return v.probe&&v.probe.state!=='pending'?v:null},25000)
 console.log(JSON.stringify({sourceBlob:blob,observed,network,node:process.version,realSdk:true,accountLogin:false,clientIdConfigured:false,localhostOnly:true}))
 assert.equal(observed.secure,true);assert.equal(observed.protocol,'https:');assert.equal(observed.probe.state,'pass');assert.equal(observed.probe.violations.length,0);assert(network.some(x=>x.status===200))
}
main().catch(e=>{console.error('GIS_PREFLIGHT_FAIL',e.name,e.message);process.exitCode=1}).finally(async()=>{if(ws)ws.close();if(chrome){chrome.kill();await delay(1500)}if(server)await new Promise(r=>server.close(r));try{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:300})}catch{console.error('TEMP_CLEANUP_BLOCKED');process.exitCode=1}console.log('TEMP_REMOVED='+!fs.existsSync(root))})
