// 2026-11-25 welcome-flyer review: manual-order, previous-order and edit-order explain the server-added free first-order item.
// 2026-11-25 numbered-address review: customer-profile and manual-order now describe server-assigned Address 1–20 labels; custom labels removed.
// 2026-11-23: Re-reviewed help-guide after the scoped Prisma config Effect security
// patch. Help answers, permissions, source navigation and staff workflows remain
// unchanged; only dependency parsing is patched. See tests/dependencyCompatibility.test.js.
// 2026-11-13: Re-reviewed bnd-emails for safe provider diagnostics and an
// owner-triggered, ten-minute delivery check. Normal alert controls and recipients
// are unchanged; a TEST ONLY email creates no order and requires no collection.
// 2026-11-04: Reviewed help-guide for public page-view counters. No dispatcher
// controls, permissions, order workflows or help answers change. Counters store
// anonymous totals in an independent table (src/routes/pageViews.routes.ts).
// 2026-11-02: Reviewed help-guide after the compatible CSS selector-parser patch.
// Help answers, role filtering, source navigation and staff workflows are unchanged.
export type HelpRole = "ADMIN" | "DISPATCHER";
export type HelpDestination =
  "HELP" |
  "LIVE_ORDERS" |
  "CREATE_MANUAL_ORDER" |
  "CUSTOMERS" |
  "DELIVERED_HISTORY" |
  "DISPATCHER_CHECKLIST" |
  "DRIVER_LOCATION" |
  "DISPATCHER_PERFORMANCE" |
  "PRIVACY_REQUESTS" |
  "SCHEDULING" |
  "DRIVERS" |
  "DISPATCHER_PINBOARD" |
  "DISPATCHER_STANDARDS" |
  "CHRISTMAS_CARDS" |
  "CUSTOMER_FOLLOW_UPS" |
  "CATALOG" |
  "PICKUP_LOCATIONS" |
  "CUSTOMER_RETENTION" |
  "DRIVER_STATS" |
  "GROWTH_COMMAND_CENTRE" |
  "QR_TRACKING" |
  "LOGOUT_LOG";

export interface HelpArticle {
  id: string;
  title: string;
  reviewedAt: string;
  roles: HelpRole[];
  destination: HelpDestination;
  evidence: string[];
  content: string;
}

