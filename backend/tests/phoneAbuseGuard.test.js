require('./helpers/pilotIsolation')
const mongoose=require('mongoose'),{MongoMemoryServer}=require('mongodb-memory-server')
const {randomBytes}=require('node:crypto')
const {COLLECTION,TTL_INDEX,DAY,SHORT,ipScope,createPhoneAbuseGuard}=require('../services/phoneAbuseGuard')
const key=randomBytes(32),browser=()=>randomBytes(32).toString('base64url')
let mongo,collection,now
const build=(extra={})=>createPhoneAbuseGuard({collection,key,clock:()=>now,...extra})
const payload=(extra={})=>({phone:'+212612345678',ip:'192.0.2.1',browserSecret:browser(),begin:true,...extra})
const attempt=async(p)=>{try{await build()(p);return 200}catch(e){return e.status}}
beforeAll(async()=>{
 mongo=await MongoMemoryServer.create({instance:{dbName:'jomla_phone_abuse_isolated',storageEngine:'wiredTiger',args:['--wiredTigerCacheSizeGB','0.25']}})
 await mongoose.connect(mongo.getUri(),{autoIndex:false})
 collection=await mongoose.connection.db.createCollection(COLLECTION)
 await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})
})
afterAll(async()=>{await mongoose.disconnect();if(mongo)await mongo.stop()})
beforeEach(async()=>{now=Math.floor(Date.now()/DAY)*DAY+SHORT;await collection.deleteMany({})})
test.each([['192.0.2.1','192.0.2.1'],['::ffff:192.0.2.1','192.0.2.1'],['::ffff:c000:201','192.0.2.1'],['2001:db8:1234:5678::1','2001:db8:1234:5678::/64'],['2001:0DB8:1234:5678:0:0:0:2','2001:db8:1234:5678::/64']])('canonical IP %s', (input,expected)=>expect(ipScope(input)).toBe(expected))
test.each(['unknown','fe80::1%eth0','192.0.2.1,192.0.2.2',null])('invalid IP rejected %p',ip=>expect(()=>ipScope(ip)).toThrow('PHONE_ABUSE_UNAVAILABLE'))
test('same number aliases and distinct instances capped at four issues per UTC day',async()=>{
 const result=await Promise.all(Array.from({length:12},(_,i)=>attempt(payload({phone:i%2?'0612345678':'+212612345678',ip:'192.0.2.'+(i+1)}))))
 expect(result.filter(x=>x===200)).toHaveLength(4);expect(result.filter(x=>x===429)).toHaveLength(8)
 now+=SHORT;expect(await attempt(payload({ip:'192.0.2.99'}))).toBe(429)
})
test('completion count survives new challenges, browsers and IPs',async()=>{
 for(let i=0;i<10;i++)expect(await attempt(payload({begin:false,ip:'192.0.2.'+(i+1)}))).toBe(200)
 now+=SHORT;expect(await attempt(payload({begin:false,ip:'192.0.2.99'}))).toBe(429)
})
test('daily rollover does not rely on TTL deletion',async()=>{
 for(let i=0;i<4;i++)expect(await attempt(payload())).toBe(200)
 expect(await attempt(payload())).toBe(429)
 now+=DAY;expect(await attempt(payload())).toBe(200)
})
test('IPv6 rotating addresses within same /64 share short IP cap',async()=>{
 for(let i=1;i<=8;i++)expect(await attempt(payload({phone:'+2126'+String(i).padStart(8,'0'),ip:'2001:db8::'+i}))).toBe(200)
 expect(await attempt(payload({phone:'+212600000009',ip:'2001:db8::999'}))).toBe(429)
})
test('browser cap across IPs and numbers',async()=>{
 const browserSecret=browser()
 for(let i=0;i<6;i++)expect(await attempt(payload({browserSecret,phone:'+2126'+String(i).padStart(8,'0'),ip:'192.0.2.'+(i+1)}))).toBe(200)
 expect(await attempt(payload({browserSecret,phone:'+212600000010'}))).toBe(429)
})
test('authenticated account cap across numbers and browsers',async()=>{
 const accountId='a'.repeat(24)
 for(let i=0;i<4;i++)expect(await attempt(payload({accountId,phone:'+2126'+String(i).padStart(8,'0')}))).toBe(200)
 expect(await attempt(payload({accountId,phone:'+212600000010'}))).toBe(429)
})
test('global cap bounds distinct IPs, numbers and browser keys',async()=>{
 const results=await Promise.all(Array.from({length:75},(_,i)=>attempt(payload({phone:'+2126'+String(i).padStart(8,'0'),ip:'192.0.2.'+(i+1)}))))
 expect(results.filter(x=>x===200)).toHaveLength(60)
 expect(results.filter(x=>x===429)).toHaveLength(15)
 expect(await collection.countDocuments()).toBeLessThanOrEqual(181)
})
test('rows contain only opaque identifiers, count, expiry and version',async()=>{
 const p=payload({accountId:'a'.repeat(24)});await build()(p)
 const rows=await collection.find({}).toArray();expect(rows).toHaveLength(5)
 for(const row of rows){expect(Object.keys(row).sort()).toEqual(['_id','count','expiresAt','version']);expect(row._id).toMatch(/^[a-f0-9]{64}$/);expect(row.count).toBe(1)}
 const serialized=JSON.stringify(rows);for(const x of [p.phone,p.ip,p.browserSecret,p.accountId])expect(serialized).not.toContain(x)
})
test('missing TTL fails closed before any reservation',async()=>{
 await collection.dropIndex(TTL_INDEX)
 try{await expect(build()(payload())).rejects.toMatchObject({status:503});expect(await collection.countDocuments()).toBe(0)}
 finally{await collection.createIndex({expiresAt:1},{name:TTL_INDEX,expireAfterSeconds:0})}
})
test('ambiguous DB acknowledgement fails closed and retains reservation',async()=>{
 const wrapper={collectionName:COLLECTION,indexes:(...a)=>collection.indexes(...a),updateOne:async(...a)=>{await collection.updateOne(...a);throw Error('private detail')}}
 await expect(build({collection:wrapper})(payload())).rejects.toThrow('PHONE_ABUSE_UNAVAILABLE')
 expect(await collection.countDocuments()).toBe(1)
})
test('invalid inputs and key refuse without counters',async()=>{
 expect(()=>build({key:Buffer.alloc(31)})).toThrow('PHONE_ABUSE_UNAVAILABLE')
 await expect(build()(payload({browserSecret:'bad'}))).rejects.toMatchObject({status:503})
 await expect(build()(payload({accountId:'bad'}))).rejects.toMatchObject({status:503})
 expect(await collection.countDocuments()).toBe(0)
})

