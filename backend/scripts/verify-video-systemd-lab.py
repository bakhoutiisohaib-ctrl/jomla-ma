#!/usr/bin/env python3
"""Disposable Ubuntu/systemd/cgroup-v2 acceptance for the synthetic video worker only."""
import json, os, re, shutil, subprocess, sys, time
from pathlib import Path
from video_runtime_manifest import record_lab

REPO = Path(__file__).resolve().parents[2]
ROOT = Path('/opt/jomla-video-lab')
UNIT = Path('/run/systemd/system/jomla-video-lab.service')
DROP = Path('/run/systemd/system/jomla-video-lab.service.d/90-resource-probes.conf')
RUNTIME = Path('/run/jomla-video-lab')
NAME = 'jomla-video-lab.service'
UID = 61002
GID = 61002
NATIVE_UID = 61001
CGROUP = Path('/sys/fs/cgroup/system.slice/jomla-video-lab.service')

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def run(args, timeout=20, expected=0, **kwargs):
    p = subprocess.run(args, text=True, capture_output=True, timeout=timeout, **kwargs)
    if expected is not None:
        require(p.returncode == expected, 'command failed: '+repr(args)+'\n'+p.stdout+'\n'+p.stderr)
    return p

def systemctl(*args, expected=0):
    return run(['systemctl', *args], expected=expected).stdout.strip()

def active_state():
    return systemctl('show', '--property=ActiveState', '--value', NAME)

def wait_stopped(timeout=25):
    end = time.monotonic()+timeout
    while time.monotonic()<end:
        if active_state() in ('inactive','failed'):
            return
        time.sleep(.1)
    raise RuntimeError('systemd unit did not stop before deadline')

def cgroup_values():
    return {name:(CGROUP/name).read_text().strip() for name in
            ('memory.high','memory.max','memory.swap.max','memory.oom.group','pids.max','cpu.max')}

def cgroup_mount_writable():
    flags=os.statvfs('/sys/fs/cgroup').f_flag
    readonly=getattr(os,'ST_RDONLY',1)
    return not bool(flags & readonly) and os.access('/sys/fs/cgroup',os.W_OK)

def copy_binary_and_libraries(jail, name):
    source = shutil.which(name)
    require(source is not None, 'missing host binary '+name)
    dest = jail/'bin'/name
    shutil.copyfile(source, dest)
    dest.chmod(0o755)
    output = run(['ldd', str(source)], expected=0).stdout
    libs=set()
    for line in output.splitlines():
        require('not found' not in line, 'unresolved dependency: '+line)
        match = re.search(r'(?:=>\s+)?(/\S+)\s+\(', line)
        if match:
            libs.add(match.group(1))
    for lib in libs:
        target = jail/lib.lstrip('/')
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(lib, target)
        target.chmod(0o755)

def lab_uid_in_use():
    for status in Path('/proc').glob('[0-9]*/status'):
        try:
            line=next(x for x in status.read_text().splitlines() if x.startswith('Uid:'))
            if any(uid in line.split()[1:] for uid in ('61001','61002')): return True
        except (FileNotFoundError,ProcessLookupError,StopIteration): pass
    return False

def require_unused_unit():
    # A definition elsewhere in the systemd load path must not be shadowed.
    response=run(['systemctl','show','--all','--property=LoadState','--property=FragmentPath','--property=ActiveState',NAME],expected=None)
    lines=response.stdout.splitlines()
    require(response.returncode in (0,1) and len(lines)==3 and set(lines)=={'LoadState=not-found','FragmentPath=','ActiveState=inactive'},
            'refusing to shadow an existing or unconfirmed systemd unit')


