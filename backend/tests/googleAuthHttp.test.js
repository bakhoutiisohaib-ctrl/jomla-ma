require('./helpers/pilotIsolation')
const express=require('express'),request=require('supertest'),mongoose=require('mongoose'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken')
const {generateKeyPairSync,randomBytes}=require('node:crypto')
const {MongoMemoryServer}=require('mongodb-memory-server')
const app=require('../server'),Supplier=require('../models/Supplier'),AuditLog=require('../models/AuditLog')
const identity=require('../services/externalIdentity')
const {generateToken}=require('../middleware/auth')
const {COLLECTION,TTL_INDEX}=require('../services/googleChallenges')
const {createGoogleAccountFlow}=require('../services/googleAccountFlow')
const {COOKIE,COOKIE_MS,HEADER,headerValue,createGoogleAuthRouter}=require('../routes/googleAuth')
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk={...publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256',use:'sig'}
const origin='https://synthetic.example.test',clientId='synthetic.apps.googleusercontent.com',password='Synthetic-only-password!',key=randomBytes(32)
const base='/api/auth/google'
let mongo,collection,flow,pilot,now,hash,seq=0
const sign=(c,sub='subject',extra={})=>jwt.sign({iss:'https://accounts.google.com',aud:clientId,sub,nonce:c.nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,...extra},privateKey,{algorithm:'RS256',keyid:jwk.kid})
function make(options={}){
 const a=express();a.set('trust proxy','loopback')
 a.use(base,createGoogleAuthRouter({enabled:true,origin,flow,cookieKey:key,clock:()=>now,...options}))
 a.use(app);return a
}
const post=(path,instance=pilot)=>request(instance).post(base+path).set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).set('Sec-Fetch-Site','same-origin').type('json')
const cookie=r=>r.headers['set-cookie'][0].split(';')[0]
async function account(extra={}){return Supplier.create({name:'Synthetic',email:'google-http-'+ ++seq+'@example.test',password:hash,role:'buyer',...extra})}
const auth=u=>'Bearer '+generateToken(u)
async function startLogin(){const r=await post('/login/challenge').send({});expect(r.status).toBe(200);return {c:r.body,ck:cookie(r),r}}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_google_http_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 await Supplier.createCollection();await Supplier.collection.createIndex({email:1},{unique:true})
 for(const {key,...opts} of identity.INDEXES)await Supplier.collection.createIndex(key,opts)
 collection=await mongoose.connection.db.createCollection(COLLECTION)
 await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
 hash=await bcrypt.hash(password,4)
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{now=Date.now();flow=createGoogleAccountFlow({collection,clientId,resolveKey:async()=>jwk,clock:()=>now});pilot=make();await Supplier.deleteMany({});await AuditLog.deleteMany({});await collection.deleteMany({})})
test('actual production app is disabled even with valid-looking request, no provider or DB operation',async()=>{
 const r=await post('/login/challenge',app).send({})
 expect(r.status).toBe(404);expect(r.body.code).toBe('GOOGLE_AUTH_DISABLED')
 expect(r.headers['cache-control']).toBe('private, no-store');expect(await collection.countDocuments()).toBe(0)
})
test('enabled adapter requires explicit HTTPS origin, key and flow',()=>{
 for(const options of [{origin:'http://synthetic.example.test'},{origin:origin+'/'},{cookieKey:Buffer.alloc(8)},{flow:null}])
   expect(()=>make(options)).toThrow('GOOGLE_AUTH_CONFIG_INVALID')
})
test.each(['buyer','supplier'])('real HTTP link then login for existing %s and profile/logout',async role=>{
 const user=await account({role}),a=auth(user)
 const begin=await post('/link/challenge').set('Authorization',a).send({})
 expect(begin.status).toBe(200)
 const ck=cookie(begin)
 const linked=await post('/link/complete').set('Authorization',a).set('Cookie',ck).send({id:begin.body.id,token:sign(begin.body),password})
 expect(linked.status).toBe(200);expect(linked.body.id).toBe(String(user._id))
 const {c,ck:loginCookie}=await startLogin()
 const completed=await post('/login/complete').set('Cookie',loginCookie).send({id:c.id,token:sign(c,'subject',{role:'admin'})})
 expect(completed.status).toBe(200);expect(completed.body.account.role).toBe(role)
 expect(completed.headers['cache-control']).toBe('private, no-store')
 const bearer='Bearer '+completed.body.token
 expect((await request(pilot).get('/api/suppliers/me/profile').set('Authorization',bearer)).status).toBe(200)
 expect((await request(pilot).post('/api/suppliers/logout').set('Authorization',bearer)).status).toBe(200)
 expect((await request(pilot).get('/api/suppliers/me/profile').set('Authorization',bearer)).status).toBe(401)
 expect(await Supplier.countDocuments()).toBe(1)
})
test('cookie is server generated, host-only, Secure HttpOnly Strict, with limited age',async()=>{
 const {r,ck}=await startLogin(),value=r.headers['set-cookie'][0]
 expect(value).toContain('Secure');expect(value).toContain('HttpOnly');expect(value).toContain('SameSite=Strict')
 expect(value).toContain('Path=/');expect(value).toContain('Max-Age=600');expect(value).not.toContain('Domain=')
 expect(ck.startsWith(COOKIE+'=')).toBe(true)
 expect(JSON.stringify(r.body)).not.toContain(ck.split('=')[1])
})
test('cross-origin, missing origin/header, insecure, cross-site and form POST rejected before DB',async()=>{
 const cases=[post('/login/challenge').set('Origin','https://attacker.test'),post('/login/challenge').unset('Origin'),post('/login/challenge').unset(HEADER),post('/login/challenge').set('X-Forwarded-Proto','http'),post('/login/challenge').set('Sec-Fetch-Site','cross-site'),post('/login/challenge').type('form')]
 for(const [i,r] of cases.entries()){const result=await r.send({});expect(result.status).toBe(i===5?415:403);expect(result.headers['cache-control']).toBe('private, no-store')}
 expect(await collection.countDocuments()).toBe(0)
})
test('no proxy trust means spoofed forwarded HTTPS cannot authorize',async()=>{
 const a=express();a.use(base,createGoogleAuthRouter({enabled:true,origin,flow,cookieKey:key,clock:()=>now}))
 expect((await post('/login/challenge',a).send({})).status).toBe(403)
})
test('GET, OPTIONS, URL parameters and forged body fields rejected',async()=>{
 expect((await request(pilot).get(base+'/login/challenge')).status).toBe(405)
 expect((await request(pilot).options(base+'/login/challenge')).status).toBe(405)
 expect((await post('/login/challenge?token=forged').send({})).status).toBe(400)
 expect((await post('/login/challenge').send({browserSecret:'forged'})).status).toBe(400)
 expect(await collection.countDocuments()).toBe(0)
})
test('wrong browser, absent cookie, tampering, duplicate cookie rejected; correct browser can finish once',async()=>{
 await account({authGoogleSubject:'subject'})
 const {c,ck}=await startLogin(),other=await startLogin()
 const payload={id:c.id,token:sign(c)}
 expect((await post('/login/complete').send(payload)).status).toBe(403)
 expect((await post('/login/complete').set('Cookie',other.ck).send(payload)).status).toBe(401)
 const bad=ck.slice(0,-1)+(ck.endsWith('a')?'b':'a')
 expect((await post('/login/complete').set('Cookie',bad).send(payload)).status).toBe(403)
 expect((await post('/login/complete').set('Cookie',ck+'; '+ck).send(payload)).status).toBe(403)
 expect((await post('/login/complete').set('Cookie',ck).send(payload)).status).toBe(200)
 expect((await post('/login/complete').set('Cookie',ck).send(payload)).status).toBe(401)
})
test('server-side cookie expiry enforced independent of client retention',async()=>{
 const {c,ck}=await startLogin(),token=sign(c);now+=COOKIE_MS
 expect((await post('/login/complete').set('Cookie',ck).send({id:c.id,token})).status).toBe(403)
})
test('link requires current bearer; account and session values never read from body',async()=>{
 const a=await account(),b=await account()
 expect((await post('/link/challenge').send({})).status).toBe(401)
 const r=await post('/link/challenge').set('Authorization',auth(a)).send({})
 expect(r.status).toBe(200);const payload={id:r.body.id,token:sign(r.body),password}
 expect((await post('/link/complete').set('Authorization',auth(b)).set('Cookie',cookie(r)).send(payload)).status).toBe(401)
 expect((await post('/link/complete').set('Authorization',auth(a)).set('Cookie',cookie(r)).send({...payload,session:{id:String(b._id),tokenVersion:0}})).status).toBe(400)
 await Supplier.updateOne({_id:a._id},{$inc:{tokenVersion:1}})
 expect((await post('/link/complete').set('Authorization',auth(a)).set('Cookie',cookie(r)).send(payload)).status).toBe(401)
 expect(await Supplier.countDocuments({authGoogleSubject:'subject'})).toBe(0)
})
test('unlinked Google email is not a registration or login',async()=>{
 const a=await account(),{c,ck}=await startLogin()
 const r=await post('/login/complete').set('Cookie',ck).send({id:c.id,token:sign(c,'unlinked',{email:a.email,email_verified:true})})
 expect(r.status).toBe(401);expect(r.body).toEqual({code:'GOOGLE_AUTH_REJECTED'});expect(await Supplier.countDocuments()).toBe(1)
})
test('invalid JSON and oversized body sanitized, no raw credentials echoed',async()=>{
 const r=await post('/login/complete').send('{"token":"secret-marker"')
 expect(r.status).toBe(400);expect(r.body).toEqual({code:'GOOGLE_REQUEST_INVALID'})
 const big=await post('/login/complete').send({token:'x'.repeat(25000)})
 expect(big.status).toBe(413);expect(big.body).toEqual({code:'GOOGLE_REQUEST_TOO_LARGE'})
})
test('provider and internal errors sanitized',async()=>{
 const fake={...flow,beginLogin:async()=>{throw Error('private-provider-secret')}}
 const r=await post('/login/challenge',make({flow:fake})).send({})
 expect(r.status).toBe(503);expect(r.body).toEqual({code:'GOOGLE_AUTH_UNAVAILABLE'})
})
test('shared per-IP budget applies to all operations and rejects before issuing challenge',async()=>{
 for(let i=0;i<30;i++)expect((await post('/login/challenge').set('Origin','https://attacker.test').send({})).status).toBe(403)
 const r=await post('/login/challenge').send({})
 expect(r.status).toBe(429);expect(r.body.code).toBe('GOOGLE_AUTH_RATE_LIMITED');expect(await collection.countDocuments()).toBe(0)
})

