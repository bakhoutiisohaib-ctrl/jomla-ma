require('./helpers/pilotIsolation')
const mongoose=require('mongoose'),express=require('express'),request=require('supertest')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes}=require('node:crypto')
const {COLLECTION,BUDGET_ID,createBudgetedSmsDelivery}=require('../services/smsBudget')
const {COLLECTION:CHALLENGES,TTL_INDEX}=require('../services/phoneChallenges')
const {createPhonePilotRouter}=require('../services/phonePilotAuth')
const {COLLECTION:ABUSE,TTL_INDEX:ABUSE_TTL}=require('../services/phoneAbuseGuard')
const {HEADER,headerValue}=require('../routes/phoneAuth')
const Supplier=require('../models/Supplier'),identity=require('../services/externalIdentity')
const app=require('../server')
const origin='https://synthetic.example.test',phone='+212612345678',code='012345'
const payload=()=>({phone,code,signal:new AbortController().signal})
const otpKey=randomBytes(32),cookieKey=randomBytes(32),abuseKey=randomBytes(32)
let mongo,budget,challenges,abuse,deliver
const build=(extra={})=>createBudgetedSmsDelivery({collection:budget,maxMessages:5,deliver,...extra})
const used=async()=>(await budget.findOne({_id:BUDGET_ID}))?.used
const provision=async(extra={})=>budget.replaceOne({_id:BUDGET_ID},{_id:BUDGET_ID,version:1,enabled:true,maxMessages:5,used:0,...extra},{upsert:true})
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_sms_budget_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 abuse=await mongoose.connection.db.createCollection(ABUSE)
 await abuse.createIndex({expiresAt:1},{name:ABUSE_TTL,expireAfterSeconds:0})
 budget=await mongoose.connection.db.createCollection(COLLECTION)
 challenges=await mongoose.connection.db.createCollection(CHALLENGES)
 await challenges.createIndex({retentionUntil:1},{name:TTL_INDEX,expireAfterSeconds:0})
 await Supplier.createCollection()
 for(const {key,...opts} of identity.INDEXES)await Supplier.collection.createIndex(key,opts)
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{await budget.deleteMany({});await challenges.deleteMany({});await abuse.deleteMany({});await provision();deliver=jest.fn(async()=>({accepted:true,privateMetadata:'discard'}))})
test('global cap atomic across instances and distinct destinations; persists across new factory',async()=>{
 const results=await Promise.allSettled(Array.from({length:24},(_,i)=>build()({...payload(),phone:'+2126'+String(i).padStart(8,'0')})))
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(5)
 expect(deliver).toHaveBeenCalledTimes(5);expect(await used()).toBe(5)
 await expect(build()(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await used()).toBe(5)
})
test('only canonical phone/code/signal reach delivery; return sanitized',async()=>{
 const p=payload();expect(await build()({...p,extra:'not forwarded'})).toEqual({accepted:true})
 expect(deliver).toHaveBeenCalledWith(p);expect(await used()).toBe(1)
 const row=await budget.findOne({_id:BUDGET_ID})
 expect(Object.keys(row).sort()).toEqual(['_id','enabled','maxMessages','used','version'].sort())
})
test.each([{enabled:false},{maxMessages:6},{version:2},{used:5},{used:-1},{used:'0'},{used:0.5}])('invalid or exhausted provisioned record fails closed: %p',async extra=>{
 await provision(extra);await expect(build()(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(deliver).not.toHaveBeenCalled()
})
test('missing budget cannot be recreated by a send',async()=>{
 await budget.deleteMany({});await expect(build()(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await budget.countDocuments()).toBe(0);expect(deliver).not.toHaveBeenCalled()
})
test.each([{maxMessages:0},{maxMessages:1001},{maxMessages:1.5},{deliver:null},{collection:null}])('invalid configuration refused %p',extra=>{
 expect(()=>build(extra)).toThrow('SMS_DELIVERY_UNAVAILABLE')
})
test.each([{phone:'0612345678'},{phone:'+33612345678'},{code:'12345'},{signal:null}])('malformed payload refused before quota %p',async extra=>{
 await expect(build()({...payload(),...extra})).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await used()).toBe(0);expect(deliver).not.toHaveBeenCalled()
})
test('already aborted request does not reserve',async()=>{
 const ctrl=new AbortController();ctrl.abort();await expect(build()({...payload(),signal:ctrl.signal})).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await used()).toBe(0);expect(deliver).not.toHaveBeenCalled()
})
test('abort after acknowledged reservation consumes quota but never delivers',async()=>{
 const ctrl=new AbortController(),wrapper={collectionName:COLLECTION,updateOne:async(...args)=>{const r=await budget.updateOne(...args);ctrl.abort();return r}}
 await expect(build({collection:wrapper})({...payload(),signal:ctrl.signal})).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await used()).toBe(1);expect(deliver).not.toHaveBeenCalled()
})
test('ambiguous database acknowledgement never sends; reservation not refunded',async()=>{
 const wrapper={collectionName:COLLECTION,updateOne:async(...args)=>{await budget.updateOne(...args);throw Error('private db detail')}}
 await expect(build({collection:wrapper})(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await used()).toBe(1);expect(deliver).not.toHaveBeenCalled()
})
test('provider rejection and ambiguous outcome retain quota, no automatic retry',async()=>{
 deliver.mockRejectedValueOnce(Error('private provider detail')).mockResolvedValueOnce({accepted:false})
 const send=build()
 await expect(send(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 await expect(send(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(deliver).toHaveBeenCalledTimes(2);expect(await used()).toBe(2)
})
const config=()=>({collection:challenges,budgetCollection:budget,abuseCollection:abuse,maxMessages:5,deliver,otpKey,cookieKey,abuseKey,origin})
test('pilot assembly requires separate secrets, explicit quota, explicit transport',()=>{
 for(const extra of [{cookieKey:otpKey},{otpKey:Buffer.alloc(31)},{budgetCollection:null},{deliver:null},{collection:budget},{origin:'http://synthetic.example.test'}])expect(()=>createPhonePilotRouter({...config(),...extra})).toThrow()
})
test('actual Express pilot challenge reserves before delivery and refuses exhausted cap; default server stays disabled',async()=>{
 await provision({maxMessages:1})
 const pilot=express();pilot.set('trust proxy','loopback')
 pilot.use('/api/auth/phone',createPhonePilotRouter({...config(),maxMessages:1}))
 const post=(a,p)=>request(a).post('/api/auth/phone/login/challenge').set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).send({phone:p})
 const first=await post(pilot,phone);expect(first.status).toBe(200)
 expect(Object.keys(first.body).sort()).toEqual(['expiresAt','id']);expect(await used()).toBe(1)
 const second=await post(pilot,'+212712345678');expect(second.status).toBe(503)
 expect(second.body).toEqual({code:'PHONE_AUTH_UNAVAILABLE'});expect(deliver).toHaveBeenCalledTimes(1)
 expect(await challenges.countDocuments({state:'ready'})).toBe(1)
 expect(await challenges.countDocuments({state:'sending'})).toBe(1)
 expect((await post(app,'+212712345679')).status).toBe(404)
 expect((await request(app).get('/api/auth/methods')).body).toEqual({google:false,phone:false})
 expect(await used()).toBe(1);expect(deliver).toHaveBeenCalledTimes(1)
})

test('pilot refuses missing abuse collection or non-independent abuse key',()=>{
 for(const extra of [{abuseCollection:null},{abuseKey:null},{abuseKey:otpKey},{abuseKey:cookieKey}])expect(()=>createPhonePilotRouter({...config(),...extra})).toThrow()
})
test('two HTTP pilot instances share IP quota; denied request never reserves SMS budget',async()=>{
 await provision({maxMessages:20})
 const clock=()=>Math.floor(Date.now()/900000)*900000+1000
 const make=()=>{const p=express();p.set('trust proxy','loopback');p.use('/api/auth/phone',createPhonePilotRouter({...config(),maxMessages:20,clock}));return p}
 const a=make(),b=make()
 const post=(app,phone,ip)=>request(app).post('/api/auth/phone/login/challenge').set('X-Forwarded-Proto','https').set('X-Forwarded-For',ip).set('Origin',origin).set(HEADER,headerValue).send({phone})
 for(let i=1;i<=8;i++)expect((await post(i%2?a:b,'+2126'+String(i).padStart(8,'0'),'2001:db8::'+i)).status).toBe(200)
 const denied=await post(make(),'+212600000009','2001:db8::99')
 expect(denied.status).toBe(429);expect(denied.body).toEqual({code:'PHONE_AUTH_RATE_LIMITED'})
 expect(await used()).toBe(8);expect(deliver).toHaveBeenCalledTimes(8);expect(await challenges.countDocuments()).toBe(8)
})
test('missing abuse TTL blocks actual pilot before challenge or delivery reservation',async()=>{
 await abuse.dropIndex(ABUSE_TTL)
 try{
  const pilot=express();pilot.set('trust proxy','loopback');pilot.use('/api/auth/phone',createPhonePilotRouter(config()))
  const r=await request(pilot).post('/api/auth/phone/login/challenge').set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).send({phone})
  expect(r.status).toBe(503);expect(await used()).toBe(0);expect(deliver).not.toHaveBeenCalled();expect(await challenges.countDocuments()).toBe(0)
 }finally{await abuse.createIndex({expiresAt:1},{name:ABUSE_TTL,expireAfterSeconds:0})}
})


test('single-hop proxy overwrites hostile forwarding values before shared OTP quota; direct untrusted HTTP is denied',async()=>{
 const http=require('node:http')
 await provision({maxMessages:20})
 const clock=()=>Math.floor(Date.now()/900000)*900000+1000
 const make=trust=>{const p=express();p.set('trust proxy',trust);p.use('/api/auth/phone',createPhonePilotRouter({...config(),maxMessages:20,clock}));return p}
 const servers=[]
 const start=async handler=>{const s=http.createServer(handler);await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)});servers.push(s);return s}
 const proxy=async(upstream,scheme)=>start((req,res)=>{
  // Test-only proxy: fixed lab scheme models trusted TLS termination, not real TLS.
  const headers={...req.headers,'x-forwarded-for':req.socket.remoteAddress,'x-forwarded-proto':scheme,'x-forwarded-host':'synthetic.example.test'}
  delete headers.forwarded;delete headers['x-real-ip']
  const q=http.request({hostname:'127.0.0.1',port:upstream.address().port,path:req.url,method:req.method,headers},answer=>{res.writeHead(answer.statusCode,answer.headers);answer.pipe(res)})
  q.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()})
  req.pipe(q)
 })
 const post=(s,i)=>request(s).post('/api/auth/phone/login/challenge')
  .set('X-Forwarded-For','198.51.100.'+i+', 203.0.113.'+i)
  .set('X-Real-IP','192.0.2.'+i).set('Forwarded','for=192.0.2.'+i)
  .set('X-Forwarded-Proto','https').set('X-Forwarded-Host','evil.example.test')
  .set('Origin',origin).set(HEADER,headerValue).send({phone:'+2126'+String(i).padStart(8,'0')})
 try{
  const a=await start(make(1)),b=await start(make(1)),direct=await start(make(false))
  const pa=await proxy(a,'https'),pb=await proxy(b,'https'),plain=await proxy(a,'http')
  expect((await post(direct,10)).status).toBe(403)
  expect((await post(plain,11)).status).toBe(403)
  expect(await used()).toBe(0)
  expect(deliver).not.toHaveBeenCalled()
  for(let i=1;i<=8;i++)expect((await post(i%2?pa:pb,i)).status).toBe(200)
  const denied=await post(pb,9)
  expect(denied.status).toBe(429)
  expect(denied.body).toEqual({code:'PHONE_AUTH_RATE_LIMITED'})
  expect(await used()).toBe(8)
  expect(deliver).toHaveBeenCalledTimes(8)
  expect(await challenges.countDocuments()).toBe(8)
 }finally{
  for(const s of servers.reverse())await new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()))
 }
})

test('diagnostic: restoring earlier enabled Mongo budget can reopen spent slots without an independent ledger',async()=>{
 const earlier=await budget.findOne({_id:BUDGET_ID})
 for(let i=0;i<5;i++)await build()(payload())
 await expect(build()(payload())).rejects.toThrow('SMS_DELIVERY_UNAVAILABLE')
 expect(await used()).toBe(5)
 // Logical rewind of one document in disposable Mongo only; not backup acceptance.
 await budget.replaceOne({_id:BUDGET_ID},earlier)
 await expect(build()(payload())).resolves.toEqual({accepted:true})
 expect(await used()).toBe(1)
 expect(deliver).toHaveBeenCalledTimes(6)
})
