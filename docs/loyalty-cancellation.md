# Restore redeemed loyalty rewards on cancellation

An Android/iOS order that consumes an earned free delivery now records an
OrderLoyaltyRedemption in the same transaction as the order and reward debit.
Staff cancellation restores that reward to its original customer in the same
transaction as the CANCELLED status. A failure rolls both changes back. The
conditional status update holds the order lock; the existing customer lock
serializes the refund with earning/redemption. A conditional refundedAt claim
prevents repeat credit. No delivery progress is earned or reset by a refund.

The original customer is recorded separately because staff can edit order contact
details. Customer erasure sets this link to null and never recreates a profile.
Order deletion cascades its redemption record. No new contact information is
stored. Eligibility remains limited to customer Android/iOS orders.

## Rollout

- Backend and additive database migration only; no mobile, website or dispatcher
  bundle update, paid service or new environment variable is needed.
- Apply `20261227160000_order_loyalty_redemption` before starting the new backend.
  Existing Render pre-deploy migration handling can do this on an approved release.
- Orders created by the updated backend are covered. Older orders have no reliable
  per-order redemption ownership; do not backfill from editable notes or infer it
  from a zero delivery charge. Previously lost rewards need a separate reviewed
  reconciliation. This release does not change historical balances automatically.
- Do not roll back to code that cancels orders without consulting this ledger:
  new redemptions could again be lost. Prefer a forward fix; keep the additive
  table and its data. Neither deployment nor historical corrections are authorized
  just by preparing this change.

## Verification and help

Unit tests cover exactly-once restoration, terminal/nonterminal refusal, unknown
history, erased ownership and month preservation. The dedicated guarded PostgreSQL
suite exercises the actual migration, actual Android/iOS creation and cancellation
controllers, all cancellable stages, role restrictions, rollback failures, customer
changes, concurrent cancellations, new redemption races and completion races.
The CI database must be loopback-only `speedy_loyalty_cancellation_synthetic` with
NODE_ENV=test and CHECK_LOYALTY_CANCELLATION_DATABASE=yes.

Help guide reviewed: `cancel-order`. Example questions: “Does cancelling return
the free delivery?” and “Why does an older cancelled order need owner review?”
Cancellation confirmation, status-transition restrictions and payment-refund
policy remain unchanged. Returned loyalty balances appear through existing APIs
on the app's next successful refresh; no new push or app update is required.
