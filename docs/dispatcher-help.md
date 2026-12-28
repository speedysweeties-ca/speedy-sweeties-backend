# Dispatcher help guide

The **How do I…?** tab answers staff workflow questions, supports follow-ups,
and displays expandable source guides with links to the relevant dispatcher tab.
It is available through `POST /api/v1/dispatcher-help/ask` to active ADMIN and
DISPATCHER accounts, using the existing authentication and server-side OpenAI key.
It cannot read customer/order records or perform changes.

## Configuration and rollout

- Reuses `OPENAI_API_KEY` already used by Talk to Sweetie. Never put this key in
  a Vite variable or the browser. No new key or database migration is required.
- Optional `OPENAI_DISPATCHER_HELP_MODEL` defaults to `OPENAI_ORDER_DRAFT_MODEL`,
  then `gpt-5.6-luna`. Uses the existing Responses API integration pattern.
- Optional `OPENAI_DISPATCHER_HELP_TIMEOUT_MS` defaults to 20,000 (clamped to
  1,000–30,000). Missing key returns a configuration message without an API call.
- Deploy backend before dispatcher. Follow `docs/release-checklist.md`.
- Validate with a real staff session: saved address question, existing-order
  follow-up, unsupported refund policy, source navigation, and sign-out.
  Mocked tests do not establish live model quality or production key validity.

## Maintaining the knowledge

`src/data/dispatcherHelpKnowledge.ts` is the versioned source of truth. Each
article has a stable ID, title, reviewed date, permitted roles, destination,
plain-language content and code/document evidence for maintainers. The full
workflow audit was refreshed on 2026-10-26 against main commit `7bcaaf7` and the
integrated PR 93 review head. The guide now contains 39 articles covering all 21
dispatcher destinations, shared settings and alerts, and separate administrator
procedures.

Update an article whenever its screen or procedure changes. For business policy,
obtain the business owner's confirmed wording before adding an article, record
the approved document reference in `evidence`, and set its permitted roles.
Rebuild/redeploy the backend to publish updates. Notion/Drive synchronization is
not configured; installing those plugins in Codex does not connect them to this app.
Fees, refunds, business hours and other absent policies must remain undocumented
until confirmed. The assistant directs unsupported questions to a manager.

The initial guide is small, so the backend supplies the complete role-filtered
guide on each request. No external index, file upload, or database copy is needed.
If the guide grows substantially, add permission-aware retrieval with the same
source IDs and answer validation.

## Required maintenance with future changes

Every dispatcher feature change includes its help update in the same PR and
release, including backend changes to permissions, validation, timing or side
effects. `AGENTS.md` gives coding agents the same instruction. Update the actual
article content, affected `reviewedAt` dates and `evidence`; add/remove destinations
in both backend and dispatcher definitions when screens change. For changes with
no staff-visible effect, re-review the affected guidance and document that outcome
as described in `AGENTS.md`; never invent new steps just to satisfy the check.

Run `npm run check:dispatcher-help -- <base-ref>` locally. GitHub CI checks the
whole PR against its base, or the complete push against its previous commit.
Runtime code, styles, dependency and schema changes require an accompanying
knowledge-file update. A new branch compares against main. Missing history fails
closed; checkout uses full history. This check verifies that a guide review was
included; it cannot determine whether the prose is factually correct. Reviewers
must still check the affected procedures against the implementation.

Automated maintenance tests compare the real `ActiveTab` union with client help
links and article coverage, check evidence files and source IDs, and enforce
administrator-only source filtering. A new dispatcher destination without a
guide fails tests. Deployment must include the backend knowledge; if help links
or suggested questions changed, deploy the dispatcher too. Neither branch tests
nor a PR mean the guide is already live.

## Released-source review — 2026-12-28

Reviewed main and live API `371bbebea2d229c0a06d7dcbb01b9be0f180e07f` and live
dispatcher `53cbe28ffe54563c87a79b49e526a257383358d9`. The dispatcher subtree
matches main. Both services track main with Auto-Deploy off. PR 93 is merged.
Reviewed the released changes in PRs 186–192 and checked all 21 help destinations.

