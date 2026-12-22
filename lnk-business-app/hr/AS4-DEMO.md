# Croatia AS4 — offline SBDH and delivery workflow
Source: https://porezna.gov.hr/fiskalizacija/api/dokumenti/140 (sections 5.9–5.10, annexes 1/2).
This is a non-networking DEMO component, never an AS4 access point. It wraps a
marked HR UBL draft in an integral SBDH envelope and binds participant
identifiers to the actual draft. The process identifier is taken from the
annex 1/2 examples; section 5.6 lists a different value, requiring confirmation
during real interoperability tests. No XSD conformance is claimed for this
minimal SBDH subset.

The isolated SQLite ledger stores metadata, hashes and audit events, not full
invoices or signatures. It prevents duplicate demo invoice IDs and message IDs
per tenant and direction, uses atomic state transitions, and preserves uncertain
outcomes across restart. A receipt is SIMULATED only; never proof of delivery.
The caller must authenticate tenant access before any future exposure as an API.
No live receipts, AS4 SOAP/MIME exchange, WS-Security, official validation,
certification, signing, production database or actual accounting import are
implemented here. Use synthetic data only. Do not send the envelope.

Test locally:
    python -m unittest -v test_hr_as4_demo.py test_hr_mps_verify.py

Remaining integration: install and configure a conformant self-hosted AS4 engine
(e.g. Domibus), official DEMO access-point credentials and validation, certificate
trust/revocation, verified receipt parsing, official interoperability tests and
tenant-authorized durable production outbox/inbox. Keep HR production disabled.
