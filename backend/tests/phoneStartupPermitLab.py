"""Disposable native Linux test. Never run against production or existing state."""
import os, pathlib, subprocess, tempfile, time, uuid, sys, json, select, signal
if len(sys.argv)!=2 or os.getuid()==0 or sys.platform!='linux':
    raise SystemExit('LAB_ARGS_INVALID')
node=pathlib.Path(sys.argv[1]).resolve(strict=True)
driver=pathlib.Path(__file__).with_name('phoneStartupPermitProbe.cjs').resolve(strict=True)
assert node.is_file() and os.access(node,os.X_OK)
assert driver.is_file()
def sudo(*args):
    return subprocess.check_output(['sudo','-n',*map(str,args)],text=True).strip()
root=pathlib.Path(sudo('mktemp','-d','/opt/jomla-startup-lab-XXXXXXXX'))
assert root.parent==pathlib.Path('/opt') and root.name.startswith('jomla-startup-lab-')
results=[]
def record(name, condition):
    assert condition,name
    results.append(name)
    print('PASS '+name,flush=True)
def permit_bytes(**changes):
    values={'id':uuid.uuid4().hex,'boot':pathlib.Path('/proc/sys/kernel/random/boot_id').read_text().strip(),'wall':time.time_ns()//1000000,'uptime':round(float(pathlib.Path('/proc/uptime').read_text().split()[0])*1000)}
    values.update(changes)
    return ('phone-startup-v1\n'+values['id']+'\n'+values['boot']+'\n'+str(values['wall'])+'\n'+str(values['uptime'])+'\n').encode()
def write_permit(directory,data,mode='444'):
    with tempfile.NamedTemporaryFile() as f:
        f.write(data);f.flush()
        sudo('install','-o','root','-g','root','-m',mode,f.name,directory/'permit')
def provision(name,data=None,mode='444'):
    p=root/name
    sudo('install','-d','-o','root','-g','root','-m','755',p)
    sudo('install','-d','-o',os.getuid(),'-g',os.getgid(),'-m','700',p/'used')
    if data is not None: write_permit(p,data,mode)
    return p
def launch(p,hold=False):
    return subprocess.Popen([str(node),str(driver),str(p)]+(['--hold'] if hold else []),stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
def finish(proc):
    out,err=proc.communicate(timeout=15)
    assert not err
    assert (proc.returncode,out.strip()) in ((0,'STARTUP_PERMIT_ACCEPTED'),(1,'STARTUP_PERMIT_REFUSED'))
    return proc.returncode
def count(p):return len(list((p/'used').iterdir()))
try:
    sudo('chmod','755',root)
    p=provision('fresh',permit_bytes())
    record('fresh root-authorized startup',finish(launch(p))==0 and count(p)==1)
    record('separate process restart denied',finish(launch(p))==1 and count(p)==1)
    record('new explicit permit allows new startup', (write_permit(p,permit_bytes()) is None) and finish(launch(p))==0 and count(p)==2)
    p=provision('hard-kill',permit_bytes())
    proc=launch(p,hold=True)
    try:
        assert select.select([proc.stdout],[],[],10)[0]
        assert proc.stdout.readline().strip()=='STARTUP_PERMIT_ACCEPTED'
        assert proc.poll() is None and count(p)==1
        proc.kill()
        _,err=proc.communicate(timeout=10)
        record('SIGKILL after permit consumption',proc.returncode==-signal.SIGKILL and not err)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.communicate(timeout=10)
    record('hard-kill restart denied',finish(launch(p))==1 and count(p)==1)
    p=provision('race',permit_bytes())
    procs=[launch(p) for _ in range(8)]
    record('eight simultaneous processes one winner',sorted(finish(x) for x in procs)==[0]+[1]*7 and count(p)==1)
    p=provision('missing')
    record('missing permit denied',finish(launch(p))==1 and count(p)==0)
    p=provision('wrongboot',permit_bytes(boot=str(uuid.uuid4())))
    record('wrong boot denied',finish(launch(p))==1 and count(p)==0)
    now=time.time_ns()//1000000
    p=provision('wrongwall',permit_bytes(wall=now-86400000))
    record('untrusted wall anchor denied',finish(launch(p))==1 and count(p)==0)
    up=round(float(pathlib.Path('/proc/uptime').read_text().split()[0])*1000)
    p=provision('future',permit_bytes(uptime=up+120000))
    record('future permit denied',finish(launch(p))==1 and count(p)==0)
    p=provision('expired',permit_bytes(uptime=up-120000,wall=now-120000))
    record('expired permit denied',finish(launch(p))==1 and count(p)==0)
    p=provision('writable',permit_bytes(),'644')
    record('writable manifest denied',finish(launch(p))==1 and count(p)==0)
    p=provision('malformed',b'phone-startup-v1\n')
    record('malformed manifest denied',finish(launch(p))==1 and count(p)==0)
    p=provision('symlink')
    sudo('ln','-s',str(root/'fresh'/'permit'),str(p/'permit'))
    record('symlink manifest denied',finish(launch(p))==1 and count(p)==0)
    p=provision('ledger-mode',permit_bytes())
    os.chmod(p/'used',0o755)
    record('unsafe ledger permissions denied',finish(launch(p))==1 and count(p)==0)
    p=provision('unsafe-parent',permit_bytes())
    sudo('chmod','777',p)
    record('writable parent denied',finish(launch(p))==1 and count(p)==0)
    sudo('chmod','755',p)
    print(json.dumps({'passed':len(results),'failed':0,'checks':results}),flush=True)
finally:
    # Only the exact freshly allocated disposable directory; never a restore path.
    sudo('rm','-r','--',root)
    assert not root.exists()
    print('OWNED_LAB_CLEANUP_OK',flush=True)
