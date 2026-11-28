#!/usr/bin/env python3
"""Synthetic child process probes; only launched inside the dedicated lab systemd unit."""
import errno, json, os, re, signal, sys, time
from pathlib import Path

GROUP = Path('/sys/fs/cgroup/system.slice/jomla-video-lab.service')
RUNTIME = Path('/run/jomla-video-lab')

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def values(name):
    return dict(line.split() for line in (GROUP / name).read_text().splitlines())

def current():
    return int((GROUP / 'pids.current').read_text())

def child_sleep(ignore_term=False):
    if ignore_term:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    time.sleep(90)
    os._exit(0)

def pids():
    before = int(values('pids.events').get('max', '0'))
    children = []
    refused = False
    try:
        for _ in range(40):
            try:
                pid = os.fork()
            except OSError as error:
                require(error.errno == errno.EAGAIN, 'unexpected fork error')
                refused = True
                break
            if pid == 0:
                child_sleep()
            children.append(pid)
        require(refused and 5 <= len(children) < 24, 'pids.max did not refuse excess tasks')
        require(current() <= 24, 'pids.current exceeded 24')
        after = int(values('pids.events').get('max', '0'))
        require(after > before, 'pids.events max did not increment')
        print(json.dumps({'probe':'pids','childrenAdmitted':len(children),'pidsCurrentAtLimit':current(),'pidsMaxEventsDelta':after-before}))
    finally:
        for pid in children:
            try: os.kill(pid, signal.SIGKILL)
            except ProcessLookupError: pass
        for pid in children:
            try: os.waitpid(pid, 0)
            except ChildProcessError: pass

def cpu():
    before = values('cpu.stat')
    start = time.monotonic()
    children = []
    try:
        for _ in range(4):
            pid = os.fork()
            if pid == 0:
                end = time.monotonic() + 4.0
                x = 1
                while time.monotonic() < end:
                    x = (x * 1664525 + 1013904223) & 0xffffffff
                os._exit(x & 0xff)
            children.append(pid)
        while children:
            os.waitpid(children[-1], 0)
            children.pop()
        elapsed = time.monotonic() - start
        after = values('cpu.stat')
        used = int(after['usage_usec']) - int(before['usage_usec'])
        throttled = int(after.get('nr_throttled','0')) - int(before.get('nr_throttled','0'))
        require(used <= elapsed * 1_350_000, 'CPU usage exceeded 1.35 core-seconds per wall second')
        require(throttled > 0, 'CPU quota did not throttle parallel CPU workers')
        print(json.dumps({'probe':'cpu','workers':4,'elapsedSeconds':round(elapsed,3),'usageSeconds':round(used/1e6,3),'throttledPeriods':throttled,'cpuMax':(GROUP/'cpu.max').read_text().strip()}))
    finally:
        for pid in children:
            try: os.kill(pid, signal.SIGKILL)
            except ProcessLookupError: pass
        for pid in children:
            try: os.waitpid(pid, 0)
            except ChildProcessError: pass

def publish_pid(name,pid):
    require(name in ('memory-child.pid','orphan-child.pid') and type(pid) is int and pid>1,'invalid lab PID marker')
    final=RUNTIME/name
    require(not final.exists(),'stale lab PID marker')
    pending=RUNTIME/(name+'.tmp')
    with pending.open('x') as f: f.write(str(pid))
    pending.rename(final)


def memory():
    RUNTIME.mkdir(mode=0o755, parents=True, exist_ok=True)
    pid = os.fork()
    if pid == 0:
        child_sleep()
    publish_pid('memory-child.pid',pid)
    # Touch every page. A correct 1 GiB memory.max with swap disabled must OOM-kill
    # this entire unit before the bounded 1.25 GiB probe allocation can finish.
    chunks = []
    for _ in range(160):
        block = bytearray(8 * 1024 * 1024)
        for offset in range(0, len(block), 4096):
            block[offset] = 1
        chunks.append(block)
    raise RuntimeError('memory.max was not enforced before 1.25 GiB')

def orphan():
    RUNTIME.mkdir(mode=0o755, parents=True, exist_ok=True)
    read_fd, write_fd = os.pipe()
    pid = os.fork()
    if pid == 0:
        os.close(read_fd)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        os.write(write_fd, b'1')
        os.close(write_fd)
        child_sleep()
    os.close(write_fd)
    require(os.read(read_fd, 1) == b'1', 'child readiness missing')
    os.close(read_fd)
    publish_pid('orphan-child.pid',pid)
    os.kill(os.getpid(), signal.SIGKILL)

def main():
    require(os.geteuid() == 0, 'root systemd lab unit required')
    require(Path('/proc/self/cgroup').read_text().splitlines()==['0::/system.slice/jomla-video-lab.service'], 'wrong service membership')
    require((GROUP/'memory.oom.group').read_text().strip() == '1', 'OOMPolicy=kill not reflected in memory.oom.group')
    mode = sys.argv[1] if len(sys.argv) == 2 else ''
    require(mode in ('pids','cpu','memory','orphan'), 'explicit probe required')
    invocation=os.environ.get('INVOCATION_ID','')
    require(re.fullmatch(r'[a-f0-9]{32}',invocation), 'systemd invocation required')
    marker=RUNTIME/'probe-invocation'
    ack=RUNTIME/'probe-ack'
    require(not marker.exists() and not ack.exists(), 'stale probe handshake')
    pending=RUNTIME/'probe-invocation.tmp'
    with pending.open('x') as f: f.write(invocation)
    pending.rename(marker)
    end=time.monotonic()+8
    while time.monotonic()<end:
        if ack.exists() and ack.read_text().strip()==invocation: break
        time.sleep(.05)
    else: raise RuntimeError('harness acknowledgment missing')
    if mode == 'pids': pids()
    elif mode == 'cpu': cpu()
    elif mode == 'memory': memory()
    elif mode == 'orphan': orphan()
    else: raise RuntimeError('explicit probe required')

if __name__ == '__main__':
    try: main()
    except Exception as error:
        print('RESOURCE_PROBE_FAILED: '+str(error), file=sys.stderr)
        sys.exit(2)
