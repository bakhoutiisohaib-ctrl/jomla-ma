const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process')
const m=require('../../ops/pilot/monitor-outbox.cjs')
const scope='a'.repeat(64),other='b'.repeat(64),at=i=>new Date(1760000000000+i*1000).toISOString()
const healthy=()=>m.indicators.map(name=>({name,state:'ok',code:({live:'HEALTH_OK',ready:'HEALTH_OK',disk:'DISK_OK',memory:'MEMORY_SAMPLE_OK',worker:'WORKER_SERVICE_RUNNING',cpu:'CPU_SAMPLE_OK',certificate:'CERT_DATE_OK',backup:'BACKUP_METADATA_CURRENT'})[name]||'QUEUE_OK'}))
const down=()=>healthy().map(r=>r.name==='ready'?{name:'ready',state:'critical',code:'HTTP_NOT_READY'}:r)
let root,file
beforeEach(async()=>{root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'monitor-d-'));file=path.join(root,'outbox.json')})
afterEach(async()=>{await fs.rm(root,{recursive:true,force:true})})
test('18 indicators, pending events persist across samples including recovery',async()=>{
 await m.init(file,scope);await m.append(file,scope,healthy(),at(1))
 const a=await m.append(file,scope,down(),at(2));expect(a.pending).toHaveLength(1)
 expect((await m.append(file,scope,down(),at(3))).pending).toEqual(a.pending)
 const b=await m.append(file,scope,healthy(),at(4));expect(b.pending.map(e=>e.event)).toEqual(['opened','recovered'])
 expect((await m.list(file,scope)).pending).toEqual(b.pending)
})
test('ordered explicit acknowledgement and repeated receipt idempotent',async()=>{
 await m.init(file,scope);await m.append(file,scope,down(),at(1));const a=await m.append(file,scope,healthy(),at(2))
 await expect(m.ack(file,scope,a.pending[1].id)).rejects.toThrow('OUTBOX_ACK_ORDER')
 const b=await m.ack(file,scope,a.pending[0].id);expect(b.pending).toEqual([a.pending[1]])
 expect(await m.ack(file,scope,a.pending[0].id)).toEqual(b)
 expect((await m.ack(file,scope,a.pending[1].id)).pending).toEqual([])
 expect((await m.append(file,scope,healthy(),at(3))).pending).toEqual([])
})
test('full outbox refuses new transitions without dropping pending state',()=>{
 let s=m.initial(scope);for(let i=1;i<=m.LIMIT;i++)s=m.record(s,i%2?down():healthy(),at(i))
 expect(s.pending).toHaveLength(m.LIMIT)
 expect(()=>m.record(s,down(),at(m.LIMIT+1))).toThrow('OUTBOX_FULL')
 expect(s.pending[0].seq).toBe(1);expect(s.pending.at(-1).seq).toBe(m.LIMIT)
})
test('missing, reinit, stale, wrong scope and locked state fail closed',async()=>{
 await expect(m.list(file,scope)).rejects.toThrow('OUTBOX_MISSING')
 await m.init(file,scope);await m.append(file,scope,down(),at(1))
 const bytes=await fs.readFile(file,'utf8')
 await expect(m.init(file,scope)).rejects.toThrow('OUTBOX_ALREADY_EXISTS')
 await expect(m.append(file,scope,healthy(),at(1))).rejects.toThrow('OUTBOX_STALE_SAMPLE')
 await expect(m.list(file,other)).rejects.toThrow('OUTBOX_INVALID')
 await fs.writeFile(file+'.lock','owned');await expect(m.list(file,scope)).rejects.toThrow()
 expect(await fs.readFile(file+'.lock','utf8')).toBe('owned');expect(await fs.readFile(file,'utf8')).toBe(bytes)
})
test('corrupt pending sequence cannot be silently reset',async()=>{
 await m.init(file,scope);const s=await m.append(file,scope,down(),at(1));s.pending[0].seq=99
 await fs.writeFile(file,JSON.stringify(s));await expect(m.list(file,scope)).rejects.toThrow('OUTBOX_INVALID')
})
test('reject inconsistent name/state/code and strip metrics and private fields',async()=>{
 await m.init(file,scope);const bad=healthy();bad[0].code='QUEUE_OK';await expect(m.append(file,scope,bad,at(1))).rejects.toThrow('OUTBOX_INVALID')
 const a=down();a[1].secret='PRIVATE';a[1].metrics={payload:'SECRET'}
 await m.append(file,scope,a,at(2));expect(await fs.readFile(file,'utf8')).not.toMatch(/PRIVATE|SECRET/)
})
test('new process records event and exits without stdout; fresh process lists and acks',async()=>{
 const modulePath=path.resolve(__dirname,'../../ops/pilot/monitor-outbox.cjs')
 await m.init(file,scope)
 execFileSync(process.execPath,['-e','require(process.argv[1]).append(process.argv[2],process.argv[3],JSON.parse(process.argv[4]),process.argv[5]).then(()=>process.exit(0),()=>process.exit(1))',modulePath,file,scope,JSON.stringify(down()),at(1)])
 const s=await m.list(file,scope);expect(s.pending[0].event).toBe('opened')
 expect((await m.append(file,scope,healthy(),at(2))).pending).toHaveLength(2)
})
test('scope stable on archive rotation, rejects wrong URI',()=>{
 const env={MONITOR_MONGODB_URI:'mongodb://monitor:fake@127.0.0.1:27017/pilot?authSource=pilot'}
 const args=['5000',root,'pilot',path.join(root,'cert'),path.join(root,'archive1'),file]
 const a=m.config(args,env);args[4]=path.join(root,'archive2');expect(m.config(args,env).scope).toBe(a.scope)
 expect(()=>m.config(args,{MONITOR_MONGODB_URI:'mongodb://remote.test/pilot'})).toThrow()
})