The backend stopped accepting new Christmas card confirmations at midnight
Toronto time at the start of December 26. The staff report still covers all of
December and preserves saved confirmations. The December 24 manual-order reminder
remains a single item on fresh drafts and both previous-order paths. The
one-time online ordering closure ended December 26 at 10 a.m. Toronto time.

The revised guides retain the repeat-order hold and loyalty restoration
instructions. They explain the 60-second blocker, where to read the warning,
the staff assignment or cancellation steps, and the recorded-redemption
requirement. They also preserve the December 21 review of Google usage,
assignment alerts, auto dispatch and the administrator B&D email controls.

Smoke questions include “Can a driver still record a Christmas card?”,
“Why is this order held after 60 seconds?”, “Where do I find the reference to
the earlier order?”, and “Will cancelling return a redeemed free delivery?”
The PR is an API-only help update. Signed-in help answers and navigation require
an authorized staff session.

## Released-source review — 2026-12-21

Reviewed main and live API `edf22f9db47ce089b256285815502099db1c68af`
and live dispatcher `fe062a59123576d90d37df48e34d8712921ed598`. Both services
track main with Auto-Deploy off. The dispatcher subtree is identical at those
commits. PR 93 is merged. Rechecked PRs 184 and 185, including the Christmas Cards
report and the assigned driver's first name on the public tracking page and in
server-sent customer updates.

The guide covers all 21 dispatcher destinations. The Christmas Cards destination
is already in both the live dispatcher and API. Clarified its filters, match
counts, historical driver labels and read-only behavior. Reconciled the seasonal
cutoff and card attribution in `order-lifecycle` while retaining the new
customer notification wording and the existing receipt rules. Re-reviewed
`driver-assignment`, `auto-dispatch`, `pickup-locations` and the administrator-only
`bnd-emails` guide from the prior review.

Smoke questions include “What does No card recorded mean?”, “Why does Given by
say Historical delivery record?”, “When do card confirmations close?” and “Why
do the totals differ from the number of matches?” Confirm source navigation to
Christmas Cards for administrators and dispatchers. This PR needs an API release
only. It changes no destinations, dependencies, configuration, database schema
or application behavior. Signed-in answer and navigation checks require an
authorized staff session.

## Released-source review — 2026-12-14

Reviewed main and live API `95487ccc8d926ca2910e4cffc4d17c4cabcc08c3` and live
Dispatcher `a6f9551bb01a7a69d48f676830fd627e446f1a50`. The deployed Dispatcher
subtree is identical to current main. Both services track main with Auto-Deploy
off. PR 93 is merged. This update continues PR 178 on current main and excludes
open draft PRs 107 and 138. Dependency maintenance merged separately in PR 179.

Compared the guide and its 20 destinations with the released dispatcher source
and the backend changes in PRs 179–182. The source links, staff roles, receipt
editing and completion rules remain accurate. The B&D recipient can be confirmed
once settings load. The existing dispatcher still shows the old fallback address
during loading or errors, while the backend sends only to the configured mailbox.
The Android notification guide describes compatible driver builds without
assuming a particular build is installed. The seasonal card campaign is separate
from receipts and delivery completion.

Updated `pickup-locations`, `auto-dispatch`, `driver-assignment`,
`order-lifecycle` and administrator-only `bnd-emails`. This is an API-only
knowledge release. No dispatcher destinations, UI theme, operational logic,
dependency, configuration or database changes are needed.

Smoke questions include “Does the 750 warning stop Google requests?”, “Why does
the old B&D recipient sometimes show?”, “What does Test Notification prove?” and
“Can a Christmas card confirmation change a receipt?” Verify the administrator
source and its exclusion for dispatchers. Verify live model answers and links
only with an authorized staff session.

## Released-source review — 2026-11-30

Reviewed main and both live production services at
`cbd6495f169c8f5f63fdda218b64e0f3355fd52a`, including changes since the November 23
review at `b6eebb07ecc3e848db5a80298d2facb9487eeebd`. PR 93 is merged. Both services
track main with Auto-Deploy off. This review continues dedicated help PR 152.
All application changes on current main are already released on both services.