def stage():
    require(not any(os.path.lexists(p) for p in (ROOT,UNIT,DROP.parent,RUNTIME)),
            'refusing to overwrite existing lab paths')
    require(sys.platform=='linux' and os.geteuid()==0, 'run as root on a disposable Linux VM')
    require(Path('/proc/1/comm').read_text().strip()=='systemd',
            'PID 1 is not systemd')
    require(Path('/sys/fs/cgroup/cgroup.controllers').is_file(),
            'cgroup v2 is not mounted')
    controllers=Path('/sys/fs/cgroup/cgroup.controllers').read_text().split()
    require(all(x in controllers for x in ('memory','cpu','pids')),
            'required cgroup controllers unavailable')
    require(cgroup_mount_writable(), 'host cgroup v2 hierarchy is read-only or not writable')
    import pwd, grp
    for lookup, identity in ((pwd.getpwuid, UID), (pwd.getpwuid, NATIVE_UID), (grp.getgrgid, GID), (grp.getgrgid, NATIVE_UID)):
        try: lookup(identity)
        except KeyError: pass
        else: raise RuntimeError('dedicated lab UID/GID already assigned')
    require(not lab_uid_in_use(), 'dedicated lab UID already has a process')
    require_unused_unit()
    ROOT.mkdir(mode=0o755)
    try:
        (ROOT/'scripts').mkdir()
        (ROOT/'services').mkdir()
        jail=ROOT/'jail'
        (jail/'bin').mkdir(parents=True)
        for name in ('ffmpeg','ffprobe'):
            copy_binary_and_libraries(jail,name)
        scripts=REPO/'backend/scripts'
        for name in ('video-broker-lab.py','video-isolation-lab.py','video-cgroup-preflight.py',
                     'systemd-resource-probe.py','video_runtime_manifest.py'):
            shutil.copyfile(scripts/name,ROOT/'scripts'/name)
        for name in ('video-broker-client-lab.cjs','verify-video-broker.cjs'):
            shutil.copyfile(scripts/name,ROOT/name)
        for name in ('videoWorkerLab.js','videoContainer.js'):
            shutil.copyfile(REPO/'backend/services'/name,ROOT/'services'/name)
        record_lab(jail, ROOT/'runtime-manifest.json')
        shutil.copyfile(scripts/'jomla-video-lab.service',UNIT)
        os.chown(ROOT,0,0);os.chmod(ROOT,0o755)
        systemctl('daemon-reload')
        return jail
    except Exception:
        if UNIT.exists():
            UNIT.unlink()
            systemctl('daemon-reload')
        if ROOT.exists(): shutil.rmtree(ROOT)
        raise

def make_fixture(path, fmt, duration=2):
    codec='libx264' if fmt=='mp4' else 'libvpx-vp9'
    args=['ffmpeg','-hide_banner','-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=12',
          '-t',str(duration),'-an','-c:v',codec,'-threads','1']
    if fmt=='mp4':
        args += ['-movflags','+frag_keyframe+empty_moov+default_base_moof']
    args += ['-f',fmt,str(path)]
    run(args,timeout=90)

def wait_socket():
    end=time.monotonic()+8
    path=RUNTIME/'worker.sock'
    while time.monotonic()<end:
        if path.exists() and path.stat().st_mode & 0o777 == 0o660:
            return path
        if active_state() in ('failed','inactive'):
            raise RuntimeError('video service exited before creating socket: '+systemctl('status',NAME,'--no-pager',expected=None))
        time.sleep(.05)
    raise RuntimeError('worker socket did not appear')

def run_client(sock, file, mime, mode='ok'):
    p=subprocess.run(['node',str(ROOT/'verify-video-broker.cjs'),str(sock),str(file),mime,mode],
                     user=UID,group=GID,extra_groups=[],text=True,capture_output=True,timeout=45)
    require(p.returncode==0,'non-root worker client failed: '+p.stdout+' '+p.stderr)
    return json.loads(p.stdout)

def wait_no_native(timeout=5):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        found=[]
        for status in Path('/proc').glob('[0-9]*/status'):
            try:
                lines=status.read_text().splitlines()
                uids=next(x for x in lines if x.startswith('Uid:')).split()[1:]
                if str(NATIVE_UID) in uids:
                    found.append(status.parent.name)
            except (FileNotFoundError,ProcessLookupError,StopIteration):
                pass
        if not found:
            return
        time.sleep(.05)
    raise RuntimeError('native UID processes survived service completion: '+','.join(found))

def finish_unit(expected_result='success'):
    wait_stopped()
    result=systemctl('show','--property=Result','--value',NAME,expected=None)
    require(result==expected_result,'unexpected systemd result: '+result)
    wait_no_native()
    return result

def start_unit():
    # A newly staged or garbage-collected inactive unit has no failed state to reset.
    require(systemctl('show','--property=LoadState','--value',NAME)=='loaded', 'lab unit definition not loaded')
    require(systemctl('show','--property=FragmentPath','--value',NAME)==str(UNIT), 'unexpected lab unit fragment')
    state=active_state()
    require(state in ('inactive','failed'), 'unexpected lab unit state: '+state)
    if state=='failed': systemctl('reset-failed',NAME)
    # Type=exec: wait for ExecStartPre and the main exec, not just job submission.
    systemctl('start',NAME)


def supervisor_security():
    pid=int(systemctl('show','--property=MainPID','--value',NAME))
    require(pid>1,'missing supervisor PID')
    fields=dict(line.split(':',1) for line in Path('/proc',str(pid),'status').read_text().splitlines() if ':' in line)
    require(fields['Uid'].split()==['0']*4,'supervisor UID must be root')
    for key in ('CapEff','CapPrm','CapBnd'):
        require(int(fields[key],16)==0x400e1,'unexpected supervisor capabilities: '+key)
    require(fields['NoNewPrivs'].strip()=='1' and fields['Seccomp'].strip()=='2','supervisor protections missing')
    return {key:fields[key].strip() for key in ('Uid','CapEff','CapPrm','CapBnd','NoNewPrivs','Seccomp')}

