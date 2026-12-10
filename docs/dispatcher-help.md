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
integrated PR 93 review head. The guide now contains 38 articles covering all 20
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

## Released-source review — 2026-12-07

Reviewed main and live API `2a7dc4747f81d4e4014dacdb5b2093c84de5012b`
against the November 30 help release (`3141399`). Live dispatcher
`cbd6495f169c8f5f63fdda218b64e0f3355fd52a` has the same dispatcher subtree as
current main. Both services track main with Auto-Deploy off. PR 93 is merged;
open draft feature PRs 107 and 138 are excluded.

Checked all 20 navigation destinations, role-restricted source coverage and the
recent backend changes: receipt row prices/item identity, Rob's uncapped priority,
Christmas-card API boundaries and fourteen-day pickup hours. Existing receipt/edit
help already includes the released behavior; the Christmas-card API adds no
Dispatcher controls. Correct instructions are preserved.

Affected guides: `auto-dispatch` and `pickup-locations`. Refresh their review dates
and add the missing explanation of the 750-attempt owner email warning, Pacific
billing month, counter coverage, delivery uncertainty and absence of a usage cap.
No rates, business policy, UI/theme, operational logic, dependency, schema,
migration or environment changes. Publication requires an API-only release.
Example questions: “Does the 750 warning stop Google requests?”, “Does Refresh
Locations fetch new opening hours?”, and “Does Rob stop getting calls at four?”

Release is held for separate dependency maintenance. Current audits report a low
minimatch advisory through the production Firebase/google-gax tree; the full
backend audit also reports a moderate development glob/rimraf chain. Dispatcher
cross-spawn is an ESLint development dependency with critical/high Windows command
injection advisories; its production-only audit is clear. These findings do not
establish production exploitability. Do not broaden this help PR into dependency
changes. Recheck current main, audits and exact-head CI before release.

Read-only live/ready checks passed with database OK. The bounded Render error-log
query from 05:00 UTC on December 7 returned no entries. Signed-in live help answers
and source-navigation smoke checks remain unverified: no authorized staff session
was available. Source/test coverage is not a live AI-answer check.
