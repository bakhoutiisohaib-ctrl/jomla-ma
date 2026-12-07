// Linux-only persistent pilot guard. Provision explicitly in a trusted,
 // dedicated private directory; never recreate missing state at startup.
const fs=require('node:fs'),path=require('node:path')
const {O_RDONLY,O_WRONLY,O_CREAT,O_EXCL,O_NOFOLLOW,O_NONBLOCK,O_DIRECTORY}=fs.constants
const fail=()=>Object.assign(Error('OIDC_PILOT_STATE_UNAVAILABLE'),{code:'OIDC_PILOT_STATE_UNAVAILABLE'})
const valid=n=>Number.isSafeInteger(n)&&n>=0
function context(dir){
 if(process.platform!=='linux'||typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)!==dir)throw fail()
 const uid=process.getuid()
 const st=fs.lstatSync(dir)
 if(!st.isDirectory()||fs.realpathSync(dir)!==dir||st.uid!==uid||(st.mode&0o777)!==0o700)throw fail()
 const boot=fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()
 if(!/^[a-f0-9-]{36}$/.test(boot))throw fail()
 return {dir,uid,boot,state:path.join(dir,'state.json'),pending:path.join(dir,'pending'),temp:path.join(dir,'next.json')}
}
function syncDir(c){
 const fd=fs.openSync(c.dir,O_RDONLY|O_DIRECTORY|O_NOFOLLOW)
 try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function writeNew(file,contents){
 const fd=fs.openSync(file,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0o600)
 try{fs.writeFileSync(fd,contents);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function read(c){
 const fd=fs.openSync(c.state,O_RDONLY|O_NOFOLLOW|O_NONBLOCK)
 try{
  const st=fs.fstatSync(fd)
  if(!st.isFile()||st.uid!==c.uid||st.nlink!==1||(st.mode&0o777)!==0o600||st.size>512)throw fail()
  const b=Buffer.alloc(513),n=fs.readSync(fd,b,0,b.length,0)
  if(n!==st.size)throw fail()
  const r=JSON.parse(b.subarray(0,n).toString('utf8'))
  if(!r||Object.keys(r).length!==4||r.version!==1||r.boot!==c.boot||!valid(r.last)||(r.until!==null&&(!valid(r.until)||r.until<r.last)))throw fail()
  return r
 }finally{fs.closeSync(fd)}
}
function provisionApplePilotGuard(dir){
 try{
  const c=context(dir)
  if(fs.readdirSync(dir).length!==0)throw fail()
  writeNew(c.state,JSON.stringify({version:1,boot:c.boot,last:0,until:0}))
  syncDir(c)
 }catch{throw fail()}
}
function createApplePilotGuard(dir){
 let c
 try{c=context(dir);read(c)}catch{throw fail()}
 function begin(t){
  try{
   if(!valid(t))throw fail()
   // Exclusive marker is a cross-process gate and a durable unresolved request.
   writeNew(c.pending,'pending\n');syncDir(c)
   const r=read(c)
   if(t<r.last||r.until===null||t<r.until){
    fs.unlinkSync(c.pending);syncDir(c);throw fail()
   }
   let used=false
   return (deadline,completed)=>{
    try{
     if(used||!valid(completed)||completed<t||(deadline!==Infinity&&(!valid(deadline)||deadline<completed)))throw fail()
     used=true
     writeNew(c.temp,JSON.stringify({version:1,boot:c.boot,last:completed,until:deadline===Infinity?null:deadline}))
     fs.renameSync(c.temp,c.state);syncDir(c)
     fs.unlinkSync(c.pending);syncDir(c)
    }catch{throw fail()}
   }
  }catch{throw fail()}
 }
 return Object.freeze({begin})
}
module.exports={provisionApplePilotGuard,createApplePilotGuard}
