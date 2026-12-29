# Driver scheduling

Owner scope, December 28, 2026: driver shifts only; administrators edit schedules
and decide time off, dispatchers view schedules, and drivers use their own app to
view their shifts and request time off.

## Behavior and API

- Scheduling is in the main navigation row. Monday-to-Sunday calendar; all
  dates/times use America/Toronto regardless of the browser's time zone.
- Admins click a driver's day box marked + Add hours to open a shift draft with
  that driver/date selected, then enter hours and Save shift. Empty areas of the
  box and the keyboard-focusable button are the same action. Existing shift
  Edit/Cancel controls stay separate. Past days, inactive drivers and approved
  absences do not offer new shifts from a box; dispatchers remain view-only.
- Previous month, Next month and the Month picker open the week containing the
  selected month's first day. Week controls remain available. A shift draft or
  save disables date navigation and other day boxes until saved or discarded.
- New shift drafts from Add shift or a day box default the end to regular close:
  21:00 Monday–Saturday and 18:00 Sunday on the selected Guelph calendar date.
  These hours were verified against the saved business-hours response on
  December 28, 2026. The end is editable for holiday hours or an earlier finish;
  existing shifts retain their saved ends. Changing the draft date does not
  overwrite its end: review both fields before saving. No hours lookup or
  additional Google request is made when creating a draft.
- Administrators add/edit/cancel shifts for active drivers. Shift notes are visible
  to the assigned driver. Overlapping shifts, invalid local clocks at DST changes,
  and shifts during approved time off are rejected. Shifts may cross midnight,
  must be positive, and cannot exceed 24 hours.
- Requests use inclusive, whole-day dates, today or later, at most 366 days.
  Drivers submit an optional note and see their requests and review notes. They
  can withdraw only their own pending request. A repeated submission with the
  same request ID and same payload returns the saved request.
- Administrators approve/decline pending requests with an optional response.
  Existing conflicting shifts must be moved/cancelled before approval. Revoke
  approval cancels approved time off and does not restore cancelled shifts.
- Dispatchers see shifts and approved absences only; private request reasons and
  review notes are omitted from their API response. Drivers cannot select another
  driver ID. All scheduling responses are no-store.
- A per-driver User row lock serializes shift/time-off changes, including approval
  versus shift-creation races. Versions reject stale edits/decisions. Read views
  use a repeatable-read snapshot. Cancellation retains the row and actor/time.
- Scheduling does not alter presence, auto-dispatch, orders, receipts, tracking,
  customer apps or notification delivery. It sends no SMS/email/push.

Staff API: `GET /driver-scheduling?startDate=&endDate=`, `POST /shifts`,
`PUT /shifts/:id`, `POST /shifts/:id/cancel`, `POST /requests/:id/decision`,
`POST /requests/:id/revoke` beneath `/driver-scheduling`.

Driver API: `GET /driver/schedule?startDate=&endDate=`,
`POST /driver/time-off-requests`, `POST /driver/time-off-requests/:id/withdraw`.
All identities come from the existing verified staff session; mutation bodies are
strictly validated. Neither client may supply an approval or a different driver
identity through the driver endpoints.

## Release and preservation

Development base: `371bbebea2d229c0a06d7dcbb01b9be0f180e07f` (main).
Only scheduling tables/relations, routes, UI and help are added. The dispatcher
retains its existing Staff page and other navigation. Help IDs: `navigation` and
`driver-scheduling`. Example questions: “How do I schedule a driver?”, “Can a
dispatcher approve time off?”, “Why can't I approve this request?”

Apply additive migration `20261228150000_driver_scheduling` before starting the
new API. Deploy both backend and dispatcher; the mobile clients depend on these
endpoints. Old mobile versions remain supported. Deploying the backend does not
add Schedule to an already installed native app.

No new service, secret, environment variable, dependency or subscription.
No production data or credentials are used by validation. Existing PostgreSQL CI
checks the real migration, account isolation, request idempotence, optimistic
versions, concurrent overlapping shifts and approval/shift races in a dedicated
disposable database. No production migration/deployment has been performed.

Local environment limitation: host Node is 24.24.0, while this repository requires
24.22.1. Network package installation is unavailable, so local builds use the
existing cached dependencies. Exact lockfile/runtime validation belongs to CI;
the runtime pin and tests have not been weakened.

Live prior deployment identity must be reconfirmed before release. Merge and
deployment require the owner's explicit approval and passing current-head checks.

## Calendar usability follow-up — December 28, 2026

Base and verified deployed API/dispatcher source:
`9392566b70c4cac810cfdc2905d161ff764be43c` (PR #193).
Moves Scheduling to the main row, adds direct day-box drafts and month navigation.
The existing server permissions, validations, request decisions, release blockers
and native app contracts remain unchanged. Both backend help and dispatcher
sources must be released together. Example help questions: “How do I add hours by
clicking a day?”, “How do I jump to next month?”

## Closing-time default follow-up — December 28, 2026

Base: `cfd8d17fcd931d0eda31bae52f8358329556b4ee` (deployed PR #194).
Only the new-draft end default and its helper text/guide change. Main navigation,
day-box creation, month/week browsing, permissions and saved shifts are preserved.
No API/schema/dependency change. Help guide: `driver-scheduling`; example question:
“What end time does a new shift use?” Backend help and dispatcher release together.
