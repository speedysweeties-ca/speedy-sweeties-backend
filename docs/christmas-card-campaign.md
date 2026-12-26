# Christmas card campaign 2026 — driver backend

Driver reminders and confirmations: Dec 1, 2026 00:00 to Dec 26, 2026 00:00 America/Toronto, exclusive end.
The owner ended reminders after Christmas Day. The staff report retains its original December 1–January 1 window.
Every authenticated driver may check and record card state for their own assigned orders.
All drivers share the customer/campaign record, including matches by normalized phone.
No customer endpoint, order item, receipt, or lifecycle change. Staff reporting was added December 14 (below).
Android and iOS must also be updated to remove their former Rob-only UI restriction.
Older apps continue to work, but their Christmas card prompts remain restricted.
The December 10 all-driver access change required no schema migration. The December 14 attribution extension uses an additive migration below; no new database, environment setting or paid service is required.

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

The additive table stores linked IDs, campaign year, boolean, timestamp and driver attribution snapshots.
Both foreign keys cascade on deletion. The existing privacy advisory lock
serializes identity changes and card decisions; a partial unique index is
additional protection. No copied phone/address or customer name is retained.
Records remain after expiry, subject to normal customer/order deletion.
Backend does not reactivate automatically in subsequent years.

Help re-review: order lifecycle/receipts article, "Can I retry Delivered?"
and "Does a card confirmation change the delivery or receipt?" Existing
dispatcher instructions remain unchanged. No dispatcher UI work required.

CI includes a dedicated disposable PostgreSQL migration/concurrent-confirmation/cascade test and the normal backend/dispatcher regression suites. No production test orders are needed.

## December 14 — driver attribution and staff report

An additive migration snapshots the authenticated driver's ID and name on each
new Yes/No confirmation. Retries preserve the first actor and date. Existing
records are attributed from their linked order's assigned driver, marked
ORDER_ASSIGNMENT rather than AUTHENTICATED_DRIVER. No old response or date is
changed. A legacy decision saved by an older API instance during rollout can still
show historical attribution from its order in the report. Snapshots survive a staff rename/deletion; customer/order deletion still
cascades. Old driver clients send the same request body and need no update for
attribution. Never infer a Yes from delivery alone.

Administrators and dispatchers open Show more > Christmas Cards. The private,
no-store GET /api/v1/christmas-cards/report supports status ALL/GIVEN/NOT_RECORDED,
search (up to 100 characters) and page (50 rows). It reads a consistent snapshot
on demand; it adds no polling, paid service, or background task. It covers orders
placed from December 1 Toronto midnight until now, capped at the campaign end.
All order statuses count, with delivered/cancelled subtotals; erased and protected
synthetic reviewer orders are excluded. Repeat customer profiles sharing a phone
are grouped; unlinked orders remain visible. The latest order supplies the shown
name/address. A Yes on any matching customer/phone supplies card date, driver and
order number. No card recorded means there is no saved Yes. Search/filter totals
remain campaign-wide. Records stay readable after campaign expiry.

Deploy the backend migration/API first, then the dispatcher from the same reviewed
revision. No environment, mobile binary or dependency change is needed. Code
rollback can leave the additive columns in place; do not drop data. A backend
rollback stops new actor capture until restored, so note that time window.

Help guides: navigation, order-lifecycle, christmas-cards. Example questions: “Who has not received a card
since December 1?” “Which driver gave this customer a card?” Follow-up: “Does No
card recorded mean the driver answered No?” Staff UI remains read-only.


## December 26 — end driver reminders

The backend now returns HTTP 200 with `success: true, status: INACTIVE` for
card checks from December 26 midnight Toronto onward. Existing Android and iOS
clients suppress the delivery reminder and Yes/No question on that response.
New card writes return HTTP 403/INACTIVE before any card transaction. Previously
recorded cards, driver attribution and the staff report remain intact; the report
keeps its original full-December window. No mobile build, schema migration,
environment setting, dependency or paid resource change is needed.

The locally date-gated Check Christmas card history button can remain until
January 1 in existing apps; it cannot create a new confirmation. An already-open
reminder may remain until the screen is refreshed or the app is reopened. Network
failures can still show the existing card-check recovery UI. The backend cannot
remove local controls from an installed app.

Help guides reviewed: order-lifecycle and christmas-cards. Example questions:
“Why did Christmas card reminders stop?” and “Can I still see who received a card?”
