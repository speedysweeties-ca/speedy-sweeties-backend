# Preserve earlier features and fixes

Owner instruction — December 27, 2026: every update must retain previously
approved features and fixes unless Robert explicitly requests or approves changing
them. An update must not silently undo earlier work.

This protects working behaviour, not every old line of code. Refactoring,
replacement and cleanup are allowed when existing behaviour and compatibility are
preserved. An already authorized change does not need another approval merely
because it intentionally changes the requested behaviour.

## Before making an update

- Identify the current development base and the latest verified released or
  distributed version relevant to the change. Record their commit IDs and, for
  apps, version/build and variant when known.
- Check relevant release/handoff records and active branches for approved fixes
  already included in distributed builds. Do not assume the default branch is
  necessarily the source of the latest installer.
- Carry those approved changes forward before making a replacement build.
  Do not blindly import unrelated, experimental or unapproved branch work.
- If an installed or released version cannot be verified, state that gap. Never
  claim equivalence or that all earlier fixes are preserved without evidence.
  Resolve material uncertainty before distributing a replacement.

## While changing and reviewing code

- Keep the change focused on the request. Preserve earlier bug fixes, supported
  workflows, saved-data compatibility and intentional differences between variants.
- Review deletions, whole-file replacements, conflict resolutions and reverts for
  lost behaviour. Never resolve a conflict by silently discarding a prior fix.
- Do not remove or weaken a regression test merely to make an update pass. Update
  it only when the owner-authorized behaviour or a demonstrably incorrect test
  requires that change, and explain why.
- Run the relevant existing tests and add meaningful regression coverage for
  changed behaviour and previously fixed cases it could affect. Record passes,
  failures, skips and device-testing limits honestly.
- For an intentional feature removal or behaviour change, identify the owner's
  request/approval in the review notes. Ask only if that change is not already
  authorized.

## Before handing off or distributing an update

- Review the final diff against the verified base and relevant released fixes.
- Record what changed, which prior behaviours were checked, and any remaining
  verification gaps in the PR or equivalent change record.
- Record the source commit, app version/build or service revision, variant and
  verification results with the release handoff. Associate distributed artifacts
  with that source; never assume a successful build proves feature preservation.
- Keep this instruction and the repository's existing release requirements in
  every continuing release branch. Do not treat a code merge as proof of deployment
  or installation.

## Repository scope

This instruction covers the API, database migrations, website and dispatcher in
this repository. Preserve their shared contracts with supported mobile versions.
Continue following the existing dispatcher-help and release requirements below.

# Dispatcher help is part of every workflow change

When adding, removing or changing any dispatcher screen, control, permission,
validation rule or underlying workflow, update the affected articles in
`src/data/dispatcherHelpKnowledge.ts` in the same change. Read the implementation;
use the exact visible labels, the correct roles and the actual side effects.
Set each reviewed article's `reviewedAt` date and keep `evidence` paths current.
Add new pages to both help destination definitions. Remove obsolete instructions
only when the corresponding functionality is actually removed.

For an internal change that preserves staff-visible behavior, re-review the
affected article, update its review date (and evidence if needed), and explain
the unchanged behavior in the PR. Do not rewrite correct instructions merely to
satisfy a check. If reviewed again on the same date, add a specific dated review
comment in the knowledge file describing the affected workflow and conclusion.

The assistant must not learn policy from staff chat or invent live records.
Current published Dispatcher Standards are read in their own screen; the help
guide explains that screen without claiming to know the saved policy wording.

Run `npm run check:dispatcher-help -- <base-ref>` and the checks in
`docs/release-checklist.md`. The CI help check fails when dispatcher/runtime
changes have no accompanying knowledge update. Tests also require every
dispatcher navigation destination to have a guide and a working help link.
Include example questions and affected guide IDs in the PR review notes.

Follow `docs/release-checklist.md` for merge and deployment. Help changes need a
backend release; new source-navigation destinations also need a dispatcher
release. Neither is live just because a branch or pull request exists.
