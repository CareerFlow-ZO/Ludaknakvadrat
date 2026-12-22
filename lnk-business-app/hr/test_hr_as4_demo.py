import os,tempfile,unittest,uuid,subprocess
from hr_as4_demo import *

A="77018181695";B="18683136487"
def draft_xml(a=A,b=B,id="0123456789abcdef"):
    return f'<Invoice xmlns="{INV}" xmlns:cac="{CAC}" xmlns:cbc="{CBC}"><cbc:ID>NACRT-HR-{id}</cbc:ID><cbc:Note>NACRT – NIJE IZDANI RAČUN.</cbc:Note><cac:AccountingSupplierParty><cac:Party><cbc:EndpointID schemeID="9934">{a}</cbc:EndpointID></cac:Party></cac:AccountingSupplierParty><cac:AccountingCustomerParty><cac:Party><cbc:EndpointID schemeID="9934">{b}</cbc:EndpointID></cac:Party></cac:AccountingCustomerParty></Invoice>'.encode()
class TestDemo(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=os.path.join(self.tmp.name,"demo.sqlite")
        self.l=DemoLedger(self.path,environment="demo");self.raw=build_envelope(draft_xml(),environment="demo")
    def tearDown(self):self.l.close();self.tmp.cleanup()
    def test_envelope(self):
        p=inspect_envelope(self.raw);self.assertEqual(p["originalSender"],"9934:"+A);self.assertEqual(p["finalRecipient"],"9934:"+B);self.assertIn("##",p["action"]);self.assertFalse(p["submissionAllowed"])
    def test_wrong_recipient(self):
        with self.assertRaises(VerificationError):inspect_envelope(self.raw.replace(("9934:"+B).encode(),("9934:"+A).encode()))
    def test_draft_only(self):
        with self.assertRaises(VerificationError):build_envelope(draft_xml().replace(b"NACRT-HR-",b"ISSUED-"),environment="demo")
        with self.assertRaises(VerificationError):build_envelope(draft_xml(),environment="prod")
    def test_delivery(self):
        r=self.l.queue("a",self.raw,A);m=r["message_id"];self.assertEqual(self.l.claim("a",m)["state"],"inflight_demo")
        self.assertEqual(self.l.receipt_simulated("a",m,r["digest"],"receipt")["state"],"receipt_simulated")
        self.assertEqual(self.l.receipt_simulated("a",m,r["digest"],"receipt")["state"],"receipt_simulated")
        with self.assertRaises(VerificationError):self.l.receipt_simulated("a",m,r["digest"],"error")
    def test_timeout_persistence(self):
        r=self.l.queue("a",self.raw,A);m=r["message_id"];self.l.claim("a",m);self.l.timeout("a",m)
        self.l.close();self.l=DemoLedger(self.path,environment="demo")
        self.assertEqual(self.l.get("a","out",m)["state"],"unknown_demo")
        with self.assertRaises(VerificationError):self.l.claim("a",m)
        self.assertEqual(self.l.receipt_simulated("a",m,r["digest"],"receipt")["state"],"receipt_simulated")
    def test_no_double_send(self):
        r=self.l.queue("a",self.raw,A);self.l.claim("a",r["message_id"])
        with self.assertRaises(VerificationError):self.l.claim("a",r["message_id"])
        with self.assertRaises(VerificationError):self.l.queue("a",self.raw,A)
    def test_incoming_dedup(self):
        m=str(uuid.uuid4())+"@lnk-demo.invalid";r=self.l.receive_simulated("b",self.raw,B,m)
        self.assertEqual(r,self.l.receive_simulated("b",self.raw,B,m))
        with self.assertRaises(VerificationError):self.l.receive_simulated("b",build_envelope(draft_xml(),environment="demo"),B,m)
        with self.assertRaises(VerificationError):self.l.receive_simulated("a",self.raw,A,m)
    def test_scope_and_receipt(self):
        r=self.l.queue("a",self.raw,A);m=r["message_id"];self.l.claim("a",m)
        self.assertIsNone(self.l.get("b","out",m))
        with self.assertRaises(VerificationError):self.l.receipt_simulated("b",m,r["digest"],"receipt")
        with self.assertRaises(VerificationError):self.l.receipt_simulated("a",m,"0"*64,"receipt")
        self.assertEqual(self.l.get("a","out",m)["state"],"inflight_demo")
    def test_audit(self):
        r=self.l.queue("a",self.raw,A);m=r["message_id"];self.l.claim("a",m);self.l.receipt_simulated("a",m,r["digest"],"error")
        self.assertEqual([x[0] for x in self.l.db.execute("SELECT state FROM demo_audit ORDER BY seq")],["queued_demo","inflight_demo","rejected_simulated"])
    def test_real_draft_generator(self):
        # Exercise the existing Node draft generator, not only synthetic XML fragments.
        script = """
        const D=require('./hr-einvoice-draft.cjs');
        const p={country:'HR',oib:'77018181695',vatRegistered:true,vatId:'HR77018181695',name:'QA',street:'Test 1',city:'Zagreb',postal:'10000'};
        const b={...p,oib:'18683136487',vatId:'HR18683136487'};
        const n='00000000000123456',iban='HR'+String(98n-BigInt(n+'172700')%97n).padStart(2,'0')+n;
        process.stdout.write(D.toUblPreview({supplier:p,buyer:b,currency:'EUR',issue:'2026-12-22',supply:'2026-12-22',due:'2026-12-31',process:'P3',reference:'QA',iban,lines:[{name:'QA',kpd:'622020',qty:'1',price:'100',rate:'25',category:'S'}]}));
        """
        raw=subprocess.check_output(["node","-e",script],cwd=os.path.dirname(os.path.abspath(__file__)))
        p=inspect_envelope(build_envelope(raw,environment="demo"))
        self.assertEqual(p["originalSender"],"9934:"+A);self.assertEqual(p["finalRecipient"],"9934:"+B)
    def test_dtd(self):
        with self.assertRaises(VerificationError):inspect_envelope(b'<!DOCTYPE x [<!ENTITY z SYSTEM "file:///etc/passwd">]><x>&z;</x>')
if __name__=="__main__":unittest.main()
