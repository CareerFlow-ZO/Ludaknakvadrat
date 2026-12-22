import hashlib,io,pathlib,tempfile,unittest
from unittest.mock import patch
import preflight as P

def baseline(**kw):
    d=dict(ramMiB=8192,cpus=4,freeGiB=60,javaMajor=21,fursMarker=False,linux=True);d.update(kw);return d
class FakeResponse(io.BytesIO):
    def geturl(self):return P.URL
class FakeOpener:
    def __init__(self,data):self.data=data;self.calls=0
    def open(self,url,timeout):
        self.calls+=1
        if url!=P.URL:raise AssertionError
        return FakeResponse(self.data)
class Tests(unittest.TestCase):
    def test_existing_small_furs(self):
        r=P.assess(baseline(ramMiB=1024,cpus=1,freeGiB=18,fursMarker=True),True)
        self.assertFalse(r["stageAllowed"]);self.assertGreaterEqual(len(r["blockers"]),4)
    def test_gate_requires_dedicated(self):
        self.assertFalse(P.assess(baseline())["stageAllowed"])
        r=P.assess(baseline(),True);self.assertTrue(r["stageAllowed"]);self.assertFalse(r["installAllowed"]);self.assertFalse(r["productionAllowed"])
    def test_wrong_java(self):self.assertFalse(P.assess(baseline(javaMajor=17),True)["stageAllowed"])
    def test_verify(self):
        raw=b"synthetic archive";out=io.BytesIO()
        self.assertEqual(P.verify_copy(io.BytesIO(raw),out,hashlib.sha256(raw).hexdigest()),len(raw));self.assertEqual(out.getvalue(),raw)
        with self.assertRaises(ValueError):P.verify_copy(io.BytesIO(raw),io.BytesIO(),"0"*64)
        with self.assertRaises(ValueError):P.verify_copy(io.BytesIO(raw),io.BytesIO(),hashlib.sha256(raw).hexdigest(),limit=3)
    def test_no_download_on_failed_preflight(self):
        f=FakeOpener(b"x")
        with self.assertRaises(ValueError):P.stage(".",P.assess(baseline(),False),opener=f)
        self.assertEqual(f.calls,0)
    def test_stage_and_no_overwrite(self):
        raw=b"synthetic archive"
        with tempfile.TemporaryDirectory() as d,patch.object(P,"SHA256",hashlib.sha256(raw).hexdigest()):
            f=FakeOpener(raw);r=P.stage(d,P.assess(baseline(),True),opener=f)
            self.assertFalse(r["installed"]);self.assertEqual(pathlib.Path(r["artifact"]).read_bytes(),raw)
            with self.assertRaises(FileExistsError):P.stage(d,P.assess(baseline(),True),opener=f)
            self.assertEqual(f.calls,1)
    def test_corrupt_download_cleanup(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):P.stage(d,P.assess(baseline(),True),opener=FakeOpener(b"bad"))
            self.assertEqual(list(pathlib.Path(d).iterdir()),[])
if __name__=="__main__":unittest.main()
