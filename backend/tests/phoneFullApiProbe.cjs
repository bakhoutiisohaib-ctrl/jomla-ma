'use strict'
// Test-only service. No production configuration or real accounts.
const fs=require('node:fs'),https=require('node:https'),http=require('node:http'),assert=require('node:assert/strict'),path=require('node:path')
const root=__dirname
async function main(){
 const [socketPath,uri,runtime,mode='direct']=process.argv.slice(2)
 assert.ok(['direct','proxy'].includes(mode))
 const proxy=mode==='proxy'
 assert.equal(process.getuid(),61172)
 assert.match(root,/^\/opt\/jomla-otp-lab-[A-Za-z0-9]+$/)
 assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:[0-9]+\/jomla_otp_full_fixture$/)
 assert.match(runtime,/^\/run\/jomla-otp-[a-f0-9]+-api$/)
 for(const x of ['ledger','broker-startup/used','mailbox'])assert.throws(()=>fs.readdirSync(path.join(root,x)),e=>e.code==='EACCES'||e.code==='EPERM')
 process.env.NODE_ENV='test'
 process.env.JWT_SECRET=fs.readFileSync(root+'/api-secrets/jwt','utf8')
 const mongoose=require('mongoose'),express=require('express')
 const {createAuthorizedPhoneIpcPilotRouter}=require('./services/phoneAuthorizedPilot')
 let server
 try{
  await mongoose.connect(uri,{auth:{username:'otp_fixture_api',password:fs.readFileSync(root+'/api-secrets/mongo','utf8')},authSource:'jomla_otp_full_fixture',autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:3000})
  const read=f=>fs.readFileSync(root+'/api-secrets/'+f)
  const router=await createAuthorizedPhoneIpcPilotRouter({startupDirectory:root+'/api-startup',referenceDirectory:root+'/reference',socketPath,ipcKey:fs.readFileSync(root+'/ipc.key'),otpKey:read('otp'),cookieKey:read('cookie'),abuseKey:read('abuse'),maxMessages:5,origin:proxy?'https://synthetic.example.test:8443':'https://synthetic.example.test'})
  const app=express();app.set('trust proxy',proxy?1:false)
  if(proxy)app.get('/api/auth/phone/__fixture_proxy',(req,res)=>res.set('Cache-Control','public, max-age=60').json({ip:req.ip,protocol:req.protocol,hostname:req.hostname,xff:req.get('x-forwarded-for'),xfp:req.get('x-forwarded-proto'),xfh:req.get('x-forwarded-host'),forwarded:Boolean(req.get('forwarded')),realIp:Boolean(req.get('x-real-ip')),bearer:req.get('authorization')==='Bearer synthetic-proxy-marker'}))
  app.use('/api/auth/phone',router)
  app.get('/health',(_req,res)=>res.json({ready:true}))
  server=proxy?http.createServer(app):https.createServer({key:read('tls.key'),cert:read('tls.crt'),minVersion:'TLSv1.2'},app)
  await new Promise((r,j)=>{server.once('error',j);server.listen(proxy?5000:0,'127.0.0.1',r)})
  fs.writeFileSync(runtime+'/port',String(server.address().port),{mode:0o600,flag:'wx'})
  console.log('API_READY')
  process.once('SIGTERM',async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await mongoose.disconnect();process.exit(0)})
 }catch(e){if(server?.listening)await new Promise(r=>server.close(r));await mongoose.disconnect();throw e}
}
main().catch(()=>{console.log('API_REFUSED');process.exitCode=1})