Compared all 38 guides and all 20 source destinations with the dispatcher source,
role gates and supporting workflow code. Recent release coverage includes saved
addresses/default selection/access clearing, customer-search dismissal, automatic
refresh/draft blockers, welcome flyers, receipt item snapshots/final locks,
delivery retries, driver history, auto-dispatch location retries and diagnostics.
Existing guides already explain these released changes; mobile-specific receipt
instructions remain conditional on updated driver apps, not a claim of store release.
Standards remain live policy records, not copied or inferred wording.

Corrected `check-in-results` to ADMIN only, matching both the rendered panel and
`/check-in/results` route; ordinary Growth and Customer Follow-ups remain available
to dispatchers. Added this guide to the role-filter regression check. Clarified
`customer-profile` and `manual-order`: editing a saved entry does not refresh a
previously filled draft; select it again with Use saved address. Explained the
Default address checkbox and switching an existing default through Make default.
Updated the saved-address maintenance document's obsolete manual-only saving and
collapsed-panel wording. Preserved PR 152's `bnd-emails` TEST ONLY explanation and
`help-guide` source-verification evidence. Changed guides carry November 30 dates.
No destination definitions or UI theme changes are needed.

Smoke questions: “Who can view Sweetie Check-In results?”, “Why did editing my
saved address not change this draft?”, “How do I change the default address?”,
and the TEST ONLY/source-verification questions below. Verify ADMIN sources and
DISPATCHER exclusion. Live model answers and signed-in source navigation are not
established by source review or synthetic tests; no authorized staff session was
available for those checks. This is an API-only knowledge release, with no new
schema, dependency, environment variable or operational behavior change.

Local validation on pinned Node 24.22.1: backend check passed (720 tests,
18 environment-dependent skips); dispatcher lint/build and 92 tests passed
(seven existing lint warnings, missing local Maps key and bundle-size warnings).
Prisma format/schema, help gate and both dependency audits passed with zero
advisories. API live/ready returned success with database OK before release.
Exact-head CI and deployment outcome are recorded in PR 152.

## Current-source review — 2026-11-27

Refreshed this help-only change against main and the live API/dispatcher source
`cbd6495f169c8f5f63fdda218b64e0f3355fd52a`. Preserved the November 27 audit fixes
and correlated diagnostics. The old Effect audit blocker is resolved on main by
its 3.22.1 override; this update does not change dependencies.

Re-reviewed `help-guide` and administrator-only `bnd-emails` against the current
routes, service and tests. TEST ONLY delivery-check emails create no order, require
no collection and can arrive while normal waiting-order emails are off. Dispatcher
has no test-email button. Provider acceptance does not prove inbox delivery.
The source-verification description below matches the existing HTTP 502 behavior.

Smoke questions: “Does TEST ONLY — B&D email delivery check mean there is an order
to collect?”, “Why did it arrive while B&D Emails were off?”, and “Does a
source-verification error mean the procedure is undocumented?” Check ADMIN source
navigation and DISPATCHER exclusion. No live message or order is used for tests.
Source/tests do not establish signed-in live help answers. This branch still needs
its normal CI and a backend knowledge release; no dispatcher bundle change is needed.

## Released-source review — 2026-11-09

Compared main/API `25088ebd668dc0fd050d82166d91dfe288588182` with dispatcher
`41eafa2cc097aa85941952758954e806795afc24`; the dispatcher subtree is identical.
PR 93 is merged. Both services track main with Auto-Deploy off. Help content is
served by the API, so these changes need only an API release. No environment,
schema, dependency, UI styling or operational behavior changes are included.

Reviewed destination coverage and the changes since the initial refresh, including
privacy intake/recovery, synthetic-order guards, standards publication dates,
auto-dispatch priority, store-hours refresh, map mounting and receipt evidence.
Corrected `navigation`, `edit-order` and `privacy-requests`: administrator links,
required edit fields/driver refresh, request-received timestamp (not purchase
receipt date), exact intake labels/confirmations, preview invalidation, private
reference clearing, pagination and review-date meaning. Other guide content is
preserved; individual dates are not bulk-stamped as freshly reviewed.

Focused smoke questions: “Which fields are required to edit an order?”, “Does
First receipt of this request mean the purchase receipt date?”, “Why did my intake
preview disappear?”, and “How do I load more privacy requests?” Confirm privacy
sources are absent for DISPATCHER. Live model answers and signed-in navigation
remain unverified until an authorized staff session is available.

