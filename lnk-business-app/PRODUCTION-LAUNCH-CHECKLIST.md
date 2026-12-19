# LNK BUSINESS — controlled production launch (2026-12-19)

**Do not enable live purchases yet.** The Vercel free plan hit its daily deployment quota; latest verified build is older than this branch. Non-commercial Hobby hosting is not approved for a paid SaaS launch. Do not incur an upgrade or extra charges without the agreed arrangement.

## Verified
- Dedicated production database `flmjhgpofacfdetfvopr`; no customer tenants at QA time. Cross-tenant controls verified, transactions rolled back.
- DB requires a mapped live Stripe subscription in active/trialing status for workspace writes. Self-generated trial records only establish eligibility, not entitlement. Synthetic tests cover unpaid, verified trial, cross-tenant and canceled state.
- Test Stripe account LNK DIGITAL: LNK50 50% once, limited to START/PRO/GASTRO. 14-day test subscription with test card produced initial invoice of EUR 0. Next-invoice preview used the discount; recurring preview did not. Synthetic subscription canceled. Inclusive Stripe preview confirms SI standard-rated VAT and first-month totals 12.49/22.99/29.99 EUR. No live payment.
- Resend sender domain lnkdigital.com verified; internal test email from billing@lnkdigital.com delivered. Vercel production sender configured, separately scoped API key not yet installed.
- UBL and UPNQR sample modules are synthetic only. 7 automated tests passed, including 9 combinations of amount/VAT ensuring UBL payable total matches QR. Printable draft test PDF is ready in compliance.html; no visual or bank-app proof yet.

## Mandatory gates before real checkout
1. Confirm production hosting supports commercial usage, deploy exact branch, verify release rather than promote outdated preview; confirm readiness and legal/pricing pages.
2. Login to correct Supabase production project; configure exact auth site/redirect URL https://app.lnkbusiness.eu/onboarding-live.html, verified SMTP, confirm email signup/reset end-to-end.
3. On live LNK DIGITAL Stripe account, create coupon ID LNK50 with percent_off 50, duration once, metadata app=lnk_business and interval=month; restrict to the exact three live products of the approved price catalog. The app applies it only to eligible first monthly subscriptions. Annual plans excluded. Verify inclusive amounts and active SI VAT registration and actual taxability. Stripe Tax does not collect where no registration applies.
4. Production webhook is configured but disabled, and the signing secret appeared in a technical diagnostic. Rotate before use, securely save replacement in Vercel, include customer.subscription.trial_will_end along with existing lifecycle/checkout/invoice events. Review dispute/refund/fraud handling, replay and mapping. Do not expose credentials in chat.
5. Configure a separate restricted live Resend sending-only key for lnkdigital.com via secure secret entry. Set LNK_LIVE_RESEND_KEY and LNK_LIVE_RESEND_FROM, validate delivery and idempotent retry; only after confirming complete setup set LNK_LIVE_TRIAL_REMINDER_ENABLED=true. Verify notification on Stripe trial-will-end event three days before charge. Verify portal cancellation before trial expires and invoice/history access. Current portal config not verified for this service.
6. Confirm receipt/legally required subscription invoice email settings, audit Stripe invoice data and Slovenian fiscalization obligations; do not represent Stripe receipts or UBL drafts as completed fiscalized invoices. Confirm each customer issuer's tax/business identifiers and verified IBAN; validate UPNQR with a bank app; certify e-invoice schema, choose provider and verify transmission, rejection, archival and issuance. Never reuse LNK DIGITAL private fiscal certificates for other businesses.
7. Only when gates pass, use the existing production flags and sensitive environment variables to enable. Check signed webhook, positive and negative payment flows, cancellation, refund, tax, email, and access isolation. If any gate fails, maintain billing disabled. Provide accurate status, no claim of perfect zero-bug launch.

## Regression commands
`node stripe-live-server.test.cjs`
`node --test si-ubl-draft.test.mjs upn-qr.test.mjs invoice-print-consistency.test.mjs`

All external payment/delivery QA must use synthetic test customers; no actual charges or real invoice issuance before gate approval. No unrelated KTC/music/database changes.
