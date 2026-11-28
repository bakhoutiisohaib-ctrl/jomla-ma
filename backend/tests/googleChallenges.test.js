require('./helpers/pilotIsolation')
const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes,generateKeyPairSync}=require('node:crypto')
const jwt=require('jsonwebtoken')
const {createGoogleVerifier}=require('../services/googleIdentityVerifier')
const {COLLECTION,TTL_INDEX,TTL_MS,createGoogleChallenges}=require('../services/googleChallenges')
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'}
const clientId='synthetic-client.apps.googleusercontent.com'
const random=()=>randomBytes(32).toString('base64url')
let mongo,collection,now,context,service
const verifier=()=>createGoogleVerifier({clientId,resolveKey:async()=>jwk,clock:()=>Math.floor(now/1000)})
const build=(verify=verifier(),store=collection)=>createGoogleChallenges({collection:store,verify,clock:()=>now})
const sign=(nonce,extra={})=>jwt.sign({iss:'https://accounts.google.com',aud:clientId,sub:'synthetic-subject',nonce,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,...extra},privateKey,{algorithm:'RS256',keyid:jwk.kid})
const consume=(c,overrides={})=>service.consume({id:c.id,token:sign(c.nonce),context,...overrides})
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_google_challenge_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 collection=await mongoose.connection.db.createCollection(COLLECTION)
 await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{now=Date.now();context={intent:'login',browserSecret:random()};service=build();await collection.deleteMany({})})
test('actual signed token consumes challenge exactly once, including new service instance',async()=>{
 const c=await service.issue(context),row=await collection.findOne({})
 expect(c.id).not.toBe(c.nonce);expect(row._id).not.toBe(c.id);expect(row.browserHash).not.toBe(context.browserSecret)
 expect(row.expiresAt-row.issuedAt).toBe(TTL_MS);expect(row).not.toHaveProperty('token')
 expect(await consume(c)).toEqual({provider:'google',subject:'synthetic-subject'})
 await expect(build().consume({id:c.id,token:sign(c.nonce),context})).rejects.toMatchObject({status:401})
 expect(await collection.countDocuments()).toBe(0)
})
test('concurrent consumers across service instances release one proof only',async()=>{
 const c=await service.issue(context),token=sign(c.nonce)
 const results=await Promise.allSettled(Array.from({length:12},()=>build().consume({id:c.id,token,context})))
 expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1)
 expect(results.filter(x=>x.status==='rejected').every(x=>x.reason.status===401)).toBe(true)
})
test('wrong browser, intent, account, or session version rejected without burning correct challenge',async()=>{
 context={intent:'link',browserSecret:random(),accountId:'a'.repeat(24),tokenVersion:3}
 const c=await service.issue(context)
 for(const wrong of [{...context,browserSecret:random()},{intent:'login',browserSecret:context.browserSecret},{...context,accountId:'b'.repeat(24)},{...context,tokenVersion:4}])
   await expect(consume(c,{context:wrong})).rejects.toMatchObject({status:401})
 expect(await consume(c)).toMatchObject({subject:'synthetic-subject'})
})
test('expired row is refused even before asynchronous TTL deletion',async()=>{
 const c=await service.issue(context);now+=TTL_MS
 expect(await collection.countDocuments()).toBe(1)
 await expect(consume(c)).rejects.toMatchObject({status:401})
})
test('expiry during verification prevents release',async()=>{
 const c=await service.issue(context)
 const slow=build(async(token,nonce)=>{const proof=await verifier()(token,nonce);now+=TTL_MS;return proof})
 await expect(slow.consume({id:c.id,token:sign(c.nonce),context})).rejects.toMatchObject({status:401})
})
test('wrong signature or nonce cannot consume challenge',async()=>{
 const c=await service.issue(context)
 await expect(consume(c,{token:sign(random())})).rejects.toMatchObject({status:401})
 await expect(consume(c,{token:jwt.sign({sub:'x'},'fake')})).rejects.toMatchObject({status:401})
 expect(await consume(c)).toMatchObject({provider:'google'})
})
test('failed verifier does not release proof or remove challenge',async()=>{
 const c=await service.issue(context),bad=build(async()=>{throw Object.assign(Error('unavailable'),{status:503})})
 await expect(bad.consume({id:c.id,token:sign(c.nonce),context})).rejects.toMatchObject({status:503})
 expect(await collection.countDocuments()).toBe(1)
})
test('ambiguous deletion acknowledgement never releases proof',async()=>{
 const c=await service.issue(context)
 const store={indexes:(...a)=>collection.indexes(...a),findOne:(...a)=>collection.findOne(...a),deleteOne:async(...a)=>{await collection.deleteOne(...a);throw Error('lost response')}}
 await expect(build(verifier(),store).consume({id:c.id,token:sign(c.nonce),context})).rejects.toMatchObject({status:503})
 await expect(consume(c)).rejects.toMatchObject({status:401})
})
test('missing TTL index prevents issue and consume without automatic migration',async()=>{
 const c=await service.issue(context);await collection.dropIndex(TTL_INDEX)
 try{await expect(service.issue(context)).rejects.toMatchObject({status:503});await expect(consume(c)).rejects.toMatchObject({status:503})}
 finally{await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})}
})
test.each([null,{intent:'login',browserSecret:'short'},{intent:'login',browserSecret:random(),accountId:'a'.repeat(24)},{intent:'link',browserSecret:random(),accountId:'a'.repeat(24),tokenVersion:-1}])('invalid context %p rejected',async bad=>{await expect(service.issue(bad)).rejects.toMatchObject({status:401})})

test('malformed persisted browser scope is never accepted even when Mongo matches an array',async()=>{
 const c=await service.issue(context)
 const row=await collection.findOne({})
 await collection.updateOne({_id:row._id},{$set:{browserHash:[row.browserHash]}})
 await expect(consume(c)).rejects.toMatchObject({status:401})
 expect(await collection.countDocuments()).toBe(1)
})
test('wrong TTL definition refuses operation',async()=>{
 await collection.dropIndex(TTL_INDEX)
 try{
   await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:60})
   await expect(service.issue(context)).rejects.toMatchObject({status:503})
 }finally{await collection.dropIndex(TTL_INDEX);await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})}
})
test('inherited or extra scope fields rejected',async()=>{
 const inherited=Object.assign(Object.create({intent:'login'}),{browserSecret:random(),extra:true})
 await expect(service.issue(inherited)).rejects.toMatchObject({status:401})
})
