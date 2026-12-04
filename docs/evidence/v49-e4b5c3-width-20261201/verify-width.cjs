'use strict'
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn,spawnSync,execFileSync}=require('node:child_process')
const build=process.argv[2],clientId=process.env.JOMLA_TEST_GOOGLE_CLIENT_ID
assert(/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId||''))
const manifest=JSON.parse(fs.readFileSync(path.join(build,'asset-manifest.json'),'utf8'))
assert(/^\/static\/js\/main\.[a-f0-9]+\.js$/.test(manifest.files['main.js']));assert.equal(manifest.files['main.css'],'/static/css/main.8ac26b65.css')
const csp=require('./reviewed-policy.cjs').assertReviewedBuild(build)
const root=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-e4b5c3-gis-')),origin='https://localhost:5138'
const key=path.join(root,'key.pem'),cert=path.join(root,'cert.pem'),delay=ms=>new Promise(r=>setTimeout(r,ms))
let server,attempts=0,completions=0
const results=[]

function json(r,status,v){r.writeHead(status,{'Content-Type':'application/json'});r.end(JSON.stringify(v))}
async function main(){
 execFileSync('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',key,'-out',cert],{stdio:'ignore'})
 const pin=crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({type:'spki',format:'der'})).digest('base64')
 server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(q,r)=>{
  if(q.headers.host!=='localhost:5138'){r.writeHead(400);return r.end()}
  r.setHeader('Cache-Control','no-store');r.setHeader('Content-Security-Policy',csp);r.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');r.setHeader('Referrer-Policy','strict-origin-when-cross-origin');r.setHeader('X-Content-Type-Options','nosniff')
  const u=new URL(q.url,origin)
  if(q.method==='GET'&&u.pathname==='/api/auth/methods')return json(r,200,{google:true,phone:false,googleClientId:clientId})
  if(q.method==='POST'&&u.pathname==='/api/auth/google/login/challenge'&&q.headers.origin===origin&&q.headers['x-jomla-auth-intent']==='google-v1'){attempts++;q.resume();return json(r,200,{id:crypto.randomBytes(32).toString('base64url'),nonce:crypto.randomBytes(32).toString('base64url'),expiresAt:new Date(Date.now()+300000).toISOString()})}
  if(u.pathname.endsWith('/complete')){completions++;q.resume();return json(r,403,{code:'PREFLIGHT_NO_LOGIN'})}
  if(u.pathname.startsWith('/api/'))return json(r,404,{code:'NOT_IN_RENDER_PREFLIGHT'})
  const f=u.pathname==='/login'||u.pathname==='/'?'index.html':u.pathname.slice(1),p=path.resolve(build,f)
  if(q.method!=='GET'||!p.startsWith(path.resolve(build)+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){r.writeHead(404);return r.end()}
  const ext=path.extname(p);r.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'})[ext]||'application/octet-stream');fs.createReadStream(p).pipe(r)
 })
 await new Promise((r,j)=>{server.once('error',j);server.listen(5138,'127.0.0.1',r)})
 for(const [lang,w,h,mobile] of [['en',1280,800,false],['ar',390,844,true],['fr',390,844,true],['ar',360,800,true],['fr',414,896,true],['en',768,1024,true],['ar',320,740,true],['fr',375,812,true]]){
  const profile=path.join(root,lang+'-'+w),chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--ignore-certificate-errors-spki-list='+pin,'--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'})
  let ws
  const report={lang,w,h,mobile,network:[],violations:[],errors:[],checks:[]}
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
   await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('jomla_lang',"+JSON.stringify(lang)+");window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push({directive:e.effectiveDirective,tag:e.target?.tagName||null,classes:typeof e.target?.className===\x27string\x27?e.target.className.slice(0,120):null,source:e.sourceFile?new URL(e.sourceFile,location.href).origin:null,sample:e.sample||null}));"})
   await call('Page.navigate',{url:origin+'/login'})
   await until(()=>ev("document.querySelector('.auth-method-options')?.children.length===2"))
   assert(await ev("isSecureContext&&!!document.querySelector('.auth-card input[type=email]')"));report.checks.push('original login and Google/email selector')
   await ev("[...document.querySelectorAll('.auth-method-options button')].find(b=>b.textContent.trim()==='Google').click()")
   await until(()=>ev("!!document.querySelector('.external-auth-panel form .auth-submit')"))
   await ev("document.querySelector('.external-auth-panel form .auth-submit').click()")
   await until(()=>ev("!!document.querySelector('.google-official-target iframe')"))
   await until(()=>report.network.some(x=>x.path==='/gsi/button'&&x.status===200))
   await delay(700)
   report.geometry=await ev("(()=>{const t=document.querySelector('.google-official-target'),i=t.querySelector('iframe'),r=i.getBoundingClientRect(),c=document.querySelector('.auth-card').getBoundingClientRect();return {targetWidth:t.clientWidth,iframeWidth:r.width,iframeHeight:r.height,viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,insideCard:r.left>=c.left-1&&r.right<=c.right+1}})()")
   assert(report.geometry.iframeWidth>0&&report.geometry.iframeHeight>0);assert(report.geometry.scroll<=report.geometry.viewport+1);assert(report.geometry.insideCard)
   report.providerStyles=await ev("Array.from(document.querySelectorAll('.google-official-target [style]')).map(e=>({tag:e.tagName,style:e.getAttribute('style')})).filter(e=>e.style&&e.style.length<300)")
   report.providerStyles=report.providerStyles.map(e=>({...e,hash:crypto.createHash('sha256').update(e.style).digest('base64')}))
   report.checks.push('real GIS button visible without horizontal overflow')
   report.directives=await ev('window.__csp.slice()')
   await ev("[...document.querySelectorAll('.external-auth-panel button')].find(b=>b.type==='button').click()")
   await until(()=>ev("!document.querySelector('.google-official-target iframe')&&!!document.querySelector('.external-auth-panel form .auth-submit')"))
   report.checks.push('actual React cancel restores initial panel')
   await ev("document.querySelector('.auth-method-options button:first-child').click()")
   await until(()=>ev("!!document.querySelector('.auth-card input[type=email]')"))
   report.checks.push('email fallback restored')
   report.directives=await ev('window.__csp.slice()')
   const positive=report.directives.length===0&&report.errors.length===0&&report.violations.length===0
   report.positive=positive
   const providerLogCount=report.violations.length
   // Intentional negative controls, after capturing the provider result.
   await ev(`(()=>{window.__csp=[];window.__probeExecuted=false;
      const n=document.createElement('div');n.id='csp-probe';document.body.append(n);
      n.setAttribute('style','position:fixed;left:12345px');
      const style=document.createElement('style');style.textContent='#csp-probe{top:12345px}';document.head.append(style);
      const s=document.createElement('script');s.textContent='window.__probeExecuted=true';document.head.append(s);
      const b=document.createElement('button');b.setAttribute('onclick','window.__probeExecuted=true');document.body.append(b);b.click();
      const f=document.createElement('iframe');f.src='https://csp-probe.invalid/frame';document.body.append(f);
      fetch('https://csp-probe.invalid/connect').catch(()=>{});
      return true})()`)
   const wanted=['style-src-attr','style-src-elem','script-src-elem','script-src-attr','frame-src','connect-src']
   await until(async()=>{const got=await ev('window.__csp.map(x=>x.directive)');return wanted.every(x=>got.includes(x))},8000)
   report.negative=await ev(`(()=>{const n=document.getElementById('csp-probe'),s=getComputedStyle(n);return {directives:[...new Set(window.__csp.map(x=>x.directive))].sort(),scriptBlocked:!window.__probeExecuted,styleBlocked:s.left!=='12345px'&&s.top!=='12345px'}})()`)
   assert(report.negative.scriptBlocked&&report.negative.styleBlocked)
   report.negativeLogCount=report.violations.length-providerLogCount
   report.violations=report.violations.slice(0,providerLogCount)
   report.pass=positive&&wanted.every(x=>report.negative.directives.includes(x))

  }catch(e){report.pass=false;report.failure=e.message}
  finally{if(ws)ws.close();if(chrome.exitCode===null){spawnSync('taskkill.exe',['/PID',String(chrome.pid),'/T','/F'],{stdio:'ignore'});await delay(800)}}
  results.push(report);console.log(JSON.stringify(report))
 }
 assert.equal(completions,0);assert.equal(attempts,8);assert(results.every(r=>r.pass))
}
main().catch(e=>{console.error('REACT_GIS_PREFLIGHT_FAIL',e.message);process.exitCode=1}).finally(async()=>{if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}try{fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:300})}catch{process.exitCode=1}console.log(JSON.stringify({attempts,completions,profilesRemoved:!fs.existsSync(root),status:process.exitCode?'FAIL':'PASS',realSdk:true,realAccount:false,syntheticChallenge:true}))})
