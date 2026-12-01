'use strict'
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn,spawnSync,execFileSync}=require('node:child_process')
const build=process.argv[2]
const manifest=JSON.parse(fs.readFileSync(path.join(build,'asset-manifest.json'),'utf8'))
assert(/^\/static\/js\/main\.[a-f0-9]+\.js$/.test(manifest.files['main.js']));assert.equal(manifest.files['main.css'],'/static/css/main.8ac26b65.css')
const csp=require('../v49-e4b5c3-width-20261201/reviewed-policy.cjs').assertReviewedBuild(build)
const root=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-e4b5d-spa-')),origin='https://localhost:5138'
const key=path.join(root,'key.pem'),cert=path.join(root,'cert.pem'),delay=ms=>new Promise(r=>setTimeout(r,ms))
let server,attempts=0,completions=0
const results=[]
const routes=[
 ['/','guest','#market-main'],['/stores','guest','#store-directory-heading'],['/opportunities','guest','.wholesale-page'],
 ['/cart','guest','.atlas-cart-page'],['/favorites','guest','.atlas-favorites-page'],['/login','guest','input[type=email]'],
 ['/register','guest','form'],['/forgot-password','guest','form'],['/buyer','buyer','#buyer-main'],
 ['/supplier','supplier','#supplier-main'],['/admin','admin','main .stat-grid']
]