## Audit notes and smoke questions (2026-10-26)

- Dispatcher Standards is the destination for expectations and consequences.
  Daily Responsibilities still exists under Show more in the audited code; its
  guide explains the separate checklist without claiming it was removed or
  treating its loaded tasks as current owner-approved policy.
- Published standards and pinboard notes are live records, not copied into the
  AI prompt. Policy edits appear in their screens; the assistant directs staff
  there and must not claim to read their saved wording.
- Auto dispatch uses the direct customer route; the map preview includes pickup
  stops. Pre-dispatch editing affects dispatch timing, not the delivery deadline.
- Catalog UNKNOWN pickup types are hidden from order suggestions. Creator
  Unknown is a different concept. Manual-order internal notes can save while
  typing even when the form is later cancelled.
- Receipt View/Send uses the saved receipt fields and structured retained order
  evidence. Staff must verify the saved breakdown before sending; they must not
  invent preset amounts or remove item descriptions/notes that are required
  transaction evidence.
- PR 93 adds an administrator-only Privacy requests destination and four additive
  privacy migrations. It does not expose privacy controls to dispatchers. The
  existing full-guide prompt is larger; real model latency and answer quality
  should be checked after rollout.
- The order-alarm and B&D-alert guides were re-reviewed against the renamed
  `*Panels.tsx` implementations; their operator steps and side effects remain
  unchanged.

With an authorized staff session, ask these read-only questions, expand the
source and follow its navigation without performing the described operation:

1. Where do I find dispatcher standards? Follow-up: Can you tell me the current fee?
2. How do I handle a customer follow-up? Follow-up: Does Handled message the customer?
3. Why is an UNKNOWN catalog item missing from suggestions?
4. Does Acknowledge assign the driver? Follow-up: Why is acceptance still alarming?
5. Does editing pause the 40-minute delivery warning?
6. Does auto dispatch use pickup stops? Follow-up: How do I compare pickup ETAs?
7. How do I find an old order by address across all dates?
8. What gets copied by Load Different Previous Order?
9. If I cancel a manual order draft, are its internal note changes undone?
10. As admin, how do I read Logout Log or turn B&D Emails off? As dispatcher,
    confirm those private guides are not available as sources.
11. As admin, where do I preview and complete a verified privacy request? As a
    dispatcher, confirm that guide is not available as a source.
12. Why can I not work around a blocked manual order by changing the phone number?
13. Which saved receipt and order details must remain as financial evidence?

Affected guide IDs for the PR 93 integration review are `navigation`,
`privacy-requests`, `manual-order`, `edit-order`, `receipts`, `order-alarms` and
`bnd-alerts`.

The help UI retains the existing red/dark styling. Source-navigation validation
recognizes all current pages, and suggested questions include standards,
follow-ups and catalog visibility.

## Boundaries and validation

The model returns a structured answer, steps, notes and source IDs. The server
resolves citations and navigation from its own permitted articles. An unknown or
role-inaccessible source ID, or an ANSWERED result without sources, returns a
source-verification error (HTTP 502); the UI retains the question for Try again.
This is not evidence that the procedure is undocumented. A valid NOT_DOCUMENTED
result uses the fixed manager/owner referral; CLARIFY results omit steps, notes
and sources. This verifies citations, not the factual accuracy of every generated
sentence; check real answers against their source guides during rollout and after
knowledge changes.
Questions/history are explicitly untrusted; there are no execution tools.
Only user/assistant turns are accepted, with 2,000-character questions and the
last 8 history messages (6,000 characters each). Requests are limited to 30 per
staff account per 15 minutes, responses use no-store caching, and provider errors
are sanitized. OpenAI response storage is disabled with `store: false` (this
does not override the provider's other retention policies).

Chat history is held only in React memory. It survives tab navigation, clears on
sign-out/reload/new conversation, and is sent to OpenAI for follow-up context.
No additional chat database or application logging of question bodies is added.
The tab reminds users not to include private customer details.

Automated tests cover authentication, inactive/revoked sessions, role filtering,
rate limits, input bounds, source validation, follow-up context, configuration
errors, provider errors/timeouts, and permitted UI destinations.
