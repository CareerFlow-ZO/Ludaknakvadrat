# Fiscal payment review reservation — development only

The server-side Stripe evidence preflight now carries its verified live/test mode.
`stripe-fiscal-outbox.cjs` checks that mode, tenant mapping, amount, payment IDs,
charge IDs and hash before constructing the minimal review reservation payload.
The SQL in `PROPOSED-QUEUE.sql` is a **proposal**, not a migration or a production change.
It uses one unique invoice ID, preserves original evidence fields, and marks a replay
with conflicting evidence for manual review. No submission or issuance path exists.

## Before integration or rollout

1. Review current database schema and billing bridge RPC allowlist; test SQL on an
   isolated database with actual Supabase roles, concurrent replay, tenant mismatch,
   transaction rollback and conflict persistence. Never expose RPC to client roles.
2. Verify merchant tax and fiscal treatment, approved premise registration and the
   applicable signing certificate. A Stripe paid invoice is not an FURS confirmation.
3. Design the durable issuance ledger with immutable invoice content/numbering,
   merchant identity, separate transmission attempts, ambiguous timeout reconciliation,
   refund corrections and confirmed FURS identifiers. Do not retry blindly.
4. Test subscriptions and receipts in a Stripe sandbox with no live charges, including
   zero-value trials, failed/late payments, disputes, renewals, cancellation and tax IDs.
5. Do not reuse the Slovenian merchant fiscal path as Croatian customer e-invoice
   submission. Croatian drafts and certified transmission are separate release gates.

No fiscal approval, customer-facing feature activation, payment, tax submission, or
production database access is performed by this change.