// Workflow audit: main 7bcaaf7 plus PR 93, 2026-10-26. Update affected guides in every workflow change.
// Maintenance review 2026-11-02: dispatcher lint-only Zod updated; navigation, help
// sources and staff workflows are unchanged (guide: help-guide).
// Published standards are live data; this guide explains their screen, never copies their policy.
// 2026-10-26 Node 24.22.1 security review: navigation, B&D email controls and
// customer-retention procedures remain unchanged. Runtime pins/build guards do
// not change polling, authorization, dispatch, messaging settings or the cron's
// DRY_RUN-only behavior. No published policy or live provider outcome is inferred.
// 2026-10-26 combined PR 93/security-main review: navigation, privacy-requests,
// receipts, bnd-emails and customer-retention remain accurate. Merging c5f249f
// changes the runtime/CI only; ADMIN privacy controls, retained receipt evidence,
// identity guards and all existing dispatch/notification controls are preserved.
// 2026-10-28 recovery review: existing controls and receipt redaction are unchanged;
// privacy decisions now fail closed without complete independent recovery history.
// 2026-10-28 follow-up: offline recovery additionally stops for missing scoped
// financial records or newer external-retention decisions. The privacy-requests
// guide's offline/operator-review instructions and existing controls stay accurate.
// 2026-10-28 S3 preparation review: the proposed conditional append store changes
// no visible controls or receipt erasure. Missing permissions/uncertain appends
// still require the privacy operator; do not bypass stops or retry uncertain work.
// 2026-10-28 integration review: Hobby's existing IAM user is wired lazily with
// exact external pins, without JWT/storage fallback. Sealed predecessors and
// unfinished successor coverage require offline operator review. Deadlines,
// financial evidence and all visible controls remain unchanged; gates-off
// ordinary ordering does not depend on recovery-store availability.
// Same-day retirement review: operator-only removal validates successor coverage,
// the externally pinned active scope and the full retired-version inventory first;
// any partial deletion stops for review. No app delete permission or new UI.
// 2026-10-29 production operator review: enrollment and offline dry-run/apply use
// exact-resource/identity/plan/exclusion guards. Authenticated RESOLVE records need
// attributable original-DB before/after evidence; ambiguity remains stopped.
// Existing dispatcher controls, financial fields and customer dates are unchanged.
// 2026-10-29 API quiescence review: original normal startup/visible controls are
// unchanged. Explicit operator mode blocks ALL API routes (including write-capable
// GETs), not merely privacy. It starts no monitors/session writer; cron and other
// DB clients still need separate exclusion. It cannot reopen on a timeout/error.
// 2026-11-02 Resend response review: privacy-requests staff controls, roles and
// completion behavior are unchanged. Email delivery now validates the accepted
// provider reference and reports only sanitized outcomes; the existing 10s timeout,
// credential-bound destination and no automatic retry behavior are preserved.
// 2026-11-03 address verification review: manual-order and edit-order controls
// and validation are unchanged. Website precheck/order creation now share only
// strict server-verified results for five minutes; clients cannot assert validity.
// 2026-11-07 S4 diagnostic review: owner-ADMIN reviewer enrollment now validates
// the same private in-memory profile before one-use enrollment and returns only a
// safe refusal category. Privacy-request controls and deletion behavior are unchanged.
// 2026-11-09 S4 address review: reviewer enrollment now reuses native civic-address
// validation. A singleton-owner-only unused-policy correction has no dispatcher UI,
// cannot reset allowances, and does not change privacy-request processing.
// 2026-11-09 S4 credential review: singleton-owner API revokes only the first
// protected order's tracking credential and this synthetic subject's older loyalty
// tokens. Fresh app credentials, policy/counters/expiry and ordinary customers are
// unchanged. No dispatcher control, ownership exception or resend is introduced.
export const dispatcherHelpKnowledge: HelpArticle[] = [
  {
    // 2026-12-28: Reviewed main navigation, day-box creation, month jumps and editable closing-time defaults.
    id: "driver-scheduling",
    title: "Manage driver shifts and time-off requests",
    reviewedAt: "2026-12-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "SCHEDULING",
    evidence: ["speedy-dispatcher/src/DriverScheduling.tsx", "speedy-dispatcher/src/scheduling.ts", "src/routes/driverScheduling.routes.ts", "src/services/driverScheduling.service.ts", "prisma/schema.prisma"],
    content: "Open Scheduling in the main row of buttons. The weekly calendar uses Guelph time (America/Toronto), even when your computer uses another time zone. Previous week, This week, Next week and Week of select the week. Previous month, Next month and Month jump to the week containing the first day of the chosen month; use the week controls to browse within it. Refresh schedule fetches current information. Dispatchers can view shifts and approved time off; they cannot change shifts, see private request notes or approve requests. Only administrators can use Add shift, Edit, Cancel shift, Approve and Decline. Administrators can also click a driver's day box marked + Add hours to open a draft with that driver and date selected. This is available for active drivers on today or future days without approved time off. Enter the hours, then Save shift; clicking a box alone does not save anything. Existing Edit and Cancel shift controls keep their own actions. Discard draft before selecting another box or navigating to another week or month. Add shift requires an active driver and start/end date and time; Note for driver is visible to that driver. New shifts opened with Add shift or + Add hours default their end to regular closing time on the selected date: 9 p.m. Monday through Saturday and 6 p.m. Sunday, in Guelph time. The end remains editable; adjust it for holiday hours or an earlier finish. Editing an existing shift keeps its saved end time. This default does not automatically change when business hours or the draft date are edited; verify the dates and hours before Save shift. Shifts must end after they start and last at most 24 hours. Overlapping shifts and shifts during approved time off are refused. Save shift saves immediately; Discard draft abandons the form. Edit keeps the same driver; cancel and create a new shift to change its driver. Cancel shift requires confirmation and retains a cancellation record. Time-off requests shows every pending request and decisions covering the displayed week. Dates include the whole day. Drivers use Schedule in the updated driver app to see only their own shifts, request dates off, read the request status and response, and withdraw their own pending request. Pending does not mean approved. Administrators may enter Response to driver, then confirm Approve or Decline. Move or cancel all overlapping shifts before approving, including in other weeks. Approval does not silently cancel shifts. Once approved or declined, the request cannot be withdrawn by the driver; contact the owner for changes. Administrators can confirm Revoke approval on an approved request; the driver sees CANCELLED and an explanation. Revoking approval does not restore cancelled shifts. Unfinished shift drafts and response notes prevent automatic software refresh. A changed-entry warning means another save occurred: refresh and review before retrying. A connection failure may leave a save uncertain: refresh before retrying. Scheduling does not automatically sign drivers in or out or change order assignment. No email, SMS or push notification is sent by scheduling; drivers refresh Schedule to see changes. Both a backend/dispatcher release and updated driver apps are required.",
  },

  {
    // 2026-12-28: Scheduling moved from Show more to the main navigation row.
    id: "navigation",
    title: "Find dispatcher pages and refresh information",
    reviewedAt: "2026-12-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["speedy-dispatcher/src/App.tsx", "speedy-dispatcher/src/DispatcherUpdate.tsx", "speedy-dispatcher/src/releaseController.ts", "docs/dispatcher-updates.md", "src/server.ts", "src/normalServer.ts", "src/quiescentServer.ts"],
    content: "The top buttons are Live Orders, Create Manual Order, Customer Follow-ups, Dispatcher Pinboard, Dispatcher Standards, Scheduling, Driver Location, Refresh, How do I…?, Logout, and Show more. Show more reveals Christmas Cards, Delivered History, Catalog, Customers, Staff, Daily Responsibilities, Growth, Customer Retention, Driver Stats, Pickup Locations and QR Code Tracking, plus dispatch and alert switches. Administrators also see Privacy requests, plus Logout Log and Dispatcher Performance under Show more. Some controls require an administrator. Hide more collapses these controls without deleting anything. Live Orders normally refreshes every 5 seconds. Page refresh pauses on working screens and during editing; incoming orders are still checked every 5 seconds. Driver Location refreshes every 3 seconds. Use the relevant screen's refresh control when information looks old. A connection warning means displayed information may be stale; the help assistant cannot verify live status. Software updates are checked at login and noticed through existing incoming-order checks, without a separate update polling timer. Dispatcher update ready means the new page is available. Finish or cancel all drafts, including on other dashboard tabs, then return to Live Orders. With no pending work or save, after 10 seconds without activity this browser tab loads the new page and asks you to sign in again. Keep working pauses automatic refresh for this session; finish your work, then log out and log in to update. Interrupted saves also pause automatic refresh; verify whether they saved before retrying. Other browser tabs wait for their own unfinished work, and driver and customer apps are unaffected. Failed update checks do not sign you out. If the new page cannot load automatically, save your work before using Ctrl+Shift+R. Software updates do not preserve drafts through a manual browser refresh or Logout.",
  },
  {
    // 2026-12-07: Dependency and local watcher maintenance preserves help answers, roles and navigation.
    id: "help-guide",
    title: "Use How do I…? and its source guides",
    // 2026-12-28: Reviewed dispatcher build dependency patches. Help labels, staff roles, and source navigation are unchanged.
    reviewedAt: "2026-12-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "HELP",
    evidence: ["speedy-dispatcher/src/DispatcherHelp.tsx", "src/services/dispatcherHelp.service.ts", "src/routes/dispatcherHelp.routes.ts", "tests/dispatcherHelp.test.js", "tests/dependencyCompatibility.test.js"],
    content: "Open How do I…?, type a workflow question and click Ask the guide, or choose a suggested question. Ask follow-up questions in the same conversation. Expand a Source guide to read the instructions and reviewed date, and use its navigation button to open that screen. New conversation clears the conversation. Chat survives switching dashboard tabs but clears on browser reload or logout. This AI explains the maintained guide; it does not watch screens, learn procedures from chats, read live records, or perform actions. New features need an updated guide released with the software. Do not enter private customer details, passwords or credentials. If a procedure or policy is undocumented, ask the manager or owner; the assistant must not invent it. A source-verification error means the answer could not be verified, not that the procedure is undocumented. Your question stays in the input; use Try again or read an available Source guide. Clarify an ambiguous follow-up when asked.",
  },
  {
    id: "dispatcher-standards",
    title: "Read dispatcher expectations and responsibilities",
    reviewedAt: "2026-10-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DISPATCHER_STANDARDS",
    evidence: ["speedy-dispatcher/src/DispatcherStandards.tsx", "speedy-dispatcher/src/App.tsx", "src/routes/dispatcherStandards.routes.ts", "src/services/dispatcherStandards.service.ts"],
    content: "For expectations, responsibilities and consequences, open Dispatcher Standards in the top buttons. Read What is expected and What happens if this is missed on the published entries. Current version posted appears below each published title with the saved date and time in Guelph time. It identifies the most recent publication of the current entry, not its original first publication or proof that someone has read it. Refresh standards reloads the saved entries. Dispatchers see published entries only; administrators can also manage drafts and archived entries. The help assistant cannot read the current entries or know their count, wording, published status or consequences. Direct questions about current standards to the entries themselves; do not invent or quote a fee. Daily Responsibilities is a separate checklist still accessible under Show more; it is not the editor for Dispatcher Standards. If a checklist task conflicts with the published standards, ask the owner to clarify.",
  },
  {
    id: "manage-standards",
    title: "Add, publish, revise or archive a standard",
    reviewedAt: "2026-10-28",
    roles: ["ADMIN"],
    destination: "DISPATCHER_STANDARDS",
    evidence: ["speedy-dispatcher/src/DispatcherStandards.tsx", "src/routes/dispatcherStandards.routes.ts", "src/services/dispatcherStandards.service.ts"],
    content: "Administrators open Dispatcher Standards > Add entry. Enter Title, What is expected and What happens if this is missed, then Save draft. To publish, click Edit on the saved entry, choose Published — visible to dispatchers in Visibility, click Save and publish and confirm. Each Save and publish refreshes Current version posted using the server save time, including revisions and republication. Drafts and archived entries show Last updated instead when a saved date is available. Use Edit and Visibility to return an entry to Draft or Archived, then save. All entries, Published, Draft and Archived filter the administrator's list. Archived entries and drafts are private to administrators. A saved entry persists across devices and sign-ins. Unsaved editor text survives switching dashboard tabs but not a browser reload or logout. If another administrator changed the board or a save was interrupted, check Refresh standards before retrying; do not overwrite newer wording blindly. The help assistant cannot publish policy or determine whether a consequence is enforceable.",
  },
  {
    id: "dispatcher-pinboard",
    title: "Post and acknowledge dispatcher notes",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DISPATCHER_PINBOARD",
    evidence: ["speedy-dispatcher/src/DispatcherPinboard.tsx", "src/controllers/dispatcherPinboard.controller.ts"],
    content: "Open Dispatcher Pinboard. Under Pin a new note, enter a Title and Message, optionally select Important — keep at the top, then Post note. Important active notes appear first, then the newest notes. Click I’ve read this to acknowledge a note; opening the board alone does not acknowledge other people's notes. Expand Read by to see acknowledgements. The top button shows unread active notes and checks every 15 seconds. Resolve note asks for confirmation and moves the note to Resolved notes; Reopen note restores it. Unresolved notes remain across shifts. Drafts survive dashboard tab changes but clear on reload or logout. Refresh notes reloads the board. This staff-only board is separate from customer notes and Dispatcher Standards; the help assistant cannot read or post its live notes.",
  },
  {
    id: "staff-accounts",
    title: "Create or change staff accounts and passwords",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN"],
    destination: "DRIVERS",
    evidence: ["speedy-dispatcher/src/StaffManagement.tsx", "speedy-dispatcher/src/CreateStaffProfile.tsx", "speedy-dispatcher/src/StaffPasswordPage.tsx", "src/controllers/staff.controller.ts"],
    content: "Administrators open Show more > Staff. Create Staff Profile adds a driver or dispatcher using first name, last name, email, role, password and confirmation. In Staff directory, use Search staff, Role and Account status. Edit profile > Save profile changes details; an email or role change signs the person out. Reset password > Set temporary password signs them out and requires a password change. Share the temporary password privately and use the Staff password page link shown in the directory; never paste passwords into help. Deactivate > Confirm deactivation blocks access; Reactivate > Confirm reactivation restores sign-in but does not automatically restore a driver's dispatch visibility. Finish or reassign unfinished deliveries before changing driver access. Administrator accounts are read-only here. Refresh staff reloads records; if a change may have saved after a connection interruption, cancel the editor and refresh before retrying.",
  },
  {
    id: "driver-availability",
    title: "Show drivers in dispatch or sign a driver out",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DRIVERS",
    evidence: ["speedy-dispatcher/src/App.tsx", "speedy-dispatcher/src/StaffManagement.tsx", "src/controllers/adminDriver.controller.ts", "src/routes/auth.routes.ts"],
    content: "Open Show more > Staff. Online Drivers shows online drivers and active order counts. Force Logout asks for confirmation and signs that driver out; coordinate any active deliveries first. Dispatchers use Driver Management and its Show in dispatch checkbox; administrators use the driver's visibility controls in Staff directory. Hiding a driver removes them from live dispatch and signs them out while preserving historical orders, receipts and statistics. Showing them again restores visibility but does not sign them in automatically. The driver must have an active account and sign in through their driver app. If a driver is missing from Select Driver, check dispatch visibility and whether they are online; automatic dispatch additionally needs fresh GPS. The help assistant cannot check a particular driver's live status.",
  },
  {
    id: "dispatcher-logout",
    title: "Sign a dispatcher out of all devices",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN"],
    destination: "DRIVERS",
    evidence: ["speedy-dispatcher/src/DispatcherLogout.tsx", "src/controllers/staff.controller.ts", "speedy-dispatcher/src/App.tsx"],
    content: "Administrators open Show more > Staff > Dispatchers. Find the correct person, choose Force Logout and confirm. This invalidates their existing sessions on all devices; connected screens return to sign-in on their next refresh. The person can sign in again with their usual password. This is different from account deactivation or a password reset. Inactive accounts cannot use this action. Refresh dispatchers reloads the list. If the connection is interrupted and logout cannot be confirmed, check with the dispatcher before retrying. The top Logout button signs out your own dispatcher session.",
  },
  {
    id: "logout-log",
    title: "Find recorded logout reasons",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN"],
    destination: "LOGOUT_LOG",
    evidence: ["speedy-dispatcher/src/LogoutLog.tsx", "docs/logout-log.md"],
    content: "Administrators open Show more > Logout Log. Enter Staff name, select Role, then Apply filters. Refresh reloads the newest records; Newer and Older browse pages. Entries show staff name, role, Guelph time, reported reason, outcome, source and an acting administrator where recorded. A rejected session records what the server refused; an offline report or interrupted connection does not prove the app logged out. Older phone apps may not report a local timeout or offline logout. Recording starts with the feature's deployment, and earlier events are not reconstructed. No matching events does not prove that no logout occurred.",
  },
  {
    id: "customer-profile",
    title: "Change a customer’s saved profile or address",
    // 2026-11-27: Re-reviewed address-access clearing alongside loyalty outage handling.
    // 2026-11-27: Customer loyalty lookup outages now return retryable 503; profile/address controls and staff instructions remain unchanged.
    reviewedAt: "2026-11-30",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CUSTOMERS",
    evidence: ["speedy-dispatcher/src/addressFields.ts", "src/services/customerSavedAddress.service.ts", "speedy-dispatcher/src/customerAddressSelection.ts", "speedy-dispatcher/src/CustomerAddresses.tsx", "src/controllers/customerAddress.controller.ts", "speedy-dispatcher/src/App.tsx", "src/controllers/customer.controller.ts"],
    content: "Changing the street, City or Province clears Apartment / Unit and Buzz Code in the form. Enter the correct access details for the new address before saving. This also applies in Add saved address and Edit address. Choosing a complete saved address copies that address’s own access details. Clearing an access field explicitly removes it when saved. Open Show more > Customers. In Customer Profiles, search by name, phone, email or city and press Search. Confirm the correct customer, then click Edit in Actions; scroll the table horizontally if necessary. Change Customer Name, Customer Phone, Customer Email, Address Line 1, Apartment / Unit, Buzz Code, City, Province, Recurring Driver Notes or Dispatcher Notes, then Save and check the refreshed row. Name, phone and address are required. Cancel exits the profile editor without saving. Updating the profile only changes the customer record: existing orders keep their own address. For an existing delivery also use Live Orders > Edit Order and coordinate with the driver. The help assistant cannot change a profile. Saved addresses appears inline below the address, with no separate window to open. Add saved address starts with the currently displayed address; addresses are automatically labelled Address 1 through Address 20. Confirm Street address, Apartment / Unit, Buzz Code, City and Province, then Save address. Edit address changes only that saved entry. If it was already copied into a manual-order draft, select it again in Use saved address to copy the updated details. Default address can mark an entry as preferred when saving; to switch away from an existing default, choose another entry with Make default. Make default selects the preferred saved entry for Create Manual Order; a last-used profile address missing from the list takes priority so a recent delivery address is not lost. Remove address asks for confirmation; removing the default makes the oldest remaining address the default. Up to 20 addresses can be saved. The first address is automatically default. Successful new orders automatically add their delivery address and make it the default for next time. Reusing the same street, unit, city and province updates that entry and its buzz code instead of adding a duplicate. Previous addresses remain available. Failed orders do not save an address. If all 20 slots are full, the order and last-used profile address still save, but no saved entry is removed; manual-order success warns that the list is full. Profile edits do not rewrite the saved list. Existing orders never change when a saved address is edited or removed.",
  },
  {
    id: "edit-order",
    title: "Edit an existing delivery order",
    // 2026-11-06 final review: edit/enrollment serialize; expiry is checked after lock waits.
    // 2026-11-26: Receipt item review and serialized dispatch edits; rates and loyalty rules unchanged.
    // 2026-11-27: Combined address-access clearing and receipt-review guidance; both workflows retained.
    reviewedAt: "2026-12-27",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["src/services/duplicateOrderReview.service.ts", "docs/duplicate-order-review.md", "speedy-dispatcher/src/addressFields.ts", "src/services/receiptItems.service.ts", "src/controllers/receipt.controller.ts", "src/services/welcomeFlyer.service.ts", "src/services/syntheticOrderSafety.service.ts", "speedy-dispatcher/src/App.tsx", "src/controllers/order.controller.ts"],
    // 2026-12-27: Reviewed persistent duplicate holds and explicit staff resolution; earlier workflow safeguards retained.
    content: "An order marked POSSIBLE DUPLICATE remains held for dispatcher review when edited. Saving restores its warning even if the warning text was removed. Confirm whether the customer intended another delivery, then assign or cancel the held order. Changing the street, City or Province clears Apartment / Unit and Buzz Code in the form. Enter the correct access details for the new address before saving. This also applies in Add saved address and Edit address. Choosing a complete saved address copies that address’s own access details. Clearing an access field explicitly removes it when saved. Editing an address, delivery instructions or other details without changing the item names or quantities preserves the existing item identities and verified receipt prices. Reordering unchanged items also preserves them. When dispatch changes items after a driver enters prices, the updated driver apps clear prices for removed or replaced rows and show Review item prices. If identical duplicate rows are added or removed, review their prices because the previous individual rows cannot be identified safely. The driver must review the current items and enter any replacement prices before saving. If dispatch changes items again before receipt submission, the server rejects the updated app’s stale receipt and asks for another review. Driver iPhone receipt edits restore saved extra-stop and distance charges; changing an item price alone preserves those charges. Reopening an older receipt or one whose items changed requires re-entering merchandise prices when the saved total cannot be verified; saved delivery extras remain. These protections require the updated driver apps and receipt API. The updated Android driver app also saves each entered final item-row amount with the receipt, verifies that the rows add up to the merchandise total, and restores them when reopening the same verified items. Older receipts may contain only a combined total; do not infer individual amounts. This does not alter delivery rates or receipt completion rules. Do not edit an ordinary order into an owner-enrolled synthetic contact; that change is refused. Open Live Orders, find the correct order and click Edit Order. Change customer contact details, Address Line 1, Apartment / Unit, Buzz Code, City, Province, payment method, items or Additional Notes. Use Add Item and the item removal controls as needed. The editor requires customer name, phone, email, street address and at least one named item with a positive quantity. Click Save Changes and verify the updated order; the driver app receives changes on its next refresh. Cancel asks whether to discard the edits; cancelling the editor does not cancel the delivery. Delivered and cancelled orders cannot be edited. Saving an order edit also creates or updates the matching customer profile by phone, but does not rewrite other orders. Civic-address changes are verified. If the server says this customer identity requires verification, do not bypass the protection by substituting another phone number; stop and refer the case to the privacy administrator. For a delivery already underway, coordinate the change with the assigned driver. An existing Include welcome flyer — new customer (no charge) item is preserved when saving edits for the same customer, even if omitted from the edited basket. Its quantity stays one and its price stays $0. If you change the customer, eligibility is checked against that customer’s other non-cancelled orders. The flyer does not add a pickup stop.",
  },
  {
    id: "edit-timing",
    title: "Understand the dispatch timer while editing",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["docs/dispatcher-edit-pauses.md", "speedy-dispatcher/src/useOrderEditPause.ts", "speedy-dispatcher/src/App.tsx"],
    content: "Opening Edit Order before first dispatch starts a server-confirmed pause in dispatch waiting time. The Dispatch Wait display can show paused for editing. Save, cancel, leaving Live Orders, hiding/closing the browser tab or logout stops the pause. Only time before first dispatch is deducted; earlier waiting time is retained and overlapping editors are not double-counted. A disconnected editor's pause expires, and an unconfirmed pause shows a connection warning. Editing after dispatch does not change dispatch performance. This allowance affects dispatch timing and the acceptance warning, but does not reset order age or the 40-minute delivery warning. If the timer pause cannot be confirmed, do not assume the time was excluded.",
  },
  {
    // 2026-11-26: Customer suggestions close when focus leaves the search; selection and entered details are preserved.
    // 2026-11-27: Re-reviewed backend creation diagnostics; form, saved-address behavior and order creation rules remain unchanged.
    // 2026-12-24: Shortened the reminder to avoid the server’s comma-separated item expansion.
    id: "manual-order",
    title: "Create a telephone order",
    // 2026-11-26: Reviewed civic edits, explicit access clearing and saved-address selection.
    reviewedAt: "2026-12-31",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CREATE_MANUAL_ORDER",
    evidence: ["speedy-dispatcher/src/manualOrderReminder.ts", "speedy-dispatcher/src/useChristmasEve.ts", "src/utils/operationalDiagnostics.ts", "docs/order-flow-diagnostics.md", "speedy-dispatcher/src/addressFields.ts", "src/services/customerSavedAddress.service.ts", "speedy-dispatcher/src/customerAddressSelection.ts", "src/services/welcomeFlyer.service.ts", "speedy-dispatcher/src/CustomerAddresses.tsx", "src/controllers/customerAddress.controller.ts", "speedy-dispatcher/src/App.tsx", "src/controllers/order.controller.ts"],
    content: "On December 24 each year and December 31, 2026 only (America/Toronto), Create Manual Order starts with Item 1: Please remind customers stores are closed tomorrow. Enter the customer’s products starting at Item 2. The reminder is saved as an order item for the driver; it does not itself send a customer message. A reminder alone cannot be submitted. The dashboard banner has been removed. The reminder automatically expires at local midnight on December 25 or January 1, 2027 respectively; new drafts and submissions recheck the current date. Existing saved orders are unchanged. Changing the street, City or Province clears Apartment / Unit and Buzz Code in the form. Enter the correct access details for the new address before saving. This also applies in Add saved address and Edit address. Choosing a complete saved address copies that address’s own access details. Clearing an access field explicitly removes it when saved. Open Create Manual Order. Type the customer's name or phone and select the correct customer suggestion when available. Clicking elsewhere or moving focus outside that search field and its suggestions closes the list without clearing the details already entered. Continue typing in Customer Name or Customer Phone to search again. Verify name, phone, email and street address, City and Province; the current form requires these. Apartment / Unit and Buzz Code are optional separate fields. Choose Cash, Debit, Visa, Mastercard or E-Transfer. Enter item names and positive whole-number quantities, select matching suggestions when available, and use Add Another Item or Remove as needed. Review Additional Notes, Recurring Driver Notes and Dispatcher Notes (Internal), then click Create Manual Order. Wait for success and check the resulting order in Live Orders before retrying an uncertain submission. If the server says this customer identity requires verification, do not change the phone number to work around it; stop and refer the case to the privacy administrator. Cancel asks to discard a changed form. Dispatcher Notes for a selected customer save while typing, so cancelling the order form does not undo those note changes. The help assistant cannot submit orders. Saved addresses appears inline below the address, with no separate window to open. Add saved address starts with the currently displayed address; addresses are automatically labelled Address 1 through Address 20. Confirm Street address, Apartment / Unit, Buzz Code, City and Province, then Save address. Edit address changes only that saved entry. If it was already copied into a manual-order draft, select it again in Use saved address to copy the updated details. Default address can mark an entry as preferred when saving; to switch away from an existing default, choose another entry with Make default. Make default selects the preferred saved entry for Create Manual Order; a last-used profile address missing from the list takes priority so a recent delivery address is not lost. Remove address asks for confirmation; removing the default makes the oldest remaining address the default. Up to 20 addresses can be saved. The first address is automatically default. Successful new orders automatically add their delivery address and make it the default for next time. Reusing the same street, unit, city and province updates that entry and its buzz code instead of adding a duplicate. Previous addresses remain available. Failed orders do not save an address. If all 20 slots are full, the order and last-used profile address still save, but no saved entry is removed; manual-order success warns that the list is full. Profile edits do not rewrite the saved list. Existing orders never change when a saved address is edited or removed. Use saved address copies the chosen address and its unit/buzz code into the form. Review it before submitting. Add saved address saves immediately, independently of creating or cancelling an order. If the last-used profile address is missing from the saved list, it takes priority over an older default and remains available in Use saved address as Last-used profile address. Otherwise the saved default is copied. This includes addresses from orders created before automatic saving was added. After saving a new customer’s first non-cancelled order, the server automatically adds one Include welcome flyer — new customer (no charge) item. It appears in dispatcher and driver order details, costs $0 and requires no store pickup. This applies to manual, website and customer-app orders and uses the matching phone number’s order history, not the monthly loyalty count. Do not add it manually. A cancelled first order leaves the next order eligible. Existing orders are not changed retroactively.",
  },
  {
    // 2026-12-24: Previous-order loads normalize the old full reminder and its split Christmas Day row.
    id: "previous-order",
    title: "Load a customer’s previous or different previous order",
    reviewedAt: "2026-12-31",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CREATE_MANUAL_ORDER",
    evidence: ["speedy-dispatcher/src/manualOrderReminder.ts", "speedy-dispatcher/src/useChristmasEve.ts", "src/controllers/order.controller.ts", "src/services/welcomeFlyer.service.ts", "speedy-dispatcher/src/LoadPreviousOrder.tsx", "speedy-dispatcher/src/manualPreviousOrder.ts", "speedy-dispatcher/src/App.tsx"],
    content: "Loading either previous-order option keeps one store-closure reminder as Item 1 on December 24 each year and December 31, 2026 only (America/Toronto), followed by the copied products. Old reminders are shortened, including removing the separate Christmas Day row when it accompanies the reminder. A copied store-closure reminder and its paired legacy Christmas Day row are removed on other dates, including from midnight on January 1, 2027. This cleanup applies to the new draft; the original saved order stays unchanged. In Create Manual Order, first select the correct saved customer suggestion. Load Previous Order copies the latest usable basket's item names and quantities, plus its recognized payment method. Load Different Previous Order appears when a second different basket is found. Different means the items or quantities differ, not just payment, dates or item order. Review the displayed order number, items and delivery status; a previous order may have been cancelled or not yet delivered. Loading does not submit a new order or restore old prices, addresses or notes. Verify the current customer's address and notes, edit the basket as needed, then Create Manual Order. If history cannot load, use Try again or enter the items manually. If the copied basket includes Include welcome flyer — new customer (no charge), the server removes that system item when saving a repeat order and checks first-order eligibility again. Do not count the copied flyer as a product the customer requested.",
  },
  {
    // 2026-11-27: Re-reviewed connected backend diagnostics; staff controls, order rules and notification delivery semantics remain unchanged.
    id: "driver-assignment",
    title: "Assign a driver or change order priority",
    // 2026-11-12 TEC-04: Re-read assignment/notifier implementation after SDK transitive-dependency maintenance; controls, roles, acceptance checks and push semantics are unchanged.
    // 2026-12-28: Reviewed backend dependency patches. Assignment, driver acceptance, and alert delivery handling are unchanged.
    reviewedAt: "2026-12-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["src/services/duplicateOrderReview.service.ts", "docs/duplicate-order-review.md", "src/utils/driverRegistration.ts", "src/controllers/driverPresence.controller.ts", "src/utils/operationalDiagnostics.ts", "docs/order-flow-diagnostics.md", "speedy-dispatcher/src/App.tsx", "src/controllers/orderAssignment.controller.ts", "src/services/driverAssignmentNotification.service.ts", "src/config/firebase.ts", "docs/dispatch-reliability.md"],
    // 2026-12-27: Reviewed persistent duplicate holds and explicit staff resolution; earlier workflow safeguards retained.
    content: "For an order marked POSSIBLE DUPLICATE, compare the referenced order number and confirm with the customer whether another delivery was intended. If yes, use Select Driver and Assign to Driver. Successful staff assignment releases the saved review hold and records the review in Additional Notes. Selecting a driver alone, a failed assignment or unassigning does not release the hold. If it was an accidental repeat, use Cancel Order instead. In Live Orders, locate the order, choose an online driver from Select Driver and click Assign to Driver. Each driver's active order count is shown in the selector. Verify Assigned and the order status after saving. Choosing a name alone does not assign the order. The button stays disabled until a different driver is selected. Closed orders cannot be assigned. Changing Normal / High saves priority immediately. Assignment moves a new order to DISPATCHED; the driver still needs to accept it. On Android Driver 1.11, tapping a new assignment alert opens and accepts a current assigned order. Drivers can use Test Notification on Orders to check local sound and banners. A notification being sent is not proof that the driver saw it. Monitor acceptance and contact the driver or reassign if necessary. Check Staff for visibility and online status if a driver is missing.",
  },
  {
    // 2026-12-02: Rob priority has no unfinished-call limit; normal eligibility still applies.
    // 2026-11-27: Reviewed heartbeat timestamp tolerance and bounded location recalculation; Rob priority, capacity and manual controls remain unchanged.
    // 2026-11-27: Re-reviewed connected backend diagnostics; staff controls, order rules and notification delivery semantics remain unchanged.
    id: "auto-dispatch",
    title: "Turn automatic dispatch on or off",
    // 2026-12-28: Reviewed backend dependency patches. Driver eligibility, duplicate-order holds, and assignment alerts are unchanged.
    reviewedAt: "2026-12-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["src/services/duplicateOrderReview.service.ts", "docs/duplicate-order-review.md", "src/utils/driverRegistration.ts", "src/controllers/driverPresence.controller.ts", "src/utils/operationalDiagnostics.ts", "docs/order-flow-diagnostics.md", "speedy-dispatcher/src/App.tsx", "src/services/autoDispatchPickupPlan.service.ts", "docs/auto-dispatch-allocation-concurrency.md"],
    // 2026-12-27: Reviewed persistent duplicate holds and explicit staff resolution; earlier workflow safeguards retained.
    content: "A new customer submission matching an active order is accepted as a separate order after the existing short duplicate blocker expires, but is marked POSSIBLE DUPLICATE and held for dispatcher review. Auto Dispatch will not assign it. Confirm with the customer and manually assign or cancel it in Live Orders. Editing notes, restarting the server, changing Auto Dispatch or closing the earlier order does not release this hold. Only orders recorded by the updated backend can be matched; historical orders are not inferred. Telephone orders remain unchanged. Open Show more and find Auto Dispatch. Use Turn Auto Dispatch On or Turn Auto Dispatch Off, then check the saved ON/OFF status. This is a shared server setting, not just a sound preference for this browser. Automatic dispatch considers newly created eligible, unassigned orders and requires a verified delivery map location and an active, visible, online driver with fresh GPS. While Rob Driver priority is enabled, every eligible new automatic call goes to Rob whenever he is eligible, regardless of the number of unfinished calls. If Rob is offline or otherwise ineligible, normal closest-driver allocation applies. Manual assignment remains available. Android Driver 1.11 requests assignment alerts even when the app appears open, including during a switch to Maps. Otherwise it chooses by the configured travel-time estimate directly to the customer; item pickup types and pickup stops do not determine that selection. Live Traffic controls whether the estimate uses Google traffic or coordinates. A fresh location update at the same position does not interrupt assignment. If a driver moves during calculation, the system briefly recalculates, up to three total attempts. If it still cannot assign the order, it remains available for manual assignment. Switching it on is not a promise that all existing waiting orders will immediately be assigned. If an order remains unassigned, check its address/map warning and driver availability and use manual assignment when appropriate.",
  },
  {
    // 2026-11-10: Customer token changes are order-authenticated and fenced against deletion; staff controls, receipt rules and driver notifications stay unchanged.
    // 2026-11-10 re-review: Public HMAC notification references replace UUID access capabilities; no staff lookup, control, role or deletion-completion step changes.
    // 2026-11-27: Re-reviewed connected backend diagnostics; staff controls, order rules and notification delivery semantics remain unchanged.
    // 2026-12-14: Website tracking and server out-for-delivery alerts show the assigned driver’s first name; lifecycle and receipt requirements are unchanged.
    id: "order-lifecycle",
    title: "Understand statuses, receipts and late-order warnings",
    // 2026-12-14: Card confirmations now preserve the actor; Christmas Cards provides staff reporting. Delivery and receipt behavior is unchanged.
    // 2026-12-10: All drivers can use the optional Christmas card API for assigned orders; shared decisions suppress duplicate cards. Dispatcher controls, delivery lifecycle and receipts are unchanged.
    // 2026-10-29: Website verification runs before creation; staff lifecycle and timers remain unchanged.
    // 2026-11-12 TEC-04: Dependency changes preserve Firebase Messaging imports and generic customer push behavior; no lifecycle, receipt, role or privacy guard changes.
    // 2026-12-28: Reviewed backend dependency patches. Order transitions, receipt checks, and customer alerts are unchanged.
    reviewedAt: "2026-12-28",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["src/services/duplicateOrderReview.service.ts", "docs/duplicate-order-review.md", "src/services/christmasCard.service.ts", "src/controllers/christmasCard.controller.ts", "docs/christmas-card-campaign.md", "src/utils/operationalDiagnostics.ts", "docs/order-flow-diagnostics.md", "src/controllers/driverAction.controller.ts", "src/services/loyalty.service.ts", "src/utils/customerNotificationReference.ts", "src/services/customerNotificationToken.service.ts", "src/services/customerOrderNotification.service.ts", "src/utils/customerDriverName.ts", "src/controllers/order.controller.ts", "website/src/js/tracking.js", "docs/reviewer-synthetic-orders.md", "src/services/syntheticOrderSafety.service.ts", "src/controllers/receipt.controller.ts", "speedy-dispatcher/src/App.tsx", "docs/order-status-state-machine.md", "docs/dispatcher-edit-pauses.md", "src/middleware/websiteVerification.ts"],
    // 2026-12-27: Reviewed persistent duplicate holds and explicit staff resolution; earlier workflow safeguards retained.
    content: "POSSIBLE DUPLICATE orders remain NEW ORDER in Live Orders until staff review and assign or cancel them. A matching order is a warning, not proof that the customer made a mistake. Until December 26, 2026 midnight Toronto, every driver using the updated Android or iOS driver app could receive a card reminder on their assigned delivery and confirm Yes or No after completing it. Card records are shared across drivers: a recorded Yes suppresses later reminders for that customer, including matching phone numbers. No leaves a later delivery eligible. New card confirmations preserve the signed-in driver and date; administrators and dispatchers review recipients under Show more > Christmas Cards. From December 26 midnight Toronto, the backend disables new Christmas card reminders and Yes/No confirmations in existing driver apps. Previously saved cards and the December staff report remain available. The Check Christmas card history button can remain until January 1 but cannot record a new confirmation. Refresh an already-open order or reopen the app to clear a stale reminder. Card confirmation does not change delivery completion or the receipt. Older app versions require an update to show this feature for other drivers. If a driver loses the Delivered confirmation, the same assigned driver can retry: the server confirms an already completed order without changing its delivery time or adding loyalty credit again. A new completion and its existing eligible loyalty credit save together. This does not change reward eligibility, pricing or card surcharges. If the app still cannot confirm completion, check the exact order in Delivered History; disappearance from Live Orders alone is not proof of delivery. An owner-enrolled synthetic test order is cancelled before it becomes visible to dispatch. Its cancellation reason says no purchase or delivery. It must not be assigned, purchased, given a receipt or marked delivered; the receipt endpoint also refuses this protected source. Enrollment and closing use the protected owner-only API, not a dispatcher button. Closing/expiry refuses further test orders; it never converts them to real deliveries. Ordinary order rules remain unchanged. The normal lifecycle is PLACED (shown as NEW ORDER), DISPATCHED, ACCEPTED, OUT_FOR_DELIVERY and DELIVERED. Assignment dispatches the order; the assigned driver accepts it. OUT_FOR_DELIVERY and DELIVERED require a saved valid digital receipt. Driver-created digital receipts are the final-total record, not the initial estimated totals. Staff cannot skip these steps or reopen DELIVERED/CANCELLED orders. If RECEIPT_REQUIRED appears, have the assigned driver complete the digital receipt workflow. Live Orders marks unaccepted orders at 5+ minutes, allowing for recorded pre-dispatch editing pauses, and shows Delivery overdue (40+ min) using time from creation. These warnings call for checking progress, not proof of the cause of a delay. Website tracking shows the assigned driver’s first name alongside the existing total when the order is out for delivery. Server-sent out-for-delivery alerts also name that driver when available and ask the customer to open the app for the total. Missing names use the generic message. Existing Android versions may still show generic wording while the app is open. Do not treat a push as proof that the customer saw the current driver, status or total. The help assistant cannot inspect the order, mark it delivered or guarantee an arrival time.",
  },
  {
    id: "cancel-order",
    title: "Cancel an active order",
    reviewedAt: "2026-12-27",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["src/services/duplicateOrderReview.service.ts", "docs/duplicate-order-review.md", "speedy-dispatcher/src/App.tsx", "docs/order-status-state-machine.md", "src/controllers/order.controller.ts", "src/services/loyalty.service.ts", "docs/loyalty-cancellation.md"],
    // 2026-12-27: Reviewed persistent duplicate holds and explicit staff resolution; earlier workflow safeguards retained.
    content: "For a POSSIBLE DUPLICATE warning, compare the referenced order number and confirm with the customer which delivery they intended before cancelling. Cancelling the held order ends its review hold; cancelling the earlier referenced order does not automatically release the held order. Open Live Orders, confirm the order number and customer, then Cancel Order. Enter the optional cancellation reason and confirm the second prompt. Cancelling either prompt leaves the order unchanged. A confirmed cancellation retains the order in history as CANCELLED and does not count it as a completed delivery or toward loyalty. If this order used a free-delivery reward recorded by the updated backend, cancellation restores that reward once to the original customer, including across a month change. It does not add a completed delivery. Older orders without a recorded redemption need owner review; notes alone are not proof. Delivered and already cancelled orders cannot be cancelled again or reopened through this interface. Coordinate with the assigned driver when a delivery is underway. Cancelling an order does not itself establish a refund, fee or payment-reversal policy; check with the owner for those decisions.",
  },
  {
    id: "saved-notes",
    title: "Use order notes, recurring driver notes and internal notes",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CUSTOMERS",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/services/recurringDriverNotes.service.ts", "speedy-dispatcher/src/manualOrderNotes.ts"],
    content: "Additional Notes belong to one order. Recurring Driver Notes are reusable driver-visible instructions for manually entered orders, limited to 1000 characters; the manual order saves a snapshot and can update the customer's saved recurring notes. Customer-app orders do not automatically inherit those recurring notes. Dispatcher Notes are internal staff notes, shown as Dispatcher Warning on live orders. Open Show more > Customers > Edit to change the saved notes, then Save. Changing saved notes does not rewrite existing order snapshots. In Create Manual Order, Dispatcher Notes (Internal) for a selected customer save as you type, independently of submitting or cancelling the order. Verify important changes in the saved customer profile. Avoid putting internal staff warnings into driver-visible instructions.",
  },
  {
    id: "daily-checklist",
    title: "Use the separate daily checklist",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DISPATCHER_CHECKLIST",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/controllers/dispatcherChecklist.controller.ts"],
    content: "For current expectations and consequences, use Dispatcher Standards. The current dispatcher also still has Show more > Daily Responsibilities, a separate Daily Dispatcher Responsibilities checklist. Check Business date and Today's Checklist. Mark Done records the dispatcher and timestamp for that task; Update Timestamp records another completion time for a completed item. Required Completed and Daily Status summarize the recorded checklist, and Checklist History shows previous dates. Refresh Checklist reloads the information. Completing a checklist item does not edit or publish a Dispatcher Standard. The help assistant cannot read the current tasks, mark them done or decide which tasks the owner currently requires; ask the owner if the checklist and published standards differ.",
  },
  {
    // 2026-11-23: Re-reviewed for the iOS history companion; both mobile apps use the same driver-only API. Dispatcher controls remain unchanged.
    id: "order-history",
    title: "Search delivered and cancelled order history",
    reviewedAt: "2026-11-23",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DELIVERED_HISTORY",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/controllers/orderList.controller.ts", "src/controllers/driverHistory.controller.ts"],
    content: "Open Show more > Delivered History. In Order History, enter at least 2 characters in Search Customer using a name, phone number or street address, then Search. The search covers saved history with the selected driver and date filters, not only the current page. Leave driver and date filters clear to search all dates and drivers. Use Filter by Driver, Start Date and End Date to narrow results. Clear Search removes the text search; Clear Filters resets the driver/date filters. Refresh History reloads results. Use the page controls for more matches. Check the assigned driver, status and timestamps on the correct order. Delivered and cancelled records are closed: this screen does not edit, reassign or reopen them. The separate Android and iOS driver My Delivery History feature requires the updated app and backend. It shows only that signed-in driver’s completed deliveries, with From and To dates based on delivery completion in Guelph local time and Previous/Next pages. It cannot change deliveries. Dispatcher history controls and their existing date behaviour are unchanged.",
  },
  {
    id: "address-verification",
    title: "Resolve delivery-address and map warnings",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["docs/delivery-location.md", "speedy-dispatcher/src/App.tsx", "src/services/autoDispatchPickupPlan.service.ts"],
    content: "Delivery address checks use Address Line 1, City, Province and Canada. Enter a consistent Ontario civic address; unit and buzz code have separate optional fields, and delivery forms do not require a postal code. Rejected or contradictory addresses need correction with the customer. This address verification does not establish business service-area or pricing policy and has no distance-radius restriction. If the geocoding provider is unavailable, an order may be saved as NEEDS_REVIEW without verified coordinates. Live Orders shows Map location could not be verified and Driver Location lists active orders needing map review. Verify the address before relying on map placement. Automatic dispatch requires verified coordinates; the help assistant cannot verify or repair a live order's location.",
  },
  {
    id: "dispatcher-performance",
    title: "Review dispatcher timing and attribution",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN"],
    destination: "DISPATCHER_PERFORMANCE",
    evidence: ["speedy-dispatcher/src/DispatcherPerformance.tsx", "src/controllers/dispatcherPerformance.controller.ts", "docs/dispatcher-edit-pauses.md"],
    content: "Administrators open Show more > Dispatcher Performance. Select dates, dispatchers and order-source groups, then Apply or Refresh Performance. Longer than five minutes filters to dispatch waits strictly greater than five minutes and applies immediately with the other filters. Recorded editing before first dispatch is deducted; editing after first dispatch does not alter the metric. Review Performance by Dispatcher, Dispatch Time by Order Source, Daily Dispatch Trend and Order-by-Order Evidence. Data Coverage separates automatic, driver, unattributed and undispatched activity; do not attribute all orders to a dispatcher. Historical missing measurements remain blank rather than becoming zero. Coverage has its own broader scope described on the page, so it need not equal the filtered performance total.",
  },
  {
    id: "christmas-cards",
    title: "Christmas cards: recipients, missing confirmations and drivers",
    reviewedAt: "2026-12-26",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CHRISTMAS_CARDS",
    evidence: ["speedy-dispatcher/src/ChristmasCards.tsx", "src/services/christmasCardReport.service.ts", "src/services/christmasCard.service.ts", "src/routes/christmasCardReport.routes.ts"],
    content: "Open Show more > Christmas Cards. The December 2026 list covers customers with orders placed from December 1 midnight Toronto time through the displayed time, ending January 1. All customers, Received a card and No card recorded filter the list. Search finds a name, phone, address or driver; press Search to apply. Refresh cards reloads current records; Previous and Next change pages. The totals cover the entire campaign list, regardless of the filter or search. Repeat orders and profiles sharing a phone number are grouped together, using the latest order name and address. Cancelled orders are included and counted separately from delivered orders. Erased and protected synthetic reviewer orders are excluded. A recorded Yes shows Received a card, the driver, the confirmation date and order number. No card recorded means no saved Yes, not proof that no physical card was handed out. Before the December 26 midnight Toronto cutoff, Yes/No confirmations preserved the signed-in driver's ID and name automatically; retries cannot replace the original actor or date. Historical delivery record means attribution reconstructed from the assigned driver on the earlier order. This screen is read-only and does not send messages or change delivery, card decisions or receipts. Christmas card reminders and new Yes/No confirmations are disabled from December 26 midnight Toronto. Existing card records, attribution and the full December reporting window remain available. No driver app update is needed to stop reminders; the locally dated Check Christmas card history button can remain until January 1, but cannot record a new confirmation. The help assistant cannot read the live customer list or card counts.",
  },
  {
    id: "customer-follow-ups",
    title: "Handle a customer’s request for help",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CUSTOMER_FOLLOW_UPS",
    evidence: ["speedy-dispatcher/src/CustomerCare.tsx", "src/services/deliveryCheckIn.service.ts"],
    content: "Open Customer Follow-ups. Waiting for follow-up shows requests about completed deliveries; the badge counts waiting requests. Check the order number, customer and message, and use the phone link to contact the customer. After following up, enter what happened in How was this handled? (3–1000 characters), then Handled. This records the resolution note, staff member and handling time; it does not send a reply, issue a refund or change the delivery status. Select Handled to review completed follow-ups, or Waiting for follow-up to return to the queue. Use Previous/Next for pages and Refresh to reload; the queue normally checks every 15 seconds. If a refresh error appears, displayed requests may be stale.",
  },
  {
    id: "catalog",
    title: "Find, categorize, edit or deactivate catalog items",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CATALOG",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/controllers/item.controller.ts", "src/constants/pickupTypes.ts"],
    content: "Open Show more > Catalog. Search by name, brand, category or source, choose All items / Active only / Inactive only and Pickup Type, then Search. Use 25/50/100 per page and First/Previous/Next/Last for more results. Items with Pickup Type UNKNOWN stay in Catalog but are hidden from order searches and AI catalog suggestions. To show one, set the correct Pickup Type and keep it Active. The row's Pickup Type dropdown saves immediately; Edit opens name, type, brand, size, category, source and Active fields, then Save or Cancel. Deactivate asks for confirmation and hides the item without deleting history; Edit and Active can reactivate it. Search first to avoid duplicates. Created by means the original creator; Unknown in that column means missing historical attribution and is different from Pickup Type UNKNOWN. Refresh Catalog reloads results.",
  },
  {
    id: "pickup-locations",
    title: "Maintain pickup locations and routing priority",
    reviewedAt: "2026-12-25",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "PICKUP_LOCATIONS",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/controllers/pickupLocation.controller.ts", "src/services/pickupStoreRouting.service.ts", "src/services/pickupLocationHours.service.ts", "src/services/businessHours.service.ts", "src/controllers/business.controller.ts"],
    content: "Open Show more > Pickup Locations. To add a location, enter Location Name, Select Pickup Type, Routing Priority, Street Address, City, Province and valid Latitude/Longitude; Postal Code is optional here. Choose Active and Add Pickup Location. Use a saved row's Edit, Save or Cancel to revise it. Deactivate asks for confirmation; inactive locations are excluded from pickup selection. Routing Priority applies to pickup-store selection and is different from an order's Normal/High priority. A saved active store is not a guarantee it is open or eligible at arrival. Refresh Locations reloads records; it does not call Google to refresh hours. Pickup-store regular and special hours are fetched together at most once every fourteen days per active store, including after failures or server restarts. Speedy Sweeties opening hours refresh daily at 3 a.m. Toronto time; website and app checks use the saved schedule and local time. For the owner-requested Christmas 2026 closure, new online orders are blocked from December 25 until December 26 at 10:00 a.m. Toronto time, even if Google hours say open or the hours database is unavailable. The website and customer apps show the reopening time. The override expires automatically at that exact time and normal saved hours resume; it does not repeat next year. Existing orders and dispatcher manual-order controls are unchanged. Same-day Google edits are picked up at the next scheduled refresh; pickup-store special hours expire after seven days, then regular hours apply until the next refresh. There is no new refresh-hours button. The current screen does not provide an opening-hours editor: ask the administrator to investigate incorrect store hours rather than inventing a button. The help assistant cannot supply unverified coordinates or change a live location.",
  },
  {
    id: "driver-location",
    title: "Read driver GPS and compare pickup routes",
    // 2026-11-03: One directly mounted map preserves pins, previews and GPS controls.
    reviewedAt: "2026-11-03",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DRIVER_LOCATION",
    evidence: ["speedy-dispatcher/src/App.tsx", "speedy-dispatcher/src/RoutingPreviewEnhancerOriginalPins.tsx", "src/controllers/routingPreview.controller.ts"],
    content: "Open Driver Location. Driver GPS and active delivery locations refresh every 3 seconds. Driver GPS Details shows GPS status, Updated, Accuracy, Speed and active Orders; No GPS or an old update is not a confirmed live location. In the Routing Previewer, hover an order pin to compare driver ETAs and pickup-store recommendations. Click an order pin to keep the preview open; click the map or close the popup to clear it. Refresh ETA requests an updated estimate; previews may otherwise be cached. The preview includes selected pickup stops and the final customer leg and flags unknown item types or no eligible open store. It is an estimate, not a delivery promise or an assignment action. Assign the driver in Live Orders. Active orders requiring map-location review are listed separately.",
  },
  {
    id: "live-traffic",
    title: "Switch between traffic and coordinate route estimates",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DRIVER_LOCATION",
    evidence: ["speedy-dispatcher/src/App.tsx", "speedy-dispatcher/src/RoutingPreviewEnhancerOriginalPins.tsx", "src/services/autoDispatchPickupPlan.service.ts"],
    content: "Open Show more > Live Traffic. Turn Live Traffic On enables Google traffic-aware routing, which may be billable. Turn Live Traffic Off makes new routing calculations use coordinate-based estimates without new Google Routes requests. Check the saved ON/OFF status and the routing-mode notice in the map preview. This is a shared server setting. Turning traffic off does not mean all Google services or the map are disabled or free. Route estimates and automatic dispatch use the configured routing mode, but the map preview includes pickup stops while automatic driver selection estimates the direct customer leg. Neither mode guarantees the real arrival time.",
  },
  {
    // 2026-11-09 S4 credential re-review: owner-only revocation is API-only; privacy-request UI/D1-D3 steps stay unchanged.
    // Additional evidence: docs/s4-exposed-credential-revocation.md,
    // src/services/syntheticCredentialRevocation.service.ts and tests/syntheticCredentialRevocation.database.test.js.
    // 2026-11-10: Customer token changes are order-authenticated and fenced against deletion; staff controls, receipt rules and driver notifications stay unchanged.
    // 2026-11-10 re-review: Public HMAC notification references replace UUID access capabilities; no staff lookup, control, role or deletion-completion step changes.
    id: "privacy-requests",
    title: "Review and complete a verified privacy deletion request",
    reviewedAt: "2026-11-10",
    roles: ["ADMIN"],
    destination: "PRIVACY_REQUESTS",
    evidence: ["src/utils/customerNotificationReference.ts", "src/services/customerNotificationToken.service.ts", "src/services/customerOrderNotification.service.ts", "docs/reviewer-synthetic-orders.md", "docs/s4-unused-policy-address-recovery.md", "src/services/syntheticOrderSafety.service.ts", "src/controllers/syntheticOrderSafety.controller.ts", "src/routes/orders.ts", "src/validators/order.validator.ts", "scripts/s4ReviewerEnrollmentBrowser.js", "tests/s4ReviewerEnrollmentBrowser.test.js", "tests/syntheticReviewerMailboxConfig.test.js", "tests/reviewerOrderSafety.database.test.js", "speedy-dispatcher/src/PrivacyRequests.tsx", "speedy-dispatcher/src/privacyRequest.ts", "src/routes/privacy.routes.ts", "src/services/privacyDelivery.service.ts", "tests/privacyDelivery.test.js", "src/services/privacyDeletion.service.ts", "src/services/privacyIntakeGrant.ts", "speedy-dispatcher/src/PrivacyIntake.tsx", "src/services/privacyRecoveryJournal.ts", "src/services/privacyRecoveryS3.ts", "src/services/privacyRecoveryConfiguration.ts", "src/services/privacyRecoveryMaintenance.ts", "src/services/privacyRecoveryRetirement.ts", "src/services/privacyRecoveryOperator.ts", "scripts/privacyRecoveryOperator.cjs", "docs/account-deletion.md"],
    content: "Protected reviewer enrollment is a separate owner-ADMIN workflow: enter the private synthetic profile once, validate it without creating a policy, order or email, and reuse that same in-memory profile only for a separately authorized one-use enrollment. The server repeats the privately configured exact mailbox, expiry and Customer-collision checks during enrollment; a missing, invalid or mismatched mailbox fails closed, and a safe refusal category is not permission to retry, weaken the mailbox rule or alter a Customer. Synthetic reviewer profiles cannot use the lost-credential intake exception. Normal fresh-code recovery remains subject to the same enrolled destination, expiry and shared email budget. Reviewed lost-credential intake is Robert-only and requires the active ADMIN session and privacy allowlist. Open Reviewed lost-credential intake, enter the exact existing Customer and source Order IDs, First receipt of this request (the request-received date and time, not the purchase receipt date), Opaque private review reference (no names or proof documents), and Agreed email for this privacy request. Use only the adopted earlier-verified-email/continuity route or Robert's genuine prior personal recognition supported by an existing exact person/record link. New-email codes, familiar names, addresses and order details alone do not prove historical ownership. Stop for sharing, reassignment, ownership or authority conflicts. For Earlier verified email binding and same-customer continuity, also enter Earlier independently verified challenge ID. Complete the three evidence confirmations before Preview intake scope (no message or request). Changing an intake field clears the preview and any displayed recovery reference. Issue private one-use recovery reference (no email) also sends no email or request; the customer privately redeems it for one email, a ten-minute/five-attempt code and explicit request confirmation. The reference expires after 24 hours and is invalidated by changed scope or approver eligibility. Keep references out of URLs, logs, notes and screenshots; use Clear private reference from this screen after private handoff. Intake never rebinds contacts or authorizes fulfillment. Administrators open Privacy requests and select Load / refresh requests. General dispatcher access is insufficient. Use Load more requests when offered to see the next page. Check the request status and its individual 30-calendar-day due date; overdue means the recorded due date has passed, not that deletion completed automatically. Select the request and use Preview affected records (no deletion) to inspect the verified source order, linked/active orders, unlinked candidates, identity conflicts, removals, retained financial fields and external systems. Preview does not delete anything. Do not continue while active orders, unlinked candidates or identity conflicts remain. Confirm the adopted policy reference, document a business/legal justification without customer details, enter the applicable tax-year end and financial retain-until date, and review the server-calculated audit and anti-reactivation review dates. The screen explains that these are review dates, not automatic deletion dates or minimum retention periods. Confirm and begin fulfillment is irreversible and is rejected while fulfillment is disabled, the request is on hold, the preview is stale, or the retention decision is invalid. Privacy changes also stop if protected recovery history is unavailable, incomplete or has an unfinished operation; do not bypass that stop or repeatedly retry an uncertain result. Refer it to the privacy operator. A restored database must stay offline until decision reconciliation and external-copy review are complete. After database fulfillment, verify each listed external system and use Record verified external outcome; do not invent an expiry or evidence reference. Confirm completion only after all eligible deletion and external handling is verified. Completion makes the result available through authenticated in-app status and does not send an email or SMS. A request received, provider-accepted message, preview or database fulfillment alone is not completed deletion.",
  },
  {
    id: "order-alarms",
    title: "Enable and acknowledge order alarms",
    reviewedAt: "2026-10-26",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["speedy-dispatcher/src/IncomingOrderAlarmPanels.tsx", "speedy-dispatcher/src/useIncomingOrderAlarm.ts", "docs/dispatcher-edit-pauses.md"],
    content: "Open Show more > Alarm. Turn Alarm On enables new-order and overdue-acceptance sound/popups for this browser; Enable Sound unlocks browser audio and Test Alarm tests it without creating an order. New-order sound repeats every 10 seconds until Acknowledge; View Orders opens Live Orders. Acknowledging does not assign a driver. The Driver has not accepted — 5+ minutes alert repeats every 30 seconds while waiting and clears when accepted or cancelled; contact the driver or assign another driver. The acceptance timing allows for recorded pre-dispatch editing pauses. Turning Alarm Off disables these sounds and popups on this browser, not automatic dispatch. The help assistant cannot hear whether audio is working.",
  },
  {
    id: "bnd-alerts",
    title: "Respond to B&D waiting-call alerts",
    reviewedAt: "2026-10-26",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "LIVE_ORDERS",
    evidence: ["speedy-dispatcher/src/BndOrderAlertPanels.tsx", "speedy-dispatcher/src/useBndOrderAlerts.ts", "speedy-dispatcher/src/bndStatusPolling.ts"],
    content: "Open Show more > B&D Alerts. Enable B&D Sound if browser audio needs enabling. A waiting-call popup lists order numbers and repeats sound every 10 seconds. Open or claim the call in B&D itself; the alert clears after the next successful check. This dashboard does not claim a B&D call for you. Turn B&D Alerts Off silences sound/popups for the current session; they turn on again at the next login. Checks pause outside the hours displayed by the monitor. If monitoring is interrupted or login needs attention, any displayed waiting calls are last-known information; check B&D directly and ask the administrator to investigate. Silencing browser alerts does not switch off the separate B&D email setting.",
  },
  {
    id: "bnd-emails",
    title: "Control B&D email notifications",
    reviewedAt: "2026-12-09",
    roles: ["ADMIN"],
    destination: "LIVE_ORDERS",
    evidence: ["speedy-dispatcher/src/BndEmailControls.tsx", "src/routes/bndAlerts.routes.ts", "src/services/bndEmailAlerts.service.ts", "docs/bnd-alerts.md", "tests/bndEmailAlerts.test.js"],
    content: "Administrators open Show more > B&D Emails and use Turn B&D Emails On or Turn B&D Emails Off. Check the displayed recipients and saved state. Alerts go only to the configured Gmail mailbox; the former Hotmail recipient has been removed. This separate server setting sends one alert per waiting order to the displayed recipients during B&D's published opening hours and can work while the dispatcher page is closed. Previously sent alerts are not sent again when the recipient changes. The control does not edit the recipient; the owner must arrange configuration changes. If the expected Gmail address is missing, ask the owner to check its configuration. An owner-requested email titled TEST ONLY — B&D email delivery check is a delivery test: no order was created and there is nothing to collect. It is separate from normal waiting-order alerts and can arrive even when those alerts are off. There is no delivery-test button in Dispatcher; ask the owner to investigate delivery problems. Provider acceptance does not confirm inbox delivery. Browser B&D Alerts and browser sound are separate controls. If Email setup needs attention or a loading/saving error appears, have the administrator check configuration; an unknown setting is not proof that emails are off. The help assistant cannot change the setting, inspect delivery or guarantee that an email reached the recipient.",
  },
  {
    id: "customer-retention",
    title: "Find customers who have not ordered recently",
    reviewedAt: "2026-11-26",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "CUSTOMER_RETENTION",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/controllers/customer.controller.ts", "src/jobs/retention90.job.ts", "src/services/retentionSms.service.ts"],
    content: "Open Show more > Customer Retention. Choose All Customers, Active 0–29 Days, 30+ Days, 60+ Days or 90+ Days. The 30+ and 60+ filters include the older groups too. Search by name, phone, email, address or notes. Review Last Order, Days Since, Completed Orders and Status. Call, Text and Email open the corresponding device application; clicking is not proof that a message was sent. Email appears only when an email is recorded. View History shows up to the 20 most recent stored orders; Hide History or Close History closes it. Refresh Retention reloads the data. This screen does not define a discount, automatically send a campaign or establish permission to contact someone; follow the owner's confirmed procedure. A separate scheduled 90-day SMS job defaults to draft-only mode. Sending requires administrator configuration, a start date and batch limit; this screen does not enable it. Provider acceptance is not confirmed delivery. STOP replies suppress future scheduled messages, and uncertain attempts are held for administrator review rather than automatically retried.",
  },
  {
    id: "driver-stats",
    title: "Review driver delivery statistics",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DRIVER_STATS",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/controllers/driverStats.controller.ts"],
    content: "Open Show more > Driver Stats. Select drivers in Filter by Driver, set Start Date and End Date, then Apply Filters. Select All, Clear and Clear Filters adjust the selection; Refresh Stats reloads results. The statistics concern completed deliveries and include historical drivers, so a past driver can remain in reporting while hidden from live dispatch. Read the selected date range and available timing samples before comparing drivers. Driver Stats is separate from administrator-only Dispatcher Performance, which measures dispatch work. The help assistant cannot retrieve live totals or infer why a particular driver was slow.",
  },
  {
    id: "growth",
    title: "Read the Growth Command Centre",
    reviewedAt: "2026-11-11",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "GROWTH_COMMAND_CENTRE",
    evidence: ["speedy-dispatcher/src/GrowthCommandCentre.tsx", "src/controllers/growthDashboard.controller.ts", "src/services/growthDashboard.service.ts", "website/src/js/order-attribution.js", "speedy-dispatcher/src/App.tsx"],
    content: "Open Show more > Growth. Choose Last 7 days, Last 30 days, Last 90 days or Start date and End date, then Apply. Review completed orders, new/returning customers, second-order conversion, order sources, campaigns, trends, busiest times and operational timing. Comparisons use the displayed previous period. Data Confidence shows coverage for missing customer links, receipts, timestamps and source/campaign tags; blanks or unknown attribution are not confirmed zero performance. Future website orders can carry broad traffic-source categories in the existing campaign rows. These are best-effort browser referrer, allowlisted link tags or advertising click-tag presence, retained for up to 30 minutes in a tab; they are not verified Google Analytics attribution. Empty tags are unknown, and older orders are not backfilled. Compare Completed with Orders in each row; a submitted order is not a fulfilled delivery. Source/campaign tag coverage does not prove accuracy or causation. Delivery Fees Recorded totals the delivery-charge field on completed digital receipts. Receipt Sales Total includes purchased items and is not Speedy Sweeties profit. The help assistant can explain the screen but cannot read its current figures or claim a campaign caused a sale.",
  },
  {
    id: "check-in-results",
    title: "Interpret Sweetie Check-In results",
    reviewedAt: "2026-11-30",
    roles: ["ADMIN"],
    destination: "GROWTH_COMMAND_CENTRE",
    evidence: ["speedy-dispatcher/src/CustomerCare.tsx", "src/services/deliveryCheckIn.service.ts", "src/routes/deliveryCheckIn.routes.ts", "speedy-dispatcher/src/App.tsx"],
    content: "Administrators open Show more > Growth to see Sweetie Check-In results for the displayed dates. Refresh results reloads those cards. Help requests and Handled refer to requests received in the period; Still waiting covers all dates. Average time to handle includes closed hours. Google review clicks count clicks, not confirmed posted reviews. Share button used and reported shares/link copies do not prove receipt of a shared link. First-time customers ordering again counts linked customers with a second completed delivery by period end; newer customers have had less time to return. These results do not prove that check-ins caused repeat orders. Use Customer Follow-ups to handle an individual support request.",
  },
  {
    id: "qr-tracking",
    title: "View QR campaign scan counts",
    reviewedAt: "2026-10-24",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "QR_TRACKING",
    evidence: ["speedy-dispatcher/src/App.tsx", "src/app.ts"],
    content: "Open Show more > QR Code Tracking. The table lists Campaign, Total Scans, QR Link and Stats Link for configured printed marketing campaigns. Refresh QR Stats reloads the counts. Use the displayed QR Link when referring to that campaign's tracking destination; this screen does not create or edit a campaign. A scan count is not a unique-customer, placed-order or revenue count. Use Growth and its attribution coverage for recorded order-source/campaign results. The help assistant cannot read current scan totals.",
  },
  {
    id: "receipts",
    title: "View a receipt or prepare a receipt email",
    // 2026-11-26: Final receipt saves now reject all roles after delivery/cancellation; viewing and email drafts remain available.
    // 2026-11-26: Receipt item review and serialized dispatch edits; rates and loyalty rules unchanged.
    reviewedAt: "2026-12-02",
    roles: ["ADMIN", "DISPATCHER"],
    destination: "DELIVERED_HISTORY",
    evidence: ["src/services/receiptItems.service.ts", "src/controllers/receipt.controller.ts", "speedy-dispatcher/src/App.tsx", "speedy-dispatcher/src/receiptEvidence.ts", "src/services/privacyDeletion.service.ts"],
    content: "Once an order is Delivered or Cancelled, driver receipt saves are rejected, including delayed or repeated requests. Saved amounts and notes remain unchanged by those requests. Dispatchers and administrators cannot use the receipt-save endpoint, and this workflow has no correction override. Viewing a saved receipt and preparing a receipt email remain available. When dispatch changes items after a driver enters prices, the updated driver apps clear prices for removed or replaced rows and show Review item prices. The driver must review the current items and enter any replacement prices before saving. If dispatch changes items again before receipt submission, the server rejects the updated app’s stale receipt and asks for another review. Driver iPhone receipt edits restore saved extra-stop and distance charges; changing an item price alone preserves those charges. Reopening an older receipt or one whose items changed requires re-entering merchandise prices when the saved total cannot be verified; saved delivery extras remain. These protections require the updated driver apps and receipt API. The updated Android driver app also saves each entered final item-row amount with the receipt, verifies that the rows add up to the merchandise total, and restores them when reopening the same verified items. Older receipts may contain only a combined total; do not infer individual amounts. This does not alter delivery rates or receipt completion rules. Open Show more > Delivered History and find the correct order. Scroll across to Final Receipt. View opens a text receipt in a browser alert; No receipt means no saved digital receipt is shown. Send opens your device's email application with the order's customer email, subject and receipt text filled in. It does not send an email automatically: review the draft and send it from your email application. Send is disabled when the order has no email. The text uses the saved item descriptions, quantities and prices, delivery/service charge, tax/fees and grand total. Recognized extra-stop and distance-surcharge evidence comes from the original receipt note or its retained structured copy. After verified privacy fulfillment, a retained financial receipt can keep required transaction evidence while customer identity, arbitrary receipt notes and operational details are removed. Verify the saved breakdown before using it; do not invent a price, tax or fee. The help assistant cannot retrieve, correct or send a receipt.",
  },
];

export const helpArticlesForRole = (role: string): HelpArticle[] =>
  dispatcherHelpKnowledge.filter((article) => article.roles.includes(role as HelpRole));