test('cookie renewal preserves earlier same-browser challenge without exposing binding secret',async()=>{
 await account({authGoogleSubject:'subject'})
 const {c,ck}=await startLogin()
 now+=1000
 const another=await post('/login/challenge').set('Cookie',ck).send({})
 expect(another.status).toBe(200)
 const renewed=cookie(another)
 expect(renewed).not.toBe(ck);expect(another.body.id).not.toBe(c.id)
 expect((await post('/login/complete').set('Cookie',renewed).send({id:c.id,token:sign(c)})).status).toBe(200)
 expect((await post('/login/complete').set('Cookie',renewed).send({id:another.body.id,token:sign(another.body)})).status).toBe(200)
})
test('encoded body and malformed cookie fail before challenge issuance',async()=>{
 expect((await post('/login/challenge').set('Content-Encoding','gzip').send({})).status).toBe(415)
 expect((await post('/login/challenge').set('Cookie',COOKIE+'=not-signed').send({})).status).toBe(403)
 expect(await collection.countDocuments()).toBe(0)
})
test('non-Error rejection and invalid status never leak details or crash',async()=>{
 for(const error of [null,Object.assign(Error('sensitive'),{status:'__proto__'})]){
   const fake={...flow,beginLogin:async()=>{throw error}}
   const r=await post('/login/challenge',make({flow:fake})).send({})
   expect(r.status).toBe(503);expect(r.body).toEqual({code:'GOOGLE_AUTH_UNAVAILABLE'})
   expect(r.headers['referrer-policy']).toBe('no-referrer')
 }
})

test('phone authentication is also explicitly disabled in the actual app',async()=>{
 const r=await request(app).post('/api/auth/phone/login/challenge').send({phone:'0612345678'})
 expect(r.status).toBe(404)
 expect(r.body).toEqual({code:'PHONE_AUTH_DISABLED'})
 expect(r.headers['cache-control']).toBe('private, no-store')
})

test('method discovery advertises neither unconfigured provider',async()=>{
 const r=await request(app).get('/api/auth/methods')
 expect(r.status).toBe(200)
 expect(r.body).toEqual({google:false,phone:false})
 expect(r.headers['cache-control']).toBe('private, no-store')
})
