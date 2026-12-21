"""Offline DEMO verifier for the constrained MPS annex-2 RSA-SHA256 profile.
Not a general XMLDSig/XAdES verifier. Not connected to a live sender.
Porezna MPS v1.3: https://porezna.gov.hr/fiskalizacija/api/dokumenti/141
Section 4.2.1 mentions SHA-1, annex 2 uses SHA-256. Fail closed on SHA-1.
Pins must be obtained independently and scoped to the DEMO MPS origin;
this module does not perform PKI path, revocation, EV or XAdES policy validation.
"""
import base64
import hashlib
import hmac
import re
from copy import deepcopy
from datetime import datetime, timezone
from urllib.parse import urlsplit
from lxml import etree
from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

SMP = "http://docs.oasis-open.org/bdxr/ns/SMP/2016/05"
DS = "http://www.w3.org/2000/09/xmldsig#"
EXT = "http://porezna-uprava.hr/mps/extension"
C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"
RSA256 = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"
SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256"
DOCUMENT = ("urn:oasis:names:specification:ubl:schema:xsd:Invoice-2::Invoice"
            "##urn:cen.eu:en16931:2017#compliant#urn:mfin.gov.hr:cius-2025:1.0"
            "#conformant#urn:mfin.gov.hr:ext-2025:1.0::2.1")
MAX_BYTES = 256 * 1024

class VerificationError(ValueError):
    pass

def require(condition, code):
    if not condition:
        raise VerificationError(code)

def q(ns, name):
    return f"{{{ns}}}{name}"

def child(node, ns, name):
    found = node.findall(q(ns, name))
    require(len(found) == 1, "missing_or_duplicate_" + name)
    return found[0]

def leaf(node):
    require(len(node) == 0 and bool(node.text), "invalid_leaf")
    return node.text.strip()

def exact(node, tags):
    require([x.tag for x in node] == tags, "unsupported_xml_structure")

def algorithm(node, value):
    require(dict(node.attrib) == {"Algorithm": value} and len(node) == 0, "unsupported_algorithm")

def b64(node):
    try:
        return base64.b64decode(re.sub(r"\s+", "", leaf(node)), validate=True)
    except ValueError:
        raise VerificationError("invalid_base64") from None

def canonical(node):
    return etree.tostring(node, method="c14n", exclusive=False, with_comments=False)

def without_signature(root):
    clone = deepcopy(root)
    sig = child(clone, DS, "Signature")
    tail = sig.tail or ""
    previous = sig.getprevious()
    if previous is None:
        clone.text = (clone.text or "") + tail
    else:
        previous.tail = (previous.tail or "") + tail
    clone.remove(sig)
    return clone

def certificate(node, now):
    try:
        cert = x509.load_der_x509_certificate(b64(node))
    except ValueError:
        raise VerificationError("invalid_certificate") from None
    require(cert.not_valid_before_utc <= now <= cert.not_valid_after_utc, "certificate_outside_validity")
    return cert

def oib(value):
    require(isinstance(value, str) and re.fullmatch(r"[0-9]{11}", value), "invalid_oib")
    acc = 10
    for d in value[:10]:
        acc = (acc + int(d)) % 10 or 10
        acc = 2 * acc % 11
    require((11 - acc) % 10 == int(value[-1]), "invalid_oib")
    return value

