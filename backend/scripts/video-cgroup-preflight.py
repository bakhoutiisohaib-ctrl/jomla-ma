#!/usr/bin/env python3
"""Fail-closed preflight for the disposable systemd video lab unit only."""
import os, sys
from pathlib import Path

MEMORY_MAX = 1024 * 1024 * 1024
TASKS_MAX = 24
SERVICE_GROUP = '/system.slice/jomla-video-lab.service'
FILES = ('memory.max', 'memory.swap.max', 'pids.max', 'cpu.max')

def require(ok):
    if not ok:
        raise ValueError('LAB_CGROUP_LIMITS_UNCONFIRMED')

def integer(value):
    require(value.isascii() and value.isdecimal() and len(value) <= 20)
    return int(value)

def validate(values):
    require(set(values) == set(FILES))
    require(0 < integer(values['memory.max']) <= MEMORY_MAX)
    require(integer(values['memory.swap.max']) == 0)
    require(0 < integer(values['pids.max']) <= TASKS_MAX)
    parts = values['cpu.max'].split()
    require(len(parts) == 2)
    quota, period = map(integer, parts)
    require(1000 <= period <= 1000000 and 0 < quota <= period)

def live():
    rows = Path('/proc/self/cgroup').read_text().splitlines()
    require(rows == ['0::' + SERVICE_GROUP])
    root = Path('/sys/fs/cgroup').resolve(strict=True)
    require((root / 'cgroup.controllers').is_file())
    group = (root / SERVICE_GROUP.lstrip('/')).resolve(strict=True)
    require(group == root / SERVICE_GROUP.lstrip('/') and group.is_dir())
    require(str(os.getpid()) in (group / 'cgroup.procs').read_text().splitlines())
    validate({name: (group / name).read_text().strip() for name in FILES})
    print('LAB_CGROUP_LIMITS_CONFIGURED')

def self_test():
    base = {'memory.max': str(MEMORY_MAX), 'memory.swap.max': '0', 'pids.max': '24', 'cpu.max': '100000 100000'}
    validate(base)
    validate({**base, 'memory.max': '536870912', 'pids.max': '12', 'cpu.max': '50000 100000'})
    bad = [('memory.max','max'),('memory.max',str(MEMORY_MAX+1)),('memory.max','0'),('memory.swap.max','max'),('memory.swap.max','1'),('pids.max','max'),('pids.max','25'),('cpu.max','max 100000'),('cpu.max','100001 100000'),('cpu.max','1 0'),('cpu.max','100000'),('cpu.max','-1 100000')]
    for key,value in bad:
        try: validate({**base,key:value})
        except ValueError: continue
        raise AssertionError('invalid limit accepted: ' + key)
    try: validate({k:v for k,v in base.items() if k!='pids.max'})
    except ValueError: pass
    else: raise AssertionError('missing controller accepted')
    print('CGROUP_POLICY_SELF_TEST PASS 15/15 (fixtures only)')

if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['--self-test']: self_test()
        elif sys.argv[1:] == ['--live']: live()
        else: raise ValueError('explicit lab mode required')
    except (OSError, ValueError):
        print('LAB_CGROUP_LIMITS_UNCONFIRMED', file=sys.stderr)
        sys.exit(125)
