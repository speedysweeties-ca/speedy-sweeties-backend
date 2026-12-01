# Christmas card campaign 2026 — driver backend

Dec 1, 2026 00:00 to Jan 1, 2027 00:00 America/Toronto, exclusive end.
Only the verified Rob Driver ID may access an assigned order's card state.
No customer/dispatcher endpoint, order item, receipt, or lifecycle change.
No mobile app changes in this PR.

Driver-authenticated GET /api/v1/driver/orders/:id/christmas-card returns
status REMIND (active delivery), CONFIRM (delivered within campaign),
GIVEN (already distributed to customer/normalized phone), DECLINED
(this delivery answered no), INACTIVE or UNAVAILABLE. Check the state
again at handoff and after completion. POST the same path with JSON
{"given":true} or {"given":false} only after successful delivery.
Retries are idempotent. A no answer is final for that order, but a future
delivery can still get a card. If two active orders have stale reminders,
refresh before handoff; the server cannot prevent two physical handoffs
made before either is reported. GET and POST never change order completion.
No card status is inferred from a missing/failed response. Future apps should
allow retrying a failed confirmation without retrying the delivery.

The additive table stores only linked IDs, campaign year, boolean and timestamp.
Both foreign keys cascade on deletion. The existing privacy advisory lock
serializes identity changes and card decisions; a partial unique index is
additional protection. No copied phone/address or customer name is retained.
Records remain after expiry, subject to normal customer/order deletion.
Backend does not reactivate automatically in subsequent years.

Help re-review: order lifecycle/receipts article, "Can I retry Delivered?"
and "Does a card confirmation change the delivery or receipt?" Existing
dispatcher instructions remain unchanged. No dispatcher UI work required.

CI includes a dedicated disposable PostgreSQL migration/concurrent-confirmation/cascade test and the normal backend/dispatcher regression suites. No production test orders are needed.