function json(r,status,v){r.writeHead(status,{'Content-Type':'application/json'});r.end(JSON.stringify(v))}
async function main(){
 execFileSync('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',key,'-out',cert],{stdio:'ignore'})
 const pin=crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({type:'spki',format:'der'})).digest('base64')
 server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(q,r)=>{
  if(q.headers.host!=='localhost:5138'){r.writeHead(400);return r.end()}
  r.setHeader('Cache-Control','no-store');r.setHeader('Content-Security-Policy',csp);r.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');r.setHeader('Referrer-Policy','strict-origin-when-cross-origin');r.setHeader('X-Content-Type-Options','nosniff')
  const u=new URL(q.url,origin)
  if(u.pathname.startsWith('/api/')){
   if(q.method!=='GET'){completions++;q.resume();return json(r,403,{code:'READ_ONLY_FIXTURE'})}
   if(u.pathname==='/api/auth/methods')return json(r,200,{google:false,phone:false})
   if(u.pathname==='/api/suppliers/me/profile'){
    const role=({'Bearer synthetic-buyer':'buyer','Bearer synthetic-supplier':'supplier','Bearer synthetic-admin':'admin'})[q.headers.authorization]
    return role?json(r,200,{_id:'1'.repeat(24),role,name:'Synthetic account',isActive:true,profilePending:false,city:'Tangier'}):json(r,401,{code:'NO_SESSION'})
   }
   if(u.pathname==='/api/favorites')return json(r,200,{productIds:[],limit:100})
   if(u.pathname==='/api/admin/stats')return json(r,200,{})
   if(['/api/products/search','/api/stores','/api/wholesale-opportunities','/api/rfq/buyer','/api/sourcing/buyer','/api/notifications','/api/admin/suppliers'].includes(u.pathname))return json(r,200,{data:[],total:0,limit:12,pagination:{page:1,pages:1,total:0},unreadCount:0})
   return json(r,404,{code:'NOT_IN_READ_ONLY_FIXTURE'})
  }
  const f=routes.some(x=>x[0]===u.pathname)?'index.html':u.pathname.slice(1),p=path.resolve(build,f)
  if(q.method!=='GET'||!p.startsWith(path.resolve(build)+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){r.writeHead(404);return r.end()}
  const ext=path.extname(p);r.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'})[ext]||'application/octet-stream');fs.createReadStream(p).pipe(r)
 })
 await new Promise((r,j)=>{server.once('error',j);server.listen(5138,'127.0.0.1',r)})
 for(const [lang,w,h,mobile] of [['en',1280,800,false],['ar',390,844,true],['fr',390,844,true]]) for(const [route,role,selector] of routes){
  const profile=path.join(root,lang+'-'+w+'-'+(route.replace(/[^a-z-]/g,'')||'home')),chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--ignore-certificate-errors-spki-list='+pin,'--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'})
  let ws
  const report={lang,w,h,mobile,route,role,network:[],violations:[],errors:[],checks:[]}
  try{
   const until=async(fn,ms=20000)=>{const end=Date.now()+ms;while(Date.now()<end){const r=await fn();if(r)return r;await delay(120)}throw Error('bounded wait expired')}
   const port=await until(()=>{try{const f=path.join(profile,'DevToolsActivePort');return fs.existsSync(f)&&Number(fs.readFileSync(f,'utf8').split(/\r?\n/)[0])}catch(e){if(['EBUSY','EACCES','ENOENT'].includes(e.code))return null;throw e}})
   const target=await until(async()=>{try{return (await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page')}catch{return null}})
   ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j})
   let n=0;const pending=new Map()
   ws.onmessage=e=>{const x=JSON.parse(e.data);if(x.id&&pending.has(x.id)){const p=pending.get(x.id);pending.delete(x.id);x.error?p.j(Error('CDP error')):p.r(x.result)}
    else if(x.method==='Runtime.exceptionThrown')report.errors.push('runtime-exception')
    else if(x.method==='Network.responseReceived'){const u=new URL(x.params.response.url);if(u.origin==='https://accounts.google.com'&&['/gsi/client','/gsi/button','/gsi/style'].includes(u.pathname))report.network.push({path:u.pathname,status:x.params.response.status})}
    else if(x.method==='Log.entryAdded'){const s=String(x.params.entry.text||'');if(/violates.*Content Security Policy|violates the following Content Security Policy/i.test(s)){const hashes=s.match(/sha256-[A-Za-z0-9+/=]{44}/g)||[];report.violations.push({kind:/style-src-attr/.test(s)?'style-attr':/style-src-elem/.test(s)?'style-element':'other',hashes:[...new Set(hashes)],diagnostic:s.replace(/https?:\/\/\S+/g,'[url]').replace(/[A-Za-z0-9_-]{20,}\.apps\.googleusercontent\.com/g,'[client]').slice(0,400)})}if(/origin is not allowed|invalid.client|client.*not found|unregistered origin/i.test(s))report.errors.push('client-or-origin-rejected')}}
   const call=(method,params={})=>new Promise((r,j)=>{const id=++n;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.delete(id))j(Error('CDP timeout'))},12000).unref()})
   const ev=async expression=>{const x=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error('evaluation failed');return x.result.value}
   await call('Page.enable');await call('Runtime.enable');await call('Network.enable');await call('Log.enable')
   await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile})
   await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('jomla_lang',"+JSON.stringify(lang)+");"+(role==='guest'?"localStorage.removeItem('supplierToken');":"localStorage.setItem('supplierToken',"+JSON.stringify('synthetic-'+role)+");")+"window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push({directive:e.effectiveDirective,blocked:e.blockedURI==='inline'?'inline':e.blockedURI==='eval'?'eval':'resource'}));"})
   await call('Page.navigate',{url:origin+route})
   await until(()=>ev("!!document.querySelector("+JSON.stringify(selector)+")"))
   await delay(650)
   report.geometry=await ev("({viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,secure:isSecureContext})")
   assert(report.geometry.secure)
   report.directives=await ev('window.__csp.slice()')
   report.pass=report.directives.length===0&&report.errors.length===0&&report.violations.length===0

  }catch(e){report.pass=false;report.failure=e.message}
  finally{if(ws)ws.close();if(chrome.exitCode===null){spawnSync('taskkill.exe',['/PID',String(chrome.pid),'/T','/F'],{stdio:'ignore'});await delay(800)}}
  results.push(report);console.log(JSON.stringify(report))
 }
 assert.equal(completions,0);assert.equal(results.length,33);assert(results.every(r=>r.pass))
}
main().catch(e=>{console.error('REACT_GIS_PREFLIGHT_FAIL',e.message);process.exitCode=1}).finally(async()=>{if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}try{fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:300})}catch{process.exitCode=1}console.log(JSON.stringify({attempts,completions,profilesRemoved:!fs.existsSync(root),status:process.exitCode?'FAIL':'PASS',realSdk:false,realAccount:false,readOnlyFixture:true}))})
