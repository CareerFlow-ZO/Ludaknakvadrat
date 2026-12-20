"""FURS 3.2 premises preparation and offline JWS verification.
No HTTP access or live registration is implemented in this module.
"""
import base64
import datetime as dt
import json
import re
import uuid
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import pkcs12


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError("Invalid JWS base64url")
    data = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    if b64(data) != value:
        raise ValueError("Noncanonical JWS base64url")
    return data


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def unique_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("Duplicate JSON key")
        obj[key] = value
    return obj


def decode(raw):
    return json.loads(raw, object_pairs_hook=unique_object)


def text_field(value, regex):
    if not isinstance(value, str) or re.fullmatch(regex, value) is None:
        raise ValueError("Invalid text field")
    return value


def int_field(value, maximum):
    if type(value) is not int or not 1 <= value <= maximum:
        raise ValueError("Invalid property number")
    return value


def tax(value):
    return int(text_field(str(value), r"[1-9][0-9]{7}"))


def build_premise(*, tax_number, supplier_tax, code, cadastral, building, section,
                  street, house, community, city, postcode, valid_from, now=None):
    if not isinstance(valid_from, dt.date) or isinstance(valid_from, dt.datetime):
        raise ValueError("Explicit effective date required")
    now = now or dt.datetime.now(dt.timezone.utc)
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("Timezone-aware timestamp required")
    return {"BusinessPremiseRequest": {
        "Header": {"MessageID": str(uuid.uuid4()),
                   "DateTime": now.astimezone(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")},
        "BusinessPremise": {
            "TaxNumber": tax(tax_number),
            "BusinessPremiseID": text_field(code, r"[a-zA-Z0-9]{1,20}"),
            "BPIdentifier": {"RealEstateBP": {
                "PropertyID": {
                    "CadastralNumber": int_field(cadastral, 9999),
                    "BuildingNumber": int_field(building, 99999),
                    "BuildingSectionNumber": int_field(section, 9999)},
                "Address": {"Street": text_field(street, r"[^\x00-\x1f]{1,100}"),
                            "HouseNumber": text_field(house, r"[0-9]{1,10}"),
                            "Community": text_field(community, r"[^\x00-\x1f]{1,100}"),
                            "City": text_field(city, r"[^\x00-\x1f]{1,40}"),
                            "PostalCode": text_field(postcode, r"[0-9]{4}")}}},
            "ValidityDate": valid_from.isoformat(),
            "SoftwareSupplier": [{"TaxNumber": tax(supplier_tax)}]}}}


def sign_premise(request, p12_bytes, password_bytes):
    """Use only a local credential supplied by caller; never log key/token."""
    key, cert, _ = pkcs12.load_key_and_certificates(p12_bytes, password_bytes)
    if not isinstance(key, rsa.RSAPrivateKey) or key.key_size < 2048 or cert is None:
        raise ValueError("RSA client certificate required")
    now = dt.datetime.now(dt.timezone.utc)
    if not cert.not_valid_before_utc <= now <= cert.not_valid_after_utc:
        raise ValueError("Client certificate is not valid")
    header = {"alg": "RS256", "subject_name": cert.subject.rfc4514_string(),
              "issuer_name": cert.issuer.rfc4514_string(), "serial": cert.serial_number}
    unsigned = b64(encode(header)) + "." + b64(encode(request))
    signature = key.sign(unsigned.encode("ascii"), padding.PKCS1v15(), hashes.SHA256())
    return {"token": unsigned + "." + b64(signature)}


def verify_premise_response(response, message_id, trusted_signing_cert):
    """Require a separately obtained trusted FURS signing certificate, not a certificate supplied by the response alone."""
    token = response.get("token")
    if not isinstance(token, str) or len(token) > 65536:
        raise ValueError("Invalid token")
    h, p, s = token.split(".")
    header = decode(unb64(h))
    if header.get("alg") != "RS256":
        raise ValueError("Unsupported signature algorithm")
    if not isinstance(trusted_signing_cert, x509.Certificate):
        raise ValueError("Pinned signing certificate required")
    cert = trusted_signing_cert
    now = dt.datetime.now(dt.timezone.utc)
    if not cert.not_valid_before_utc <= now <= cert.not_valid_after_utc:
        raise ValueError("Signing certificate is not valid")
    if "x5c" in header:
        chain = header["x5c"]
        if not isinstance(chain, list) or not chain:
            raise ValueError("Invalid x5c")
        presented = x509.load_der_x509_certificate(base64.b64decode(chain[0], validate=True))
        if presented.fingerprint(hashes.SHA256()) != cert.fingerprint(hashes.SHA256()):
            raise ValueError("Signing certificate mismatch")
    key = cert.public_key()
    if not isinstance(key, rsa.RSAPublicKey) or key.key_size < 2048:
        raise ValueError("RSA signing certificate required")
    key.verify(unb64(s), (h + "." + p).encode("ascii"), padding.PKCS1v15(), hashes.SHA256())
    body = decode(unb64(p))
    result = body["BusinessPremiseResponse"]
    if result["Header"]["MessageID"] != message_id:
        raise ValueError("Unexpected response message identifier")
    dt.datetime.fromisoformat(result["Header"]["DateTime"].replace("Z", "+00:00"))
    if "Error" in result:
        return {"accepted": False, "error": result["Error"]}
    if set(result) != {"Header"}:
        raise ValueError("Unexpected response format")
    return {"accepted": True, "message_id": message_id}
