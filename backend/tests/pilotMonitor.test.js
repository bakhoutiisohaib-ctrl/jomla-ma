const http = require('node:http')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { sample, resources } = require('../../ops/pilot/monitor.cjs')
const diskPath = os.tmpdir()
const readers = (available = 50, free = 40) => ({
  statfs: async () => ({ blocks: 100, bavail: available }),
  totalmem: () => 100, freemem: () => free
})
let server, port
async function listen(handler) {
  server = http.createServer(handler)
  await new Promise((r,j) => { server.once('error',j); server.listen(0,'127.0.0.1',r) })
  port = server.address().port
}
afterEach(async () => {
  if (server) { server.closeAllConnections(); await new Promise(r => server.close(r)); server = null }
})
const json = (res, status, body) => { res.writeHead(status, {'Content-Type':'application/json'}); res.end(JSON.stringify(body)) }
const run = opts => sample({ port, diskPath, timeoutMs: 250, resourceReaders: readers(), ...opts })
test('actual HTTP healthy endpoints and normal resource sample', async () => {
  await listen((q,r) => json(r,200,{status:q.url.endsWith('live')?'ok':'ready'}))
  const result = await run()
  expect(result.status).toBe('ok')
  expect(result.alerts).toEqual([])
  expect(result.deliveryConfigured).toBe(false)
})
test('liveness stays healthy while database readiness fails and recovers', async () => {
  let ready = false
  await listen((q,r) => q.url.endsWith('live') ? json(r,200,{status:'ok'}) : json(r,ready?200:503,{status:ready?'ready':'unavailable'}))
  expect((await run()).alerts).toEqual([{name:'ready',state:'critical',code:'HTTP_NOT_READY'}])
  ready = true
  expect((await run()).status).toBe('ok')
})
test.each([['redirect',302,''],['html',200,'<html>secret</html>'],['wrong',200,'{"status":"wrong","secret":"hidden"}'],['large',200,'x'.repeat(1025)]])('invalid %s HTTP response is never accepted or echoed', async (_name,status,body) => {
  await listen((_q,r) => {r.writeHead(status,{'Content-Type':'application/json',Location:'http://127.0.0.1:1/secret'});r.end(body)})
  const result = await run()
  expect(result.status).toBe('critical')
  expect(result.alerts).toHaveLength(2)
  expect(JSON.stringify(result)).not.toMatch(/secret|hidden|<html>/)
})
test('hung response bounded by deadline', async () => {
  await listen((_q,_r) => {})
  const result = await run()
  expect(result.alerts.map(x=>x.code)).toEqual(['HTTP_TIMEOUT','HTTP_TIMEOUT'])
})
test('closed listener is reported unavailable', async () => {
  await listen((_q,r)=>r.end())
  await new Promise(r=>server.close(r));server=null
  expect((await run()).alerts.map(x=>x.code)).toEqual(['HTTP_UNAVAILABLE','HTTP_UNAVAILABLE'])
})
test.each([[31,'ok'],[30,'warning'],[16,'warning'],[15,'critical'],[0,'critical']])('disk available %s percent',async (free,state)=>{
  expect((await resources(diskPath,readers(free)))[0].state).toBe(state)
})
test('single high memory sample is warning, not sustained utilization claim', async () => {
  expect((await resources(diskPath,readers(50,20)))[1].state).toBe('warning')
})
test('invalid or inaccessible samples fail closed without paths or errors', async () => {
  const rows=await resources(diskPath,{statfs:async()=>{throw Error('PRIVATE_PATH')},totalmem:()=>0,freemem:()=>1})
  expect(rows.map(x=>x.state)).toEqual(['unknown','unknown'])
  expect(JSON.stringify(rows)).not.toContain('PRIVATE_PATH')
})
test.each([{port:0},{port:65536},{port:'5000'},{diskPath:'relative'},{timeoutMs:0}])('invalid arguments refuse before probing',async opts=>{
  await expect(run({port:5000,...opts})).rejects.toThrow('MONITOR_CONFIG_INVALID')
})
test('CLI invalid configuration has exit 2 and no raw input in output',()=>{
  const r=spawnSync(process.execPath,[path.resolve(__dirname,'../../ops/pilot/monitor.cjs'),'SECRET','bad'],{encoding:'utf8'})
  expect(r.status).toBe(2);expect(JSON.parse(r.stdout).code).toBe('MONITOR_CONFIG_OR_SAMPLE_FAILED')
  expect(r.stdout).not.toContain('SECRET')
})
