# Direct UJP integration — development prototype

This is not a production e-invoice exchange. The existing app continues to support structured drafts in every subscription plan. Do not send drafts, remove draft markings, or mark messages delivered from a simulated response.

Official reference: https://www.gov.si/zbirke/storitve/posiljanje-eracunov/
B2B interface: https://www.gov.si/assets/organi-v-sestavi/UJP/datoteke/storitve/e-racuni/UJPeracun-B2B-Interface.pdf

The isolated workflow models validation, immutable packet identity, submission and confirmation as separate operations. A network failure remains unresolved pending reconciliation. Warnings require review. `submitted` is not proof of receipt.

Before integration:
- Obtain UJP provider onboarding approval, test URL, current WSDL/XSD, appropriate certificate and password, and routing/authorization requirements. Never reuse fiscal confirmation credentials without official authorization.
- Implement secure SOAP transport on a restricted backend with mutual TLS, timeouts, redacted logs and hardened XML parsing.
- Validate issued UBL/e-SLOG plus official envelope against normative XSD and applicable business rules. Implement durable immutable issued invoice numbers and complete tax checks; current draft export is not an issued document.
- Enforce per-tenant authorization for sender and recipient identifiers; implement a real durable atomic store with immutable archive and audited state transitions. Persist provider IDs, reconcile unknown outcomes, never automatically retry an ambiguous submission. Add delivery status polling, inbound document retrieval and acknowledgement after durable storage, with tenant isolation.
- Synchronize issued and received documents to accounting only once through stable document IDs. Support all START, PRO and GASTRO plans without a separate pay-per-invoice surcharge.
- Run end-to-end conformance tests in UJP test environment; obtain written production approval before enabling live exchange.
- Private B2B exchange and PEPPOL access have separate interoperability/authorization requirements. UJP integration alone is not universal B2B coverage.

Run the six local mock transport tests with `node --test ujp-workflow.test.cjs`. They do not prove compatibility with the actual UJP server. No endpoint or credentials are provided or guessed.
