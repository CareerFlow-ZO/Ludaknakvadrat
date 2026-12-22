"""Read-only hardware gate + checksum-verified staging, never installs or starts services.
Use on a NEW dedicated EU Linux DEMO host. No passwords, no production requests.
"""
import argparse
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

VERSION="5.2.2.3-JEE10"
FILENAME=f"domibus-msh-distribution-{VERSION}-tomcat-full.zip"
URL=f"https://ec.europa.eu/digital-building-blocks/artifact/repository/eDelivery/eu/domibus/domibus-msh-distribution/{VERSION}/{FILENAME}"
SHA256="824309428fc78bbb92830d6c53c4280b028b649e455944c4fcfe1a6724ea69b3"
# Our conservative DEMO sizing policy, not an official vendor minimum.
MIN_RAM_MIB=4096
MIN_CPU=2
MIN_FREE_GIB=25
MAX_ZIP=2*1024**3

def facts(path):
    data=pathlib.Path("/proc/meminfo").read_text()
    ram=int(re.search(r"^MemTotal:\s+(\d+)",data,re.M)[1])//1024
    java=None
    try:
        p=subprocess.run(["java","-version"],capture_output=True,text=True,timeout=3)
        v=re.search(r'version "(\d+)',p.stderr+p.stdout)
        if p.returncode==0 and v:java=int(v[1])
    except (OSError,subprocess.TimeoutExpired):pass
    furs=any(x.exists() for x in (pathlib.Path("/root/lnk-furs"),pathlib.Path("/opt/lnk-furs"),pathlib.Path("/etc/systemd/system/lnk-furs.service")))
    # An unreadable root directory cannot prove absence; dedicated-host confirmation remains mandatory.
    cpu=len(os.sched_getaffinity(0)) if hasattr(os,"sched_getaffinity") else os.cpu_count()
    # Respect cgroup memory and CPU quotas where available; never overstate container resources.
    try:
        limit=pathlib.Path("/sys/fs/cgroup/memory.max").read_text().strip()
        if limit!="max":ram=min(ram,int(limit)//1024**2)
    except (OSError,ValueError):pass
    try:
        quota,period=pathlib.Path("/sys/fs/cgroup/cpu.max").read_text().split()
        if quota!="max":cpu=min(cpu,int(quota)//int(period))
    except (OSError,ValueError):pass
    return {"ramMiB":ram,"cpus":cpu,"freeGiB":int(shutil.disk_usage(path).free//1024**3),
            "javaMajor":java,"fursMarker":furs,"linux":sys.platform.startswith("linux")}

def assess(f, dedicated=False):
    blockers=[]
    if not dedicated:blockers.append("Dedicated DEMO host not confirmed")
    if not f["linux"]:blockers.append("Linux host required")
    if f["fursMarker"]:blockers.append("Existing FURS installation detected; do not stage here")
    if f["ramMiB"]<MIN_RAM_MIB:blockers.append("RAM below LNK 4 GiB demo target")
    if f["cpus"]<MIN_CPU:blockers.append("CPU below LNK 2 vCPU demo target")
    if f["freeGiB"]<MIN_FREE_GIB:blockers.append("Disk below LNK 25 GiB free demo target")
    if f["javaMajor"]!=21:blockers.append("JDK 21 required; verify Temurin/Oracle vendor separately")
    return {"version":VERSION,"facts":f,"stageAllowed":not blockers,"blockers":blockers,
            "installAllowed":False,"productionAllowed":False}

def verify_copy(src,dst,expected,limit=MAX_ZIP):
    if not re.fullmatch(r"[a-f0-9]{64}",expected):raise ValueError("Invalid expected SHA-256")
    h=hashlib.sha256();total=0
    while True:
        block=src.read(1024*1024)
        if not block:break
        total+=len(block)
        if total>limit:raise ValueError("Artifact exceeds size cap")
        h.update(block);dst.write(block)
    if not total or h.hexdigest()!=expected:raise ValueError("Artifact SHA-256 mismatch")
    return total

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise ValueError("Download redirects are not accepted")

def stage(dest,verdict,*,opener=None):
    if verdict.get("stageAllowed") is not True:raise ValueError("Preflight failed; nothing downloaded")
    dest=pathlib.Path(dest)
    # Never overwrite existing files or create an installation directory.
    if not dest.is_dir() or dest.is_symlink():raise ValueError("Supply an existing non-symlink download directory")
    final=dest/FILENAME
    if final.exists() or final.is_symlink():raise FileExistsError("Artifact already exists; verify manually")
    opener=opener or urllib.request.build_opener(NoRedirect())
    fd,tmp=tempfile.mkstemp(prefix=".lnk-domibus-",dir=dest)
    try:
        with os.fdopen(fd,"wb") as w:
            with opener.open(URL,timeout=30) as r:
                if r.geturl()!=URL:raise ValueError("Unexpected download destination")
                size=verify_copy(r,w,SHA256)
                w.flush();os.fsync(w.fileno())
        # link() fails if another process already created the target.
        os.link(tmp,final)
        return {"artifact":str(final),"bytes":size,"sha256":SHA256,"installed":False}
    finally:
        pathlib.Path(tmp).unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--directory",default=".")
    p.add_argument("--dedicated-demo-host",action="store_true",help="Confirm this host is separate from all real tax services")
    p.add_argument("--stage",action="store_true",help="Download and verify the official ZIP; no installation")
    a=p.parse_args()
    verdict=assess(facts(a.directory),a.dedicated_demo_host)
    print(json.dumps(verdict,indent=2))
    if not verdict["stageAllowed"]:return 2
    if a.stage:print(json.dumps(stage(a.directory,verdict),indent=2))
    return 0
if __name__=="__main__":sys.exit(main())
