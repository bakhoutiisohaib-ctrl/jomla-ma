"""Disposable startup receipt probe; no production, no forced process kill."""
import os, sys, pathlib, subprocess, tempfile, uuid, time, json
if sys.platform != 'linux' or os.getuid() == 0 or len(sys.argv) != 2:
    raise SystemExit('LAB_ARGS_INVALID')
node = pathlib.Path(sys.argv[1]).resolve(strict=True)
services = pathlib.Path(__file__).resolve().parent.parent / 'services'
def sudo(*args):
    return subprocess.check_output(['sudo','-n',*map(str,args)],text=True).strip()
root = pathlib.Path(sudo('mktemp','-d','/opt/jomla-oidc-permit-lab-XXXXXXXX'))
assert root.parent == pathlib.Path('/opt') and root.name.startswith('jomla-oidc-permit-lab-')
probe = r"""
const fs=require('node:fs')
const {consumeOidcStartupPermitReceipt,consumePhoneStartupPermitReceipt}=require('./phoneStartupPermit')
;(async()=>{
 const status=fs.readFileSync('/proc/self/status','utf8')
 for(const [name,value] of [['CapEff','0000000000000000'],['CapBnd','0000000000000000'],['NoNewPrivs','1'],['Seccomp','2']]){
   if(!new RegExp('^'+name+':\\s+'+value+'$','m').test(status))throw Error('SANDBOX_MISMATCH')
 }
 console.log('SANDBOX_OK')
 const consume=process.argv[3]==='phone'?consumePhoneStartupPermitReceipt:consumeOidcStartupPermitReceipt
 try{const r=await consume({directory:process.argv[2]});r.clock();console.log('PERMIT_ACCEPTED')}
 catch{console.log('PERMIT_REFUSED');process.exitCode=1}
})().catch(()=>{console.log('PROBE_FAILED');process.exitCode=2})
"""
results=[]
def record(name,ok):
    assert ok,name
    results.append(name)
    print('PASS '+name,flush=True)
def provision(domain='oidc-startup-v1'):
    ident=uuid.uuid4().hex
    boot=pathlib.Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    wall=time.time_ns()//1000000
    uptime=round(float(pathlib.Path('/proc/uptime').read_text().split()[0])*1000)
    data=('\n'.join([domain,ident,boot,str(wall),str(uptime),''])).encode()
    with tempfile.NamedTemporaryFile() as f:
        f.write(data);f.flush()
        sudo('install','-o','root','-g','root','-m','444',f.name,root/'startup'/'permit')
    return ident
def run(domain='oidc'):
    args=['sudo','-n','systemd-run','--quiet','--wait','--pipe','--collect',
          '-p',f'User={os.getuid()}','-p',f'Group={os.getgid()}',
          '-p','NoNewPrivileges=yes','-p','CapabilityBoundingSet=',
          '-p','ProtectSystem=strict','-p','ProtectHome=read-only',
          '-p','PrivateTmp=yes','-p','PrivateDevices=yes',
          '-p','ProtectKernelTunables=yes','-p','ProtectControlGroups=yes',
          '-p','RestrictSUIDSGID=yes','-p','RestrictAddressFamilies=AF_UNIX',
          '-p','IPAddressDeny=any','-p','SystemCallFilter=@system-service',
          '-p',f'ReadWritePaths={root}/startup/used',
          str(node),str(root/'probe.cjs'),str(root/'startup'),domain]
    p=subprocess.run(args,capture_output=True,text=True,timeout=20)
    out=p.stdout.splitlines()
    if 'SANDBOX_OK' not in out: raise RuntimeError('SYSTEMD_SANDBOX_PROBE_FAILED: '+p.stderr[:400])
    return p.returncode, out
def accepted(result):return result[0]==0 and 'PERMIT_ACCEPTED' in result[1]
def refused(result):return result[0]!=0 and 'PERMIT_REFUSED' in result[1]
try:
    sudo('chmod','755',root)
    sudo('install','-d','-o','root','-g','root','-m','755',root/'startup')
    sudo('install','-d','-o',os.getuid(),'-g',os.getgid(),'-m','700',root/'startup'/'used')
    for name in ['phoneStartupPermit.js','phoneClockFence.js']:
        sudo('install','-o','root','-g','root','-m','444',services/name,root/name)
    with tempfile.NamedTemporaryFile(mode='w') as f:
        f.write(probe);f.flush()
        sudo('install','-o','root','-g','root','-m','444',f.name,root/'probe.cjs')
    record('missing permit denied by systemd service',refused(run()))
    first=provision()
    record('fresh OIDC permit accepted',accepted(run()) and (root/'startup'/'used'/('permit-'+first)).is_file())
    record('replacement service cannot reuse consumed permit',refused(run()))
    second=provision()
    record('new authorized OIDC startup accepted',accepted(run()) and (root/'startup'/'used'/('permit-'+second)).is_file())
    phone=provision('phone-startup-v1')
    record('phone permit refused by OIDC service',refused(run()) and not (root/'startup'/'used'/('permit-'+phone)).exists())
    record('legacy phone consumer still accepts correct permit',accepted(run('phone')))
    record('legacy phone replay refused',refused(run('phone')))
    print(json.dumps({'passed':len(results),'failed':0}),flush=True)
finally:
    sudo('rm','-r','--',root)
    assert not root.exists()
    print('OWNED_LAB_CLEANUP_OK',flush=True)
