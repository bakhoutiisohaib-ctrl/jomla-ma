#!/usr/bin/env python3
"""Offline synthetic lab runtime integrity, not production attestation."""
import hashlib, json, os, stat
from pathlib import Path
MAX_ENTRIES=512
MAX_BYTES=512*1024*1024
MAX_MANIFEST=256*1024

def require(ok):
    if not ok: raise ValueError('LAB_RUNTIME_INTEGRITY_UNCONFIRMED')

def trusted(path):
    p=Path(path);require(p.is_absolute() and p==p.resolve(strict=True) and p!=Path('/'))
    for a in p.parents:
        s=a.lstat();require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and (not s.st_mode&0o022 or (a==Path('/tmp') and s.st_mode&stat.S_ISVTX)))
    return p

def safe(s,directory=False):
    require(s.st_uid==0 and not s.st_mode&0o7022)
    require(stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode) and s.st_nlink==1)

def identity(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def snapshot(root):
    root=trusted(root);rs=root.lstat();safe(rs,True);entries=[];total=0
    def walk_error(err): raise err
    for directory,dirs,files in os.walk(root,followlinks=False,onerror=walk_error):
        for name in sorted(dirs+files):
            p=Path(directory)/name;s=p.lstat();isd=stat.S_ISDIR(s.st_mode);safe(s,isd)
            require(s.st_dev==rs.st_dev and len(entries)<MAX_ENTRIES)
            item={'path':p.relative_to(root).as_posix(),'mode':stat.S_IMODE(s.st_mode),'kind':'directory' if isd else 'file'}
            if not isd:
                total+=s.st_size;require(total<=MAX_BYTES)
                with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
                    before=os.fstat(f.fileno());safe(before);require(identity(before)==identity(s));h=hashlib.sha256();count=0
                    while True:
                        chunk=f.read(65536)
                        if not chunk:break
                        count+=len(chunk);require(count<=s.st_size);h.update(chunk)
                    require(count==s.st_size and identity(os.fstat(f.fileno()))==identity(before))
                item.update(bytes=count,sha256=h.hexdigest())
            entries.append(item)
    entries.sort(key=lambda x:x['path'])
    require(all(any(e['path']=='bin/'+n and e['kind']=='file' and e['mode']&0o111 for e in entries) for n in ('ffmpeg','ffprobe')))
    return (json.dumps({'version':1,'rootMode':stat.S_IMODE(rs.st_mode),'entries':entries},sort_keys=True,separators=(',',':'),ensure_ascii=True)+'\n').encode('ascii')

def verify_runtime(root,manifest):
    root,manifest=trusted(root),trusted(manifest);require(root not in manifest.parents and root!=manifest)
    with os.fdopen(os.open(manifest,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        before=os.fstat(f.fileno());safe(before);require(0<before.st_size<=MAX_MANIFEST)
        raw=f.read(MAX_MANIFEST+1);require(len(raw)==before.st_size and identity(before)==identity(os.fstat(f.fileno())))
    require(raw==snapshot(root))
    return hashlib.sha256(raw).hexdigest()

def record_lab(root,manifest):
    # Operator-provisioned trusted synthetic files only. Never record user uploads.
    root=trusted(root);manifest=Path(manifest);parent=trusted(manifest.parent);safe(parent.lstat(),True)
    require(manifest==parent/manifest.name and root not in manifest.parents and root!=manifest)
    raw=snapshot(root);require(len(raw)<=MAX_MANIFEST)
    with os.fdopen(os.open(manifest,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o400),'wb') as f:f.write(raw)
    return verify_runtime(root,manifest)