test('clock fence blocks rollback and forward jump before any new Mongo quota writes',async()=>{
 const {createPhoneClockFence}=require('../services/phoneClockFence')
 let wall=now,mono=0n
 const clock=createPhoneClockFence({wall:()=>wall,monotonic:()=>mono})
 const guard=build({clock})
 for(let i=0;i<4;i++)await guard(payload({ip:'192.0.2.'+(i+1)}))
 const snapshot=await collection.find({}).sort({_id:1}).toArray()
 wall+=DAY;mono+=1000000n
 await expect(guard(payload())).rejects.toMatchObject({status:503})
 wall=now-SHORT
 await expect(guard(payload())).rejects.toMatchObject({status:503})
 wall=now+2;mono=2000000n
 await expect(guard(payload())).rejects.toMatchObject({status:503})
 expect(await collection.find({}).sort({_id:1}).toArray()).toEqual(snapshot)
})
test('clock fence accepts actual elapsed UTC rollover; retains existing same-day quota',async()=>{
 const {createPhoneClockFence}=require('../services/phoneClockFence')
 let wall=now,mono=0n
 const guard=build({clock:createPhoneClockFence({wall:()=>wall,monotonic:()=>mono})})
 for(let i=0;i<4;i++)await guard(payload({ip:'192.0.2.'+(i+1)}))
 await expect(guard(payload())).rejects.toMatchObject({status:429})
 wall+=DAY;mono+=BigInt(DAY)*1000000n
 await expect(guard(payload())).resolves.toBeUndefined()
})
test('diagnostic: unguarded clock can reopen a different UTC window; not a safe default',async()=>{
 for(let i=0;i<4;i++)expect(await attempt(payload({ip:'192.0.2.'+(i+1)}))).toBe(200)
 expect(await attempt(payload())).toBe(429)
 now-=DAY
 expect(await attempt(payload())).toBe(200)
})
