require('./helpers/pilotIsolation')
const mongoose=require('mongoose')
const {MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes}=require('node:crypto')
const {COLLECTION,TTL_INDEX,TTL_MS,RETENTION_MS,MAX_ATTEMPTS,normalizePhone,createPhoneChallenges}=require('../services/phoneChallenges')
let mongo,collection,now,context,deliver,service
const key=randomBytes(32),phone='+212612345678'
const browser=()=>randomBytes(32).toString('base64url')
const build=(d=deliver,c=collection)=>createPhoneChallenges({collection:c,key,deliver:d,clock:()=>now})
const issue=()=>service.issue({phone,context})
const code=()=>deliver.mock.calls[0][0].code
const consume=(c,overrides={})=>service.consume({phone,context,id:c.id,code:code(),...overrides})
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_phone_otp_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 collection=await mongoose.connection.db.createCollection(COLLECTION)
 await collection.createIndex({retentionUntil:1},{name:TTL_INDEX,expireAfterSeconds:0})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{now=Date.now();context={intent:'login',browserSecret:browser()};deliver=jest.fn(async()=>({accepted:true}));service=build();await collection.deleteMany({})})
test.each(['0612345678','06 12 34 56 78','+212612345678','+212 6-12-34-56-78'])('normalizes %s',v=>expect(normalizePhone(v)).toBe(phone))
test.each(['+33612345678','0522123456','+2120612345678','0612345678\n','٠٦١٢٣٤٥٦٧٨',null])('rejects %p',v=>expect(()=>normalizePhone(v)).toThrow('PHONE_PROOF_INVALID'))
test('OTP is sent only to delivery adapter, no plaintext persisted or returned',async()=>{
 const c=await issue(),row=await collection.findOne({})
 expect(code()).toMatch(/^[0-9]{6}$/);expect(deliver.mock.calls[0][0].phone).toBe(phone)
 expect(c).toEqual({id:expect.any(String),expiresAt:expect.any(String)})
 expect(row).not.toHaveProperty('phone');expect(row).not.toHaveProperty('code')
 expect(row.codeHash).toMatch(/^[a-f0-9]{64}$/)
 expect(await consume(c)).toEqual({provider:'phone',subject:phone})
 await expect(consume(c)).rejects.toMatchObject({status:401})
 expect((await collection.findOne({}))).not.toHaveProperty('codeHash')
})
test('concurrent send across instances yields one delivery',async()=>{
 const results=await Promise.allSettled(Array.from({length:12},()=>build().issue({phone,context})))
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(deliver).toHaveBeenCalledTimes(1)
 expect(results.filter(r=>r.status==='rejected').every(r=>r.reason.status===429)).toBe(true)
})
test('concurrent correct OTP releases one proof',async()=>{
 const c=await issue(),payload={phone,context,id:c.id,code:code()}
 const results=await Promise.allSettled(Array.from({length:12},()=>build().consume(payload)))
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
})
test('five wrong guesses lock OTP across instances; no new challenge resets quota',async()=>{
 const c=await issue(),wrong=code()==='000000'?'111111':'000000'
 await Promise.allSettled(Array.from({length:12},()=>build().consume({phone,context,id:c.id,code:wrong})))
 expect((await collection.findOne({})).attempts).toBe(MAX_ATTEMPTS)
 await expect(consume(c)).rejects.toMatchObject({status:401})
 await expect(issue()).rejects.toMatchObject({status:429})
})
test('scope, number and intent isolated',async()=>{
 const c=await issue()
 for(const overrides of [{phone:'+212712345678'},{context:{...context,browserSecret:browser()}},{context:{intent:'link',browserSecret:context.browserSecret,accountId:'a'.repeat(24),tokenVersion:0}}])await expect(consume(c,overrides)).rejects.toMatchObject({status:401})
 expect((await collection.findOne({})).attempts).toBe(0);expect(await consume(c)).toMatchObject({provider:'phone'})
})
test('expiry checked without waiting for TTL; cooldown survives success or expiry',async()=>{
 const c=await issue();now+=TTL_MS
 await expect(consume(c)).rejects.toMatchObject({status:401});await expect(issue()).rejects.toMatchObject({status:429})
 now+=RETENTION_MS-TTL_MS;const next=await issue();expect(next.id).not.toBe(c.id)
})
test('ambiguous delivery remains unusable and cannot be resent immediately',async()=>{
 deliver.mockRejectedValue(Error('sensitive transport'))
 await expect(issue()).rejects.toMatchObject({status:503,message:'PHONE_PROOF_UNAVAILABLE'})
 expect((await collection.findOne({})).state).toBe('sending');await expect(issue()).rejects.toMatchObject({status:429})
})
test('unacknowledged consumption fails closed even if mutation happened',async()=>{
 const c=await issue(),store={indexes:(...a)=>collection.indexes(...a),findOne:(...a)=>collection.findOne(...a),updateOne:async(...a)=>{await collection.updateOne(...a);throw Error('lost response')}}
 await expect(build(deliver,store).consume({phone,context,id:c.id,code:code()})).rejects.toMatchObject({status:503})
 await expect(consume(c)).rejects.toMatchObject({status:401})
})
test('missing TTL or delivery config cannot issue',async()=>{
 await collection.dropIndex(TTL_INDEX)
 try{await expect(issue()).rejects.toMatchObject({status:503});expect(deliver).not.toHaveBeenCalled()}finally{await collection.createIndex({retentionUntil:1},{name:TTL_INDEX,expireAfterSeconds:0})}
 expect(()=>createPhoneChallenges({collection,key})).toThrow('PHONE_PROOF_UNAVAILABLE')
})

test('unresponsive delivery adapter times out and leaves no usable challenge',async()=>{
 deliver.mockImplementation(()=>new Promise(()=>{}))
 await expect(issue()).rejects.toMatchObject({status:503})
 expect((await collection.findOne({})).state).toBe('sending')
 await expect(issue()).rejects.toMatchObject({status:429})
},10000)
test('failed acknowledgement or malformed delivery result cannot make a code ready',async()=>{
 deliver.mockResolvedValue({accepted:false})
 await expect(issue()).rejects.toMatchObject({status:503})
 expect((await collection.findOne({})).state).toBe('sending')
})
