import datetime as dt
import unittest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID
from premise import build_premise, sign_premise, verify_premise_response, b64, encode, decode, unb64

class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "OFFLINE MOCK ONLY")])
        now = dt.datetime.now(dt.timezone.utc)
        cls.cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                    .public_key(cls.key.public_key()).serial_number(2**90+11)
                    .not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1))
                    .sign(cls.key, hashes.SHA256()))
        cls.p12 = pkcs12.serialize_key_and_certificates(b"mock", cls.key, cls.cert, None,
                           serialization.BestAvailableEncryption(b"test-only"))
    def req(self, **kw):
        cfg = dict(tax_number=99999862,supplier_tax=99999862,code="TEST01",cadastral=18,
                   building=170,section=1,street="Example",house="1",community="Example",
                   city="Example",postcode="1000",valid_from=dt.date(2026,12,20))
        cfg.update(kw)
        return build_premise(**cfg)
    def reply(self, body):
        prefix = b64(encode({"alg":"RS256"}))+"."+b64(encode(body))
        return {"token":prefix+"."+b64(self.key.sign(prefix.encode(),padding.PKCS1v15(),hashes.SHA256()))}
    def test_request(self):
        a,b = self.req(),self.req()
        self.assertNotEqual(a["BusinessPremiseRequest"]["Header"]["MessageID"],b["BusinessPremiseRequest"]["Header"]["MessageID"])
        self.assertEqual(a["BusinessPremiseRequest"]["BusinessPremise"]["BPIdentifier"]["RealEstateBP"]["PropertyID"]["BuildingNumber"],170)
    def test_reject_invalid(self):
        for kw in ({"section":0},{"postcode":"a"},{"code":"A-1"},{"valid_from":None},{"tax_number":"1"}):
            with self.assertRaises(ValueError): self.req(**kw)
    def test_signing_large_serial(self):
        req=self.req()
        a,b,c=sign_premise(req,self.p12,b"test-only")["token"].split(".")
        self.assertEqual(decode(unb64(a))["serial"],2**90+11)
        self.assertEqual(decode(unb64(b)),req)
        self.cert.public_key().verify(unb64(c),(a+"."+b).encode(),padding.PKCS1v15(),hashes.SHA256())
    def test_reply_success_and_error(self):
        mid=self.req()["BusinessPremiseRequest"]["Header"]["MessageID"]
        obj={"BusinessPremiseResponse":{"Header":{"MessageID":mid,"DateTime":"2026-12-20T20:00:00Z"}}}
        self.assertTrue(verify_premise_response(self.reply(obj),mid,self.cert)["accepted"])
        obj["BusinessPremiseResponse"]["Error"]={"ErrorCode":"s001"}
        self.assertFalse(verify_premise_response(self.reply(obj),mid,self.cert)["accepted"])
    def test_mismatch_and_tamper(self):
        obj={"BusinessPremiseResponse":{"Header":{"MessageID":"wrong","DateTime":"2026-12-20T20:00:00Z"}}}
        with self.assertRaises(ValueError):verify_premise_response(self.reply(obj),"expected",self.cert)
        a,b,c=self.reply(obj)["token"].split(".")
        with self.assertRaises(Exception):verify_premise_response({"token":a+"."+b64(b'{}')+"."+c},"wrong",self.cert)

if __name__=="__main__": unittest.main()
