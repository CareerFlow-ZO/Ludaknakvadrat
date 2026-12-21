# Croatia MPS — signature verification (DEMO)
This offline diagnostic is not exposed as an API or used to authorize delivery.
It implements a deliberately narrow annex-2 XMLDSig profile for a complete signed
metadata document, with a preconfigured SHA-256 signer certificate fingerprint.
Use a trusted fingerprint obtained separately for the specific demo MPS origin;
do not trust a fingerprint copied from the downloaded XML.

The official MPS 1.3 specification (08 Oct 2025) uses SHA-1 in section 4.2.1
but the appendix shows RSA-SHA256 with SHA-256 digest. The diagnostic only
accepts the latter and rejects SHA-1 until the actual supported profile is
confirmed. It does not claim general XAdES, PKI chain, revocation, EV TLS,
endpoint selection, or AS4 compatibility. No production authorization is returned.

Run in an isolated Python environment:
    python -m pip install -r requirements-mps-verify.txt
    python -m unittest -v test_hr_mps_verify.py

Tests generate synthetic certificate/key pairs in memory. No real certificates,
credentials, company records, or network calls are required.
Source: https://porezna.gov.hr/fiskalizacija/api/dokumenti/141
