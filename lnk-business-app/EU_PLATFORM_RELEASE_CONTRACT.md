# LNK BUSINESS EU — release contract

Status: development only; do not apply to the shared production Supabase project before a backup and isolated tests.

## 14-day trial
- One verified account/tenant gets one trial. No payment card, no automatic charge. A second trial is not granted by re-registration or a browser clock change.
- Trial starts on explicit activation after email verification, with a server UTC timestamp. Ends 14 × 24 hours later. Display remaining days, expiry, and an optional upgrade action.
- Expiry: retain existing records; allow export, account management and subscription upgrade. Deny new paid-feature writes server-side. No destructive deletion or auto-enrollment.
- Subscription must be verified server-side by signed Stripe webhook; trial is not proof of payment. Do not alter existing subscriptions or enable live checkout until release checks pass.
- Use membership-based tenant authorization, not a user-supplied tenant ID or editable auth metadata. Company membership must cover every private read/write, storage attachment, invoice number sequence and integration. No sharing by default. Explicit accountant grants read-only by default.

## Product rollout
1. Slovenia and Croatia: CRM, offers, invoices, client portal, documents, projects/tasks, calendar, basic bookkeeping, bank reconciliation, VAT and audit log.
2. Per-country compliance adapters: invoicing/e-invoicing, fiscalization, filing and retention, payroll/employment, local language and tax rules. Do not declare regulatory compliance before documented country-specific validation.
3. Inventory and POS, purchasing, cash register, assets, expense receipts, HR/time/leave, payroll, recurring billing, integrations, analytics, AI assistant with explicit approval for consequential actions.
4. Add Germany, Austria and other EU jurisdictions in validated waves; country settings and deadlines must be independently reviewed and versioned.

## User experience
Country and company type → company details → choose modules → optional invite/accountant → workspace. Progressive disclosure, no mandatory payment card, quick templates and accessible mobile UI.

## Release gate
- Existing Business and Accounting databases preserved; backups and rollback verified.
- Two real synthetic test tenants: positive own reads, negative cross-company reads/writes, storage and API/RPC authorization, invitation/revocation and role changes.
- Auth verification/reset for exact domains, private admin MFA/role enforcement, signed integrations and rate limits.
- Preview regression suite, browser/device QA, HTTPS for all active domains, no production promotion while checks fail.
- Verify merchant account, tax, legal terms, privacy/DPA, cancellation and webhook idempotency before enabling paid billing.

EU references: https://taxation-customs.ec.europa.eu/taxation/vat/vat-digital-age-vida_en ; https://europa.eu/youreurope/business/finance-and-tax/making-receiving-payments/einvoicing/index_en.htm
