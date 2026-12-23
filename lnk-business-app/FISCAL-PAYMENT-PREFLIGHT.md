# Fiscal payment preflight (not production issuance)

The new stripe-fiscal-evidence.cjs module is read-only and must not be called from the browser. It is a candidate-evidence gate, not a tax determination or an issued invoice. It resolves actual Stripe invoice payments and charges, not checkout preferences or aggregated payouts. Only fully reconciled EUR card charges qualify for automated candidate review; other methods, mixed allocations, refunds and disputes go to review. A zero-value trial is not proof of payment.

## Before enabling production

- Resolve the actual working location and premises registration with the competent authority. Adopt the internal act and verify a successful signed FURS premises response; an echo is not a registration.
- Confirm the merchant's tax treatment and issue-date rules, including VAT and cross-border cases. Check Stripe Tax registration/configuration separately. Do not change tax or billing flags in preview.
- Resolve ownership server-side from the authenticated billing account mapping, never client data. Verify the signed Stripe webhook and retrieve current invoice/payment/charge evidence using a restricted, server-only key.
- Store the invoice-level idempotency key in a durable, service-only database outbox with a unique constraint, store the immutable invoice payload and evidence hash. The same invoice and hash replay is a no-op. A changed hash requires review, not overwrite. The key is not itself a durable duplicate prevention guarantee.
- Reserve a fiscal sequence transactionally. Persist original signed request metadata and reconcile ambiguous responses rather than blind resubmission. Track fiscal EOR/ZOI and corrected invoices; never overwrite an issued invoice.
- Test partial receipts, refunds, credits, failed payments and payment instruments separately before general checkout.
- Verify the UJP test account, official validation, mapped transport, durable archive and successful test exchange before contracting or enabling production UJP.
- No credentials, real customer data, or private premises identifiers belong in the repository.

## Verification

Run node --test stripe-fiscal-evidence.test.cjs. The mocked preflight currently has 20 checks. No live Stripe/FURS calls or database migrations are performed by these tests.

The existing production webhook is intentionally unchanged until a durable outbox, legal configuration, verified authorization and production end-to-end acceptance are available.