def verify_demo(xml, *, expected_oib, trusted_signer_pins, environment, now=None):
    """Return a signed-metadata observation, never transmission authorization."""
    require(environment == "demo", "demo_only")
    expected = oib(expected_oib)
    require(isinstance(trusted_signer_pins, (list, tuple, set)) and
            bool(trusted_signer_pins) and all(isinstance(p, str) and
            re.fullmatch(r"[0-9a-f]{64}", p) for p in trusted_signer_pins), "missing_trusted_pins")
    now = now or datetime.now(timezone.utc)
    require(isinstance(now, datetime) and now.tzinfo is not None, "invalid_clock")
    require(isinstance(xml, bytes) and 0 < len(xml) <= MAX_BYTES, "invalid_xml_size")
    try:
        xml.decode("utf-8", errors="strict")
        parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False,
                                 huge_tree=False, recover=False, remove_blank_text=False)
        root = etree.fromstring(xml, parser)
    except (UnicodeError, etree.XMLSyntaxError):
        raise VerificationError("invalid_xml") from None
    require(not root.getroottree().docinfo.doctype and
            root.getroottree().docinfo.encoding.upper() == "UTF-8" and
            root.getprevious() is None and root.getnext() is None and
            all(isinstance(x.tag, str) for x in root.iter()), "unsupported_xml_construct")
    require(root.tag == q(SMP, "SignedServiceMetadata"), "unexpected_root")
    exact(root, [q(SMP, "ServiceMetadata"), q(DS, "Signature")])
    require(len(root.findall(".//" + q(DS, "Signature"))) == 1, "multiple_signatures")
    sig = child(root, DS, "Signature")
    exact(sig, [q(DS, "SignedInfo"), q(DS, "SignatureValue"), q(DS, "KeyInfo")])
    info = child(sig, DS, "SignedInfo")
    exact(info, [q(DS, "CanonicalizationMethod"), q(DS, "SignatureMethod"), q(DS, "Reference")])
    algorithm(child(info, DS, "CanonicalizationMethod"), C14N)
    algorithm(child(info, DS, "SignatureMethod"), RSA256)
    ref = child(info, DS, "Reference")
    require(dict(ref.attrib) == {"URI": ""}, "unsupported_reference")
    exact(ref, [q(DS, "Transforms"), q(DS, "DigestMethod"), q(DS, "DigestValue")])
    transforms = child(ref, DS, "Transforms")
    exact(transforms, [q(DS, "Transform")])
    algorithm(child(transforms, DS, "Transform"), DS + "enveloped-signature")
    algorithm(child(ref, DS, "DigestMethod"), SHA256)
    keyinfo = child(sig, DS, "KeyInfo")
    exact(keyinfo, [q(DS, "X509Data")])
    data = child(keyinfo, DS, "X509Data")
    require([x.tag for x in data] in ([q(DS, "X509Certificate")],
            [q(DS, "X509SubjectName"), q(DS, "X509Certificate")]), "unsupported_key_info")
    cert = certificate(child(data, DS, "X509Certificate"), now)
    fingerprint = cert.fingerprint(hashes.SHA256()).hex()
    require(any(hmac.compare_digest(fingerprint, pin) for pin in trusted_signer_pins), "unknown_signer")
    key = cert.public_key()
    require(isinstance(key, rsa.RSAPublicKey) and key.key_size >= 2048, "weak_signing_key")
    try:
        usage = cert.extensions.get_extension_for_class(x509.KeyUsage).value
        require(usage.digital_signature, "invalid_key_usage")
    except x509.ExtensionNotFound:
        pass
    require(hmac.compare_digest(hashlib.sha256(canonical(without_signature(root))).digest(),
                                b64(child(ref, DS, "DigestValue"))), "digest_mismatch")
    try:
        key.verify(b64(child(sig, DS, "SignatureValue")), canonical(info), padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature:
        raise VerificationError("signature_mismatch") from None
    metadata = child(root, SMP, "ServiceMetadata")
    exact(metadata, [q(SMP, "ServiceInformation")])
    service = child(metadata, SMP, "ServiceInformation")
    p = child(service, SMP, "ParticipantIdentifier")
    require(p.get("scheme") == "iso6523-actorid-upis" and leaf(p) == "9934:" + expected, "participant_mismatch")
    d = child(service, SMP, "DocumentIdentifier")
    require(d.get("scheme") == "busdox-docid-qns" and leaf(d) == DOCUMENT, "document_mismatch")
    extension = child(service, SMP, "Extension")
    require(leaf(child(extension, SMP, "ExtensionID")) == "eRacunParticipantData", "extension_mismatch")
    hr = child(extension, EXT, "HRMPS")
    require(oib(leaf(child(hr, EXT, "ParticipantOIB"))) == expected, "participant_oib_mismatch")
    access = oib(leaf(child(hr, EXT, "AccessPointOIB")))
    # Never select an endpoint in this verifier; validity & AS4 certificate trust are separate.
    return {"state": "demo_pinned_signature_verified", "environment": "demo",
            "participant": "9934:" + expected, "accessPointOib": access, "signerFingerprint": fingerprint,
            "signatureVerified": True, "pkiTrustVerified": False, "submissionAllowed": False}
