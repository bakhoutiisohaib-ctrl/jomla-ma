const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{Readable}=require('node:stream')
const {createEnvoiSmsSandboxDelivery}=require('../services/envoiSmsSandbox')
const apiKey='env_test_SYNTHETIC_FIXTURE',ip='192.0.2.10',phone='+212600000001',code='012345'
const payload=(x={})=>({phone,code,signal:new AbortController().signal,...x})
const denied={code:'SMS_DELIVERY_UNAVAILABLE',status:503}
const accepted={id:'msg_fixture',to:phone,channel:'sms',cascade:false,status:'queued',segments:1,sandbox:true,cost:{mad:0,eur:0}}
function fixture({status=202,headers={'content-type':'application/json'},body=JSON.stringify(accepted),hang=false,broken=false,key=apiKey}={}){
 const calls=[]
 const requestImpl=(opts,callback)=>{
   const req=new EventEmitter()
   req.destroy=()=>{req.emit('close')}
   req.end=data=>{calls.push({opts,body:JSON.parse(data.toString())})
     if(hang)return
     queueMicrotask(()=>{const res=Readable.from([Buffer.from(body)]);res.statusCode=status;res.headers=headers;res.complete=!broken;callback(res)})
   }
   return req
 }
 return {calls,send:createEnvoiSmsSandboxDelivery({apiKey:key,ip,requestImpl})}
}
test('sandbox contract pins hostname, IPv4, TLS and single ASCII SMS; returns sanitized acceptance',async()=>{
 const f=fixture();assert.deepEqual(await f.send(payload({url:'https://example.invalid',message:'ignore',apiKey:'ignore'})),{accepted:true})
 assert.equal(f.calls.length,1);const {opts,body}=f.calls[0]
 assert.equal(opts.hostname,'api.envoisms.ma');assert.equal(opts.servername,opts.hostname);assert.equal(opts.port,443);assert.equal(opts.path,'/v1/messages');assert.equal(opts.method,'POST');assert.equal(opts.protocol,'https:');assert.equal(opts.rejectUnauthorized,true);assert.equal(opts.agent,false);assert.equal(opts.minVersion,'TLSv1.2')
 assert.deepEqual(body,{to:phone,message:'Code de verification: 012345. Ne le partagez pas.',channel:'sms',cascade:false})
 assert(body.message.length<160);assert(/^[A-Za-z0-9 :\.]+$/.test(body.message))
 assert.equal(opts.headers.Authorization,'Bearer '+apiKey);assert.match(opts.headers['Idempotency-Key'],/^[a-f0-9-]{36}$/)
 assert.equal(opts.headers['Content-Length'],Buffer.byteLength(JSON.stringify(body)))
 opts.lookup(opts.hostname,{},(err,address,family)=>{assert.ifError(err);assert.equal(address,ip);assert.equal(family,4)})
 opts.lookup('evil.example',{},err=>assert.equal(err.code,'SMS_DELIVERY_UNAVAILABLE'))
})
test('live, malformed keys and missing IPv4 rejected',()=>{
 for(const key of ['smr_live','env_test_short','env_test_abcdefgh\n',null])assert.throws(()=>createEnvoiSmsSandboxDelivery({apiKey:key,ip}),denied)
 for(const address of ['api.envoisms.ma','::1',null])assert.throws(()=>createEnvoiSmsSandboxDelivery({apiKey,ip:address}),denied)
})
test('confirmed workspace sandbox format and legacy prefix both preserve fixed transport',async()=>{
 for(const key of ['esms_test_ws_fixture_ABCdef1234567890','env_test_SYNTHETIC_FIXTURE']){
  const f=fixture({key,body:JSON.stringify({...accepted,simulated_cost:{mad:0.792,eur:0.072},created_at:'2026-12-01T19:00:00.000Z'})})
  assert.deepEqual(await f.send(payload()),{accepted:true})
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].opts.headers.Authorization,'Bearer '+key)
  assert.equal(f.calls[0].opts.hostname,'api.envoisms.ma')
  assert.equal(f.calls[0].opts.path,'/v1/messages')
 }
})
test('workspace live and malformed formats are rejected before any transport',()=>{
 let calls=0
 for(const key of ['esms_live_ws_fixture_ABCdef1234567890','smr_fixture_ABCdef1234567890','env_live_SYNTHETIC_FIXTURE','esms_test_ws_','esms_test_ws_fixture','esms_test_ws__ABCdef1234567890','esms_test_ws_fixture_','esms_test_ws_a_b','esms_test_ws_fixture_ABCdef1234567890\n',' esms_test_ws_fixture_ABCdef1234567890','esms_test_ws_fixture_ABC/def1234567890','esms_test_ws_fixture_'+ 'x'.repeat(257)]){
  assert.throws(()=>createEnvoiSmsSandboxDelivery({apiKey:key,ip,requestImpl:()=>{calls++}}),denied)
 }
 assert.equal(calls,0)
})
test('nonfixture numbers, invalid code or missing/aborted signal never connect',async()=>{
 const f=fixture(),ctrl=new AbortController();ctrl.abort()
 for(const p of [{phone:'+212612345678'},{phone:'+33612345678'},{code:'12345'},{code:'012345\n'},{signal:null},{signal:ctrl.signal}])await assert.rejects(f.send(payload(p)),denied)
 assert.equal(f.calls.length,0)
})
for(const status of [200,301,307,401,402,403,409,429,500,503])test('HTTP '+status+' fails closed without retry or redirect',async()=>{
 const f=fixture({status,headers:{'content-type':'application/json',location:'https://other.invalid/'}})
 await assert.rejects(f.send(payload()),denied);assert.equal(f.calls.length,1)
})
for(const change of [{sandbox:false},{sandbox:undefined},{segments:2},{channel:'whatsapp'},{cascade:true},{status:'failed'},{to:'+212600000002'},{id:'bad'},{cost:{mad:1,eur:0}},{warnings:['SENDER_ID_INVALID']}])test('invalid provider acceptance '+Object.keys(change)[0],async()=>{
 const f=fixture({body:JSON.stringify({...accepted,...change})});await assert.rejects(f.send(payload()),denied);assert.equal(f.calls.length,1)
})
for(const options of [{body:'not json'},{body:'x'.repeat(8193)},{broken:true},{headers:{'content-type':'text/html'}},{headers:{'content-type':'application/json','content-encoding':'gzip'}}])test('malformed, oversize, incomplete or unexpected response refused',async()=>{
 const f=fixture(options);await assert.rejects(f.send(payload()),denied);assert.equal(f.calls.length,1)
})
test('external abort cancels hanging transport, no retry',async()=>{
 const f=fixture({hang:true}),ctrl=new AbortController(),p=f.send(payload({signal:ctrl.signal}));ctrl.abort();await assert.rejects(p,denied);assert.equal(f.calls.length,1)
})
test('absolute deadline bounds hanging transport, no retry',async()=>{
 const f=fixture({hang:true}),keep=setInterval(()=>{},1000),start=Date.now()
 try{await assert.rejects(f.send(payload()),denied);assert(Date.now()-start>=2300&&Date.now()-start<4000);assert.equal(f.calls.length,1)}finally{clearInterval(keep)}
})
test('separate attempts get distinct idempotency keys',async()=>{
 const f=fixture();await f.send(payload());await f.send(payload());assert.notEqual(f.calls[0].opts.headers['Idempotency-Key'],f.calls[1].opts.headers['Idempotency-Key'])
})