def start_real():
    start_unit()
    sock=wait_socket()
    supervisor_security()
    return sock

def install_probe(mode, preserve=False):
    previous=systemctl('show','--property=InvocationID','--value',NAME,expected=None)
    DROP.parent.mkdir(mode=0o755,parents=True,exist_ok=True)
    content='[Service]\nExecStart=\nExecStart=/usr/bin/python3 /opt/jomla-video-lab/scripts/systemd-resource-probe.py '+mode+'\n'
    if mode=='memory':
        content+='MemoryHigh=512M\nMemoryMax=512M\n'
    if preserve:
        content+='RuntimeDirectoryPreserve=yes\n'
    DROP.write_text(content)
    systemctl('daemon-reload')
    start_unit()
    end=time.monotonic()+8
    while time.monotonic()<end:
        current=systemctl('show','--property=InvocationID','--value',NAME,expected=None)
        marker=RUNTIME/'probe-invocation'
        if current and current!=previous and marker.exists() and marker.read_text().strip()==current:
            (RUNTIME/'probe-ack').write_text(current)
            return current
        time.sleep(.05)
    raise RuntimeError('systemd did not create a new probe invocation: '+mode)

def wait_probe(mode, invocation, expected_result='success', timeout=20):
    wait_stopped(timeout)
    result=systemctl('show','--property=Result','--value',NAME,expected=None)
    require(result==expected_result,'probe '+mode+' result '+result+', expected '+expected_result)
    log=run(['journalctl','-u',NAME,'_SYSTEMD_INVOCATION_ID='+invocation,'--no-pager','-o','cat'],expected=0).stdout
    return log

def process_exists(pid):
    return Path('/proc',str(pid)).exists()

def cleanup_lab():
    # Do not remove the runtime or evidence while any service processes can remain.
    systemctl('stop',NAME)
    wait_stopped()
    if active_state()=='failed': systemctl('reset-failed',NAME)
    events=CGROUP/'cgroup.events'
    if events.exists():
        require(dict(line.split() for line in events.read_text().splitlines()).get('populated')=='0',
                'service cgroup is still populated')
    wait_no_native(timeout=10)
    if DROP.exists(): DROP.unlink()
    if DROP.parent.exists(): DROP.parent.rmdir()
    if UNIT.exists(): UNIT.unlink()
    systemctl('daemon-reload')
    if RUNTIME.exists(): shutil.rmtree(RUNTIME)
    if ROOT.exists(): shutil.rmtree(ROOT)
    wait_no_native()
    require(not any(p.exists() for p in (ROOT, UNIT, RUNTIME, DROP.parent)), 'lab cleanup incomplete')


def publish_summary(output, summary):
    require(summary.get('cleanupVerified') is True, 'refusing PASS before verified cleanup')
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('x') as stream: json.dump(summary,stream,indent=2);stream.write('\n')
    print(json.dumps(summary,indent=2))


