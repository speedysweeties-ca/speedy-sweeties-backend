# Auto-Dispatch: Closest Online Driver

## Current rule

After a new order commits, `src/controllers/order.controller.ts` calls
`autoDispatchCreatedOrderWithPickupPlan(orderId)`. The legacy function name is
retained for compatibility, but automatic assignment no longer reads item
pickup types, pickup locations, store hours, or pickup-stop
plans.

When Auto Dispatch is enabled, the service:

1. Requires the order to be `PLACED`, unassigned, and stored with verified
   delivery coordinates.
2. Loads active, dispatch-visible drivers who are marked online.
3. Excludes drivers whose heartbeat or GPS is more than one hour old.
4. Requests one traffic-aware Google Routes matrix from every eligible
   driver's current location directly to the customer's delivery address.
5. While `AUTO_DISPATCH_ROB_PRIORITY_ENABLED` is enabled (default), gives the
   verified Rob Driver account first priority whenever eligible, without any
   unfinished-order limit. If Rob is offline or otherwise ineligible, normal
   closest-driver allocation applies. Set the environment flag to `false` to
   restore ordinary closest-driver selection including Rob.
   Otherwise selects the shortest drive time. Distance and stable driver identity are
   used only to break equal-time ties.
6. Rechecks the setting, order, driver presence, and unchanged GPS coordinates
   inside the assignment transaction. A fresh heartbeat at the same coordinates
   remains eligible even when its timestamp changes. If an otherwise eligible
   driver's coordinates changed during routing, releases the transaction and
   recalculates from fresh driver locations before selecting a driver. This is
   limited to three total attempts; each repeats driver eligibility checks.
   Persistent movement leaves the order unassigned for staff.
7. Transitions the order from `PLACED` to `DISPATCHED` with
   `dispatchSource = AUTO` and clears any stale assigned pickup stops.

Item catalog classifications—including `UNKNOWN`—cannot prevent assignment.
The driver apps continue to receive the order's item list and existing routing
response shape. Opening the order remains the driver's `DISPATCHED` to
`ACCEPTED` action.

Every unsuccessful auto-dispatch result now logs the reason and attempt count.
`DRIVER_LOCATION_CHANGED` after attempt 3 identifies exhausted location retries.
There is no background retry queue or retry of older waiting orders. Failed
attempts do not assign, clear pickup stops, record assignment events or notify a
driver; those effects occur only after a successful allocation.

## Concurrency

The transaction locks the target order with `SELECT ... FOR UPDATE` and
then uses an `updateMany` compare-and-set requiring `PLACED` and no assigned
driver. Concurrent attempts for the same order therefore commit one assignment
and schedule one notification.

There is no global advisory lock. When Rob is a candidate, the transaction takes
his existing assignable-driver row lock and holds it through assignment to
recheck eligibility, using the same lock order as manual assignment.
Concurrent automatic requests for different orders can both assign Rob
regardless of workload. Manual assignment remains unrestricted.
Other drivers keep the existing closest-driver behavior without workload caps.

## Deferred behavior

City geofencing and multi-driver territory rules are deferred. They can be
added later without restoring item-based assignment blocking.
