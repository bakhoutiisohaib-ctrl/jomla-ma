const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {spawnSync}=require('node:child_process'),{generateKeyPairSync}=require('node:crypto')
const {provisionApplePilotGuard,createApplePilotGuard}=require('../services/oidcPilotGuard')
const {createOidcBrokerTransport}=require('../services/oidcBrokerTransport')
const jwk={...generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256',use:'sig'}
function fixture(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oidc-guard-'))
 try{return fn(dir)}catch(e){fs.rmSync(dir,{recursive:true});throw e}
}
function child(dir,code){
 const r=spawnSync(process.execPath,['-e','const {createApplePilotGuard}=require('+JSON.stringify(require.resolve('../services/oidcPilotGuard'))+');const g=createApplePilotGuard(process.argv[1]);'+code,dir],{encoding:'utf8'})
 assert.equal(r.status,0,r.stderr);return r.stdout.trim()
}
test('saved provider deadline survives separate processes',()=>{
 const dir=fixture(d=>{provisionApplePilotGuard(d);return d})
 try{
  child(dir,'g.begin(60000)(180000,60000)')
  assert.equal(child(dir,'try{g.begin(179999);console.log("BAD")}catch{console.log("DENIED")}'),'DENIED')
  assert.equal(child(dir,'g.begin(180000)(190000,180000);console.log("PASS")'),'PASS')
 }finally{fs.rmSync(dir,{recursive:true})}
})
test('unresolved request marker blocks a new process, including after normal exit',()=>{
 const dir=fixture(d=>{provisionApplePilotGuard(d);return d})
 try{
  child(dir,'g.begin(60000)')
  assert.equal(child(dir,'try{g.begin(99999999);console.log("BAD")}catch{console.log("DENIED")}'),'DENIED')
 }finally{fs.rmSync(dir,{recursive:true})}
})
test('exclusive gate and indefinite backoff persist',()=>{
 const dir=fixture(d=>{provisionApplePilotGuard(d);return d})
 try{
  const g=createApplePilotGuard(dir),finish=g.begin(60000)
  assert.throws(()=>createApplePilotGuard(dir).begin(60000))
  finish(Infinity,60000)
  assert.throws(()=>createApplePilotGuard(dir).begin(99999999))
 }finally{fs.rmSync(dir,{recursive:true})}
})
test('missing, corrupt, foreign-boot and unsafe state refused',()=>{
 const dir=fixture(d=>d)
 try{
  assert.throws(()=>createApplePilotGuard(dir));provisionApplePilotGuard(dir)
  assert.throws(()=>provisionApplePilotGuard(dir))
  const p=path.join(dir,'state.json'),r=JSON.parse(fs.readFileSync(p))
  fs.writeFileSync(p,JSON.stringify({...r,boot:'other'}));assert.throws(()=>createApplePilotGuard(dir))
  fs.writeFileSync(p,'broken');assert.throws(()=>createApplePilotGuard(dir))
  fs.writeFileSync(p,JSON.stringify(r));fs.chmodSync(p,0o644);assert.throws(()=>createApplePilotGuard(dir))
 }finally{fs.rmSync(dir,{recursive:true})}
})
test('actual broker transport retains long provider backoff across new instance',async()=>{
 const dir=fixture(d=>{provisionApplePilotGuard(d);return d})
 try{
  let t=0,calls=0,overload=true
  const build=()=>createOidcBrokerTransport({provider:'apple',clientId:'lab.invalid',redirectUri:'https://example.test/callback',appleCapacityPilot:true,pilotGuard:createApplePilotGuard(dir),clock:()=>t,fetchImpl:async url=>{
   calls++
   const r=new Response(JSON.stringify(overload?{}:{keys:[jwk]}),{status:overload?429:200,headers:{'content-type':'application/json','cache-control':'no-store',...(overload?{'retry-after':'120'}:{})}})
   Object.defineProperty(r,'url',{value:url});return r
  }})
  const first=build();t=60000;await assert.rejects(first.resolveKey('fixture'));assert.equal(calls,1)
  const restarted=build();overload=false;t=179999;await assert.rejects(restarted.resolveKey('fixture'));assert.equal(calls,1)
  // Guard denial consumes the local conservative cooldown; a later request succeeds.
  t=210000;assert.equal((await restarted.resolveKey('fixture')).n,jwk.n);assert.equal(calls,2)
 }finally{fs.rmSync(dir,{recursive:true})}
})
