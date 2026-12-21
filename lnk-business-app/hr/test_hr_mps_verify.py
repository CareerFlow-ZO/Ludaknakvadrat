import unittest
from datetime import datetime, timedelta, timezone
from base64 import b64encode
from hashlib import sha256
from lxml import etree as E
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.x509.oid import NameOID
from hr_mps_verify import *

NOW = datetime(2026,12,21,tzinfo=timezone.utc)
ID = "77018181695"
def element(parent, ns, name, text=None, **attrs):
    e=E.SubElement(parent,q(ns,name),**attrs)
    e.text=text
    return e
def make_cert(key, expired=False):
    name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"Synthetic QA signer")])
    return (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(x509.random_serial_number()).not_valid_before(NOW-timedelta(days=3))
        .not_valid_after(NOW+timedelta(days=-1 if expired else 3)).sign(key,hashes.SHA256()))
def fixture(key,cert,participant=ID,document=DOCUMENT,extension_id=ID,reference="",algorithm_id=RSA256):
    root=E.Element(q(SMP,"SignedServiceMetadata"),nsmap={None:SMP,"ds":DS,"ex":EXT})
    m=element(root,SMP,"ServiceMetadata");s=element(m,SMP,"ServiceInformation")
    element(s,SMP,"ParticipantIdentifier","9934:"+participant,scheme="iso6523-actorid-upis")
    element(s,SMP,"DocumentIdentifier",document,scheme="busdox-docid-qns")
    ext=element(s,SMP,"Extension");element(ext,SMP,"ExtensionID","eRacunParticipantData")
    hr=element(ext,EXT,"HRMPS");element(hr,EXT,"ParticipantOIB",extension_id);element(hr,EXT,"AccessPointOIB",ID)
    sig=element(root,DS,"Signature");sig.tail="\n"
    i=element(sig,DS,"SignedInfo");element(i,DS,"CanonicalizationMethod",Algorithm=C14N)
    element(i,DS,"SignatureMethod",Algorithm=algorithm_id)
    r=element(i,DS,"Reference",URI=reference);t=element(r,DS,"Transforms")
    element(t,DS,"Transform",Algorithm=DS+"enveloped-signature")
    element(r,DS,"DigestMethod",Algorithm=SHA256)
    element(r,DS,"DigestValue",b64encode(sha256(canonical(without_signature(root))).digest()).decode())
    element(sig,DS,"SignatureValue",b64encode(key.sign(canonical(i),padding.PKCS1v15(),hashes.SHA256())).decode())
    k=element(sig,DS,"KeyInfo");d=element(k,DS,"X509Data")
    element(d,DS,"X509Certificate",b64encode(cert.public_bytes(serialization.Encoding.DER)).decode())
    return E.tostring(root, encoding="UTF-8",xml_declaration=True)

class TestMPS(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        cls.cert=make_cert(cls.key)
        cls.pin=cls.cert.fingerprint(hashes.SHA256()).hex()
    def verify(self,xml=None,**kw):
        cfg=dict(expected_oib=ID,trusted_signer_pins=[self.pin],environment="demo",now=NOW)
        cfg.update(kw)
        return verify_demo(xml if xml is not None else fixture(self.key,self.cert),**cfg)
    def test_valid(self):
        r=self.verify();self.assertTrue(r["signatureVerified"]);self.assertFalse(r["pkiTrustVerified"]);self.assertFalse(r["submissionAllowed"])
    def test_tampering(self):
        x=fixture(self.key,self.cert).replace(b"eRacunParticipantData",b"fakeParticipantData")
        with self.assertRaisesRegex(VerificationError,"digest_mismatch"): self.verify(x)
    def test_invalid_signature(self):
        tree=E.fromstring(fixture(self.key,self.cert));v=tree.find(".//"+q(DS,"SignatureValue"));v.text=("A" if v.text[0]!="A" else "B")+v.text[1:]
        with self.assertRaisesRegex(VerificationError,"signature_mismatch"): self.verify(E.tostring(tree))
    def test_pins(self):
        for pins in ([],["0"*64]):
            with self.assertRaises(VerificationError):self.verify(trusted_signer_pins=pins)
    def test_expired(self):
        c=make_cert(self.key,expired=True)
        with self.assertRaisesRegex(VerificationError,"certificate_outside_validity"): self.verify(fixture(self.key,c),trusted_signer_pins=[c.fingerprint(hashes.SHA256()).hex()])
    def test_legacy_and_external_reference(self):
        for args in ({"algorithm_id":DS+"rsa-sha1"},{"reference":"https://evil.example/"}):
            with self.assertRaises(VerificationError):self.verify(fixture(self.key,self.cert,**args))
    def test_signed_wrong_document(self):
        with self.assertRaisesRegex(VerificationError,"document_mismatch"):self.verify(fixture(self.key,self.cert,document="other"))
    def test_signed_wrong_recipient(self):
        with self.assertRaisesRegex(VerificationError,"participant_mismatch"):self.verify(fixture(self.key,self.cert,participant="18683136487"))
    def test_signed_wrong_extension(self):
        with self.assertRaisesRegex(VerificationError,"participant_oib_mismatch"):self.verify(fixture(self.key,self.cert,extension_id="18683136487"))
    def test_no_production_or_dtd(self):
        with self.assertRaisesRegex(VerificationError,"demo_only"): self.verify(environment="prod")
        with self.assertRaises(VerificationError):self.verify(b'<!DOCTYPE x [<!ENTITY z SYSTEM "file:///etc/passwd">]><x>&z;</x>')
    def test_duplicate_signature(self):
        tree=E.fromstring(fixture(self.key,self.cert));tree.append(deepcopy(tree.find(q(DS,"Signature"))))
        with self.assertRaises(VerificationError):self.verify(E.tostring(tree))
if __name__=="__main__":unittest.main()