def main():
    require(len(sys.argv)==2,'output JSON path required')
    output=Path(sys.argv[1]).resolve()
    require(not output.exists(),'evidence output already exists')
    rows=[]
    staged=False
    try:
        jail=stage();staged=True
        require(systemctl('show','--property=User','--value',NAME) in ('','root'),'unit must run root supervisor')
        require(systemctl('show','--property=OOMPolicy','--value',NAME)=='kill','OOMPolicy mismatch')
        require(systemctl('show','--property=KillMode','--value',NAME)=='control-group','KillMode mismatch')
        mp4=ROOT/'sample.mp4'
        webm=ROOT/'sample.webm'
        long=ROOT/'long.mp4'
        fake=ROOT/'fake.mp4'
        make_fixture(mp4,'mp4');make_fixture(webm,'webm');make_fixture(long,'mp4',32)
        fake.write_bytes(b'\x00\x00\x00\x10ftypisom0000\x00\x00\x00\x09moov\x01\x00\x00\x00\x0bmdat\x01\x02\x03')
        for fixture in (mp4, webm, long, fake): fixture.chmod(0o644)
        for index,(file,mime,ok) in enumerate(((mp4,'video/mp4',True),(webm,'video/webm',True),
                                               (fake,'video/mp4',False),(long,'video/mp4',False))):
            sock=start_real()
            if index==0:
                values=cgroup_values()
                supervisor=supervisor_security()
                require(int(values['memory.high'])==768*1024*1024,'MemoryHigh mismatch')
                require(int(values['memory.max'])==1024*1024*1024,'MemoryMax mismatch')
                require(values['memory.swap.max']=='0' and values['memory.oom.group']=='1','swap/OOM group mismatch')
                require(int(values['pids.max'])==24,'TasksMax mismatch')
                quota,period=map(int,values['cpu.max'].split())
                require(0<quota<=period,'CPU quota missing')
                rows.append({'case':'effective cgroup limits','values':values})
            row=run_client(sock,file,mime,'ok' if ok else 'reject')
            result=finish_unit('success' if ok else 'exit-code')
            require(not RUNTIME.exists(),'RuntimeDirectory was not cleaned')
            rows.append({'case':file.name,'result':result,**row})
        invocation=install_probe('pids')
        log=wait_probe('pids', invocation)
        require('"probe": "pids"' in log,'pids probe result absent')
        wait_no_native();rows.append({'case':'pids.max enforced','result':'PASS','log':log[-2000:]})
        if RUNTIME.exists(): shutil.rmtree(RUNTIME)
        invocation=install_probe('cpu')
        log=wait_probe('cpu', invocation)
        require('"probe": "cpu"' in log,'CPU probe result absent')
        wait_no_native();rows.append({'case':'CPUQuota enforced','result':'PASS','log':log[-2000:]})
        if RUNTIME.exists(): shutil.rmtree(RUNTIME)
        invocation=install_probe('memory',preserve=True)
        memory_limits=cgroup_values()
        require(memory_limits['memory.high']==str(512*1024*1024) and memory_limits['memory.max']==str(512*1024*1024),'stricter OOM probe limits missing')
        end=time.monotonic()+20
        child_pid=None
        while time.monotonic()<end:
            pidfile=RUNTIME/'memory-child.pid'
            if pidfile.exists():
                child_pid=int(pidfile.read_text());break
            if active_state() in ('failed','inactive'):break
            time.sleep(.05)
        require(child_pid is not None,'memory child PID not captured')
        wait_probe('memory',invocation,'oom-kill',timeout=20)
        require(not process_exists(child_pid),'OOMPolicy did not kill the whole unit')
        rows.append({'case':'MemoryMax and OOMPolicy=kill at stricter 512MiB probe limit','result':'PASS','childKilled':True,'probeMemoryHigh':536870912,'probeMemoryMax':536870912})
        if RUNTIME.exists(): shutil.rmtree(RUNTIME)
        invocation=install_probe('orphan',preserve=True)
        end=time.monotonic()+8
        child_pid=None
        while time.monotonic()<end:
            pidfile=RUNTIME/'orphan-child.pid'
            if pidfile.exists():
                child_pid=int(pidfile.read_text());break
            if active_state() in ('failed','inactive'):break
            time.sleep(.05)
        require(child_pid is not None,'orphan child PID not captured')
        wait_probe('orphan',invocation,expected_result='signal',timeout=10)
        end=time.monotonic()+8
        while time.monotonic()<end and process_exists(child_pid): time.sleep(.05)
        require(not process_exists(child_pid),'KillMode=control-group left orphan child')
        rows.append({'case':'KillMode=control-group on main crash','result':'PASS','orphanKilled':True})
        # Remove only the private, known lab paths created by this run.
        if RUNTIME.exists(): shutil.rmtree(RUNTIME)
        summary={'status':'PASS_SYSTEMD_CGROUP_V2_LAB','runner':'GitHub-hosted' if os.environ.get('GITHUB_ACTIONS')=='true' else 'disposable Linux lab',
                 'pid1':Path('/proc/1/comm').read_text().strip(),
                 'systemdVersion':systemctl('--version').splitlines()[0],
                 'kernel':Path('/proc/sys/kernel/osrelease').read_text().strip(),
                 'cgroupControllers':Path('/sys/fs/cgroup/cgroup.controllers').read_text().split(),
                 'results':rows,'supervisorSecurity':supervisor,'scope':'temporary systemd unit, synthetic media, no app route, no customer data'}
    except Exception:
        if staged:
            # Preserve diagnostic messages before stopping/removing the temporary unit.
            try:
                print(systemctl('status',NAME,'--no-pager',expected=None),file=sys.stderr)
                print(run(['journalctl','-u',NAME,'-n','60','--no-pager'],expected=None).stdout,file=sys.stderr)
            except Exception as diagnostic_error:
                print('Diagnostic collection failed: '+str(diagnostic_error),file=sys.stderr)
        raise
    finally:
        # Never publish PASS if cleanup failed or the acceptance body raised.
        if staged: cleanup_lab()
    summary['cleanupVerified']=True
    publish_summary(output, summary)

if __name__ == '__main__':
    try: main()
    except Exception as error:
        print('SYSTEMD_VIDEO_LAB_FAILED: '+str(error),file=sys.stderr)
        sys.exit(1)
