const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {workerStatus,workerSample,cpuDelta,cpuSample,backupSample,certificateSample}=require('../../ops/pilot/monitor-host.cjs')
const now=new Date('2026-11-29T10:00:00Z')
let dir
beforeEach(async()=>{dir=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'monitor-c-'))})
afterEach(async()=>{await fs.rm(dir,{recursive:true,force:true})})
const props=(load='loaded',active='active',sub='running',pid='42')=>'LoadState='+load+'\nActiveState='+active+'\nSubState='+sub+'\nMainPID='+pid+'\n'
test.each([['loaded','active','running','42','ok'],['loaded','failed','failed','0','critical'],['loaded','inactive','dead','0','critical'],['not-found','inactive','dead','0','critical'],['loaded','active','exited','0','critical']])('service state %s %s %s %s', (l,a,s,p,expected)=>expect(workerStatus(props(l,a,s,p)).state).toBe(expected))
test('worker query fixed executable and read-only show, no arbitrary commands',async()=>{
  const execute=jest.fn(async()=>({stdout:props()}))
  expect((await workerSample({platform:'linux',execute})).state).toBe('ok')
  expect(execute.mock.calls[0][0]).toBe('/usr/bin/systemctl')
  expect(execute.mock.calls[0][1]).toEqual(['show','jomla-pilot-worker.service','--no-pager','--property=LoadState,ActiveState,SubState,MainPID'])
})
test('unsupported platform, command error and malformed response unknown',async()=>{
  const execute=jest.fn(async()=>{throw Error('SECRET')})
  expect((await workerSample({platform:'win32',execute})).state).toBe('unknown');expect(execute).not.toHaveBeenCalled()
  const result=await workerSample({platform:'linux',execute});expect(result.state).toBe('unknown');expect(JSON.stringify(result)).not.toContain('SECRET')
  expect((await workerSample({platform:'linux',execute:async()=>({stdout:'garbage'})})).state).toBe('unknown')
})
const cpu=(user,idle)=>[{times:{user,idle,nice:0,sys:0,irq:0}}]
test.each([[79,21,'ok'],[80,20,'warning'],[100,0,'warning']])('CPU threshold %s', (u,i,state)=>expect(cpuDelta(cpu(0,0),cpu(u,i)).state).toBe(state))
test('invalid CPU delta is unknown',async()=>{
  expect((await cpuSample({cpus:()=>cpu(0,0),wait:async()=>{}})).state).toBe('unknown')
})
async function archive(age,status='complete',db='pilot',included=true){
 const end=new Date(now-age*3600000).toISOString(),start=new Date(Date.parse(end)-1000).toISOString()
 const manifest={format:'jomla-logical-bson-v1',status:'complete',startedAt:start,completedAt:end,sourceDatabase:db,collections:[],media:{included,files:[]}}
 const data=JSON.stringify(manifest)
 await fs.writeFile(path.join(dir,'manifest.json'),data)
 await fs.writeFile(path.join(dir,'manifest.sha256'),crypto.createHash('sha256').update(data).digest('hex'))
 await fs.writeFile(path.join(dir,'outcome.json'),JSON.stringify({operation:'backup',status,startedAt:start,completedAt:end,sourceDatabase:db,collections:0,mediaFiles:0}))
}
test.each([[23,'ok'],[24,'warning'],[26,'critical'],[-1,'unknown']])('backup metadata age %s hours',async(age,state)=>{await archive(age);expect((await backupSample(dir,'pilot',now)).state).toBe(state)})
test('failed backup, wrong database, missing media, checksum damage fail visibly',async()=>{
 await archive(1,'failed');expect((await backupSample(dir,'pilot',now)).state).toBe('critical')
 await archive(1,'complete','other');expect((await backupSample(dir,'pilot',now)).state).toBe('unknown')
 await archive(1,'complete','pilot',false);expect((await backupSample(dir,'pilot',now)).state).toBe('unknown')
 await archive(1);await fs.appendFile(path.join(dir,'manifest.json'),'x');expect((await backupSample(dir,'pilot',now)).state).toBe('unknown')
})
test('missing certificate and private garbage redacted',async()=>{
 const f=path.join(dir,'cert.pem')
 expect((await certificateSample(f,now)).state).toBe('unknown')
 await fs.writeFile(f,'SECRET');const r=await certificateSample(f,now);expect(r.state).toBe('unknown');expect(JSON.stringify(r)).not.toContain('SECRET')
})


test('inactive native scheduling templates are least privilege and explicitly pinned',()=>{
 const root=path.resolve(__dirname,'../../ops/pilot'),f=require('node:fs')
 const service=f.readFileSync(path.join(root,'jomla-pilot-monitor-host.service.example'),'utf8')
 const timer=f.readFileSync(path.join(root,'jomla-pilot-monitor-host.timer.example'),'utf8')
 expect(service).toContain('REPLACE_WITH_REVIEWED_RELEASE_ID/ops/pilot/monitor-host.cjs')
 expect(service).toContain('User=jomla-monitor')
 expect(service).toContain('PrivateNetwork=yes')
 expect(service).toContain('CapabilityBoundingSet=\n')
 expect(service).toContain('ProtectSystem=strict')
 expect(service).toContain('InaccessiblePaths=-/etc/jomla-pilot-tls/privkey.pem -/etc/jomla-pilot/runtime.env')
 expect(service).not.toMatch(/ExecStart.*(?:sudo|sh -c|systemctl)/)
 expect(timer).toContain('OnUnitInactiveSec=5min')
 expect(timer).toContain('Unit=jomla-pilot-monitor-host.service')
})
