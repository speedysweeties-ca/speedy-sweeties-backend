# Dispatcher review of possible repeat orders

Owner-approved precaution, December 27, 2026. This is not evidence that customers
have experienced duplicate deliveries.

## Behaviour

The existing public-order duplicate blocker remains exactly **60 seconds** in
the verified source. Its rejection/expiry behaviour is unchanged. After it
expires, an identical submission matching a still-active order creates a new
order with its own number and tracking token, but saves a review hold and puts
`POSSIBLE DUPLICATE of order #...` first in its Additional Notes.

In Live Orders, compare the referenced order and confirm with the customer whether
they intended another delivery. For a real second order, select an online driver
and click **Assign to Driver**. Successful staff assignment clears the hold and
replaces the warning with a review record. For an accidental repeat, use **Cancel
Order** and the existing confirmation. A warning is not proof of a mistake.

The saved hold prevents automatic dispatch, including repeated attempts and the
locked assignment transaction. Editing notes, unassigning, failed assignment,
restarting the server, toggling Auto Dispatch or closing the earlier order cannot
release it. The normal staff assignment and cancellation permissions remain in
force. No new button, mobile build, paid API or notification service is needed.
Existing order notes can also be visible to the customer; this warning is not a
private staff-only field.

## Matching and limits

The backend reuses the existing normalized submission comparison: customer name,
phone/email, full address/access fields, payment, notes and ordered item details.
Only PLACED, DISPATCHED, ACCEPTED and OUT_FOR_DELIVERY matches qualify. A changed
submission can remain a normal new order; this is a conservative precaution, not
a guarantee of detecting every accidental repeat. Order-source differences do
not change the comparison. Staff manual orders and protected synthetic reviewer
orders keep their existing workflows. Public input cannot set or clear the hold.

The existing shared order/privacy transaction lock serializes lookup and creation
across backend processes. Once staff edit an order its original submission
fingerprint is cleared because it may no longer describe the order. An existing
review hold survives that edit. Closing the original order concurrently may leave
a conservative warning for staff to resolve.

Existing orders have no stored submission fingerprint and are not retroactively
matched. The precaution applies to matching submissions recorded after rollout.
Privacy erasure clears the fingerprint, hold and referenced number.

## Preservation and release

Development base: `71ccd89089d683577a04d4b32b07907bd072b938`. This includes the
approved cancellation loyalty refund (PR191, merge
`4f7a47c5f375dc6d61578405f85a862051b2dad9`) and owner preservation instructions.
The verified live API at preparation was
`28cdda6821c7faf3f9094a4f9a3fd3d09a442128`; it does not yet include PR191.

The existing 60-second middleware, account-free loyalty retrieval, hours fallback,
receipt rules, welcome flyers, Christmas-card shutdown, driver-priority rules and
mobile/website source are preserved. Cancelling a held order still restores its
recorded redeemed reward exactly once using PR191's transaction.

The additive migration `20261227190000_duplicate_order_review` adds three columns
and one index. Deployment from the recorded live revision also applies the earlier
PR191 loyalty migration. Use the existing reviewed build/migrate/start release
procedure; do not treat a PR or merge as a deployment. Existing rows remain
unheld. Rolling back to code without this feature removes the enforcement of
saved holds, so review/cancel all held orders before such a rollback. Retain the
schema and original duplicate-review records; do not drop columns to roll back.

## Verification

Unit tests cover shared matching, warning preservation, resolved notes, automatic
dispatch early exclusion and a hold observed again under the assignment lock.
Existing receipt/address/catalog mocks distinguish the new matching SELECT from
the existing edit FOR UPDATE query; their locking assertions remain intact.

An isolated PostgreSQL CI test applies the actual additive migration and exercises
the existing short guard, all three customer sources, nonmatches, concurrency,
manual/historical exemptions, forged fields, edits, cancellation/loyalty recovery,
and successful versus failed/manual/unassignment resolution. Privacy database
tests verify erasure of the new fields. No live customer order is used for testing.

Help guides reviewed: edit-order, driver-assignment, auto-dispatch, order-lifecycle,
cancel-order. Example questions: “Why was this possible duplicate not assigned?”,
“How do I approve a real second order?”, “Does editing the warning release it?”
and “Does cancelling this order return its free-delivery reward?”
