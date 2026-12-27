const assert = require("node:assert/strict");
const test = require("node:test");
const { DispatchSource, OrderStatus } = require("@prisma/client");
const { prisma } = require("../dist/lib/prisma.js");

process.env.GOOGLE_ROUTES_API_KEY = "auto-dispatch-test-key";
process.env.AUTO_DISPATCH_ENABLED = "true";
process.env.AUTO_DISPATCH_ROB_PRIORITY_ENABLED = "true";
const ROB_ID = "e400eba6-841c-4f89-918b-2426af11e76e";

const {
  autoDispatchCreatedOrderWithPickupPlan,
  selectAutoDispatchAllocationCandidate,
  shouldNotifyAutoDispatchedDriver
} = require("../dist/services/autoDispatchPickupPlan.service.js");

const replaceForTest = (t, target, property, replacement) => {
  const original = target[property];
  target[property] = replacement;
  t.after(() => {
    target[property] = original;
  });
};

const allocationDriver = (id, firstName, latitude, overrides = {}) => {
  const now = new Date();
  return {
    id,
    firstName,
    lastName: "Driver",
    email: `${id}@example.com`,
    isOnline: true,
    driverFcmToken: `${id}-fcm-token`,
    driverAppState: "BACKGROUND",
    lastSeenAt: now,
    latitude,
    longitude: -80.25,
    locationUpdatedAt: now,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides
  };
};

const autoDispatchOrder = (id, orderNumber, overrides = {}) => ({
  id,
  orderNumber,
  orderStatus: OrderStatus.PLACED,
  assignedDriverId: null,
  duplicateReviewRequired: false,
  assignedAt: null,
  dispatchedAt: null,
  acceptedAt: null,
  outForDeliveryAt: null,
  deliveredAt: null,
  customerName: "Test Customer",
  addressLine1: "10 Test Street",
  city: "Guelph",
  deliveryLatitude: 43.54,
  deliveryLongitude: -80.25,
  geocodeStatus: "VERIFIED",
  items: [{ itemCatalog: { pickupType: "UNKNOWN" } }],
  ...overrides
});

const routePointId = (latitude) => {
  if (latitude === 43.51) return "driver-a";
  if (latitude === 43.52) return "driver-b";
  if (latitude === 43.54) return "customer";
  return "unknown";
};

const routeFetch = (durations) => async (_url, options) => {
  const body = JSON.parse(options.body);
  const payload = body.origins.flatMap((origin, originIndex) => {
    const originId = routePointId(origin.waypoint.location.latLng.latitude);
    return body.destinations.map((destination, destinationIndex) => {
      const destinationId = routePointId(
        destination.waypoint.location.latLng.latitude
      );
      const durationSeconds = durations[`${originId}->${destinationId}`];

      if (durationSeconds === undefined) {
        return {
          originIndex,
          destinationIndex,
          status: {},
          condition: "ROUTE_NOT_FOUND"
        };
      }

      return {
        originIndex,
        destinationIndex,
        status: {},
        condition: "ROUTE_EXISTS",
        distanceMeters: durationSeconds * 10,
        duration: `${durationSeconds}s`
      };
    });
  });

  return {
    ok: true,
    status: 200,
    json: async () => payload
  };
};

const cloneOrder = (order) =>
  order && {
    ...order,
    items: order.items?.map((item) => ({
      ...item,
      itemCatalog: item.itemCatalog && { ...item.itemCatalog }
    }))
  };

const installAllocationHarness = (t, options) => {
  const orderRows = new Map(
    options.orders.map((order) => [order.id, cloneOrder(order)])
  );
  const drivers = options.drivers.map((driver) => ({ ...driver }));
  const rowLockTails = new Map();
  const rawQueries = [];
  let rootOrderReadCount = 0;
  let stopDeleteCount = 0;
  const dispatchEvents = [];
  let transactionCount = 0;
  let routeFetchCount = 0;
  const routeOrigins = [];
  let releaseRootOrderReads;
  const initialReadsReady = new Promise((resolve) => {
    releaseRootOrderReads = resolve;
  });

  const acquireOrderLock = async (orderId) => {
    const previousLock = rowLockTails.get(orderId) ?? Promise.resolve();
    let releaseLock;
    rowLockTails.set(
      orderId,
      new Promise((resolve) => {
        releaseLock = resolve;
      })
    );
    await previousLock;
    return releaseLock;
  };

  const routeFetchImplementation = routeFetch(options.routeDurations);
  replaceForTest(t, global, "fetch", async (...args) => {
    routeFetchCount += 1;
    routeOrigins.push(JSON.parse(args[1].body).origins);
    return routeFetchImplementation(...args);
  });
  replaceForTest(t, prisma.systemSetting, "findUnique", async ({ where }) => ({
    value:
      where.key === "googleLiveTrafficEnabled" &&
      options.googleLiveTrafficEnabled === false
        ? "false"
        : "true"
  }));
  replaceForTest(t, prisma.user, "findMany", async () =>
    drivers.map((driver) => ({ ...driver }))
  );
  replaceForTest(t, prisma.order, "findUnique", async ({ where }) => {
    rootOrderReadCount += 1;
    if (
      options.waitForInitialOrderReads &&
      rootOrderReadCount <= options.waitForInitialOrderReads
    ) {
      if (rootOrderReadCount === options.waitForInitialOrderReads) {
        releaseRootOrderReads();
      }
      await initialReadsReady;
    }
    return cloneOrder(orderRows.get(where.id));
  });
  replaceForTest(t, prisma.dispatchEvent, "create", async ({ data }) => {
    if (options.eventFailure) {
      throw new Error("simulated dispatch-event failure");
    }
    dispatchEvents.push({ ...data });
    return { id: `event-${dispatchEvents.length}`, ...data };
  });
  replaceForTest(t, prisma, "$transaction", async (callback) => {
    transactionCount += 1;
    if (options.beforeFirstTransaction && transactionCount === 1) {
      options.beforeFirstTransaction(drivers);
    }
    options.beforeTransaction?.({ drivers, orderRows, transactionCount });

    let releaseLock;
    const driverLocks = new Map();
    let lockedOrderId;
    let snapshot;
    const tx = {
      $queryRaw: async (queryStrings, ...queryValues) => {
        const queryText = Array.isArray(queryStrings)
          ? queryStrings.join(" ").replace(/\s+/g, " ").trim()
          : "";
        rawQueries.push(queryText);
        if (queryText.includes('FROM "User"')) {
          const driverId = queryValues[0];
          if (!driverLocks.has(driverId)) {
            driverLocks.set(driverId, await acquireOrderLock("driver:" + driverId));
          }
          const driver = drivers.find(driver => driver.id === driverId);
          return driver && driver.isOnline ? [{ id: driver.id }] : [];
        }
        const orderId = queryValues.find(
          (value) => typeof value === "string" && orderRows.has(value)
        );
        if (!orderId) return [];

        releaseLock = await acquireOrderLock(orderId);
        lockedOrderId = orderId;
        snapshot = cloneOrder(orderRows.get(orderId));
        const order = orderRows.get(orderId);
        return order
          ? [
              {
                id: order.id,
                orderStatus: order.orderStatus,
                assignedDriverId: order.assignedDriverId,
                duplicateReviewRequired: order.duplicateReviewRequired,
                assignedAt: order.assignedAt,
                dispatchedAt: order.dispatchedAt,
                acceptedAt: order.acceptedAt,
                outForDeliveryAt: order.outForDeliveryAt,
                deliveredAt: order.deliveredAt
              }
            ]
          : [];
      },
      systemSetting: {
        findUnique: async () => ({ value: "true" })
      },
      user: {
        findMany: async () => drivers.map((driver) => ({ ...driver }))
      },
      order: {
        updateMany: async ({ where, data }) => {
          const order = orderRows.get(where.id);
          if (
            !order ||
            order.orderStatus !== where.orderStatus ||
            order.assignedDriverId !== where.assignedDriverId
            || (where.duplicateReviewRequired !== undefined && order.duplicateReviewRequired !== where.duplicateReviewRequired)
          ) {
            return { count: 0 };
          }

          Object.assign(order, data);
          return { count: 1 };
        }
      },
      orderPickupStop: {
        deleteMany: async () => {
          if (options.stopDeletionFailure) {
            throw new Error("simulated pickup-stop deletion failure");
          }
          stopDeleteCount += 1;
          return { count: 0 };
        }
      }
    };

    try {
      const result = await callback(tx);
      options.afterTransaction?.({ result, transactionCount });
      return result;
    } catch (error) {
      if (lockedOrderId && snapshot) {
        orderRows.set(lockedOrderId, snapshot);
      }
      throw error;
    } finally {
      for (const release of driverLocks.values()) release();
      if (releaseLock) releaseLock();
    }
  });

  return {
    drivers,
    orderRows,
    getRawQueries: () => rawQueries,
    getStopDeleteCount: () => stopDeleteCount,
    getDispatchEvents: () => dispatchEvents,
    getRouteFetchCount: () => routeFetchCount,
    getRouteOrigins: () => routeOrigins,
    getTransactionCount: () => transactionCount
  };
};

const directRouteDurations = (driverADuration = 60, driverBDuration = 120) => ({
  "driver-a->customer": driverADuration,
  "driver-b->customer": driverBDuration
});

test('duplicate review hold prevents routes, driver allocation and repeated auto attempts', async t => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder('held-order', 321, { duplicateReviewRequired: true })],
    drivers: [allocationDriver('driver-a', 'Alpha', 43.51)],
    routeDurations: directRouteDurations()
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.deepEqual(await autoDispatchCreatedOrderWithPickupPlan('held-order'), {
      dispatched: false, reason: 'DUPLICATE_REVIEW_REQUIRED'
    });
  }
  assert.equal(harness.getRouteFetchCount(), 0);
  assert.equal(harness.getTransactionCount(), 0);
  assert.equal(harness.getDispatchEvents().length, 0);
  assert.equal(harness.orderRows.get('held-order').assignedDriverId, null);
});

test('a review hold appearing during routing is rechecked under the order lock', async t => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder('held-order', 322)],
    drivers: [allocationDriver('driver-a', 'Alpha', 43.51)],
    routeDurations: directRouteDurations(),
    beforeTransaction: ({ orderRows }) => { orderRows.get('held-order').duplicateReviewRequired = true; }
  });
  assert.deepEqual(await autoDispatchCreatedOrderWithPickupPlan('held-order'), {
    dispatched: false, reason: 'DUPLICATE_REVIEW_REQUIRED'
  });
  assert.equal(harness.orderRows.get('held-order').assignedDriverId, null);
  assert.equal(harness.getDispatchEvents().length, 0);
});

test("automatic allocation chooses shortest direct travel time, then distance and identity", () => {
  const alpha = allocationDriver("driver-alpha", "Alpha", 43.51);
  const bravo = allocationDriver("driver-bravo", "Bravo", 43.52);
  const candidate = (driver, routeDurationSeconds, routeDistanceMeters) => ({
    driver,
    routeDurationSeconds,
    routeDistanceMeters
  });

  assert.equal(
    selectAutoDispatchAllocationCandidate([
      candidate(alpha, 600, 100),
      candidate(bravo, 60, 10000)
    ]).driver.id,
    "driver-bravo"
  );
  assert.equal(
    selectAutoDispatchAllocationCandidate([
      candidate(alpha, 60, 5000),
      candidate(bravo, 60, 1000)
    ]).driver.id,
    "driver-bravo"
  );
  assert.equal(
    selectAutoDispatchAllocationCandidate([
      candidate(bravo, 60, 1000),
      candidate(alpha, 60, 1000)
    ]).driver.id,
    "driver-alpha"
  );
});

test("unknown items do not block dispatch to the closest driver", async (t) => {
  const order = autoDispatchOrder("order-a", 101, {
    items: [
      { itemCatalog: null },
      { itemCatalog: { pickupType: "UNKNOWN" } }
    ]
  });
  const harness = installAllocationHarness(t, {
    orders: [order],
    drivers: [
      allocationDriver("driver-a", "Alpha", 43.51),
      allocationDriver("driver-b", "Bravo", 43.52)
    ],
    routeDurations: directRouteDurations(600, 60)
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
  const assignedOrder = harness.orderRows.get("order-a");

  assert.equal(result.dispatched, true);
  assert.equal(result.driverId, "driver-b");
  assert.equal(result.routeDurationSeconds, 60);
  assert.deepEqual(result.pickupStops, []);
  assert.equal(assignedOrder.assignedDriverId, "driver-b");
  assert.equal(assignedOrder.orderStatus, OrderStatus.DISPATCHED);
  assert.equal(assignedOrder.dispatchSource, DispatchSource.AUTO);
  assert.equal(harness.getDispatchEvents().length, 1);
  assert.equal(harness.getDispatchEvents()[0].eventType, "ASSIGNED");
  assert.equal(harness.getDispatchEvents()[0].toDriverId, "driver-b");
  assert.equal(harness.getStopDeleteCount(), 1);
  assert.equal(harness.getRawQueries().filter(query => query.includes('FROM "Order"')).length, 1);
  assert.equal(harness.getRawQueries().filter(query => query.includes('FROM "User"') && query.includes('"isActive" = true')).length, 1);
  assert.equal(harness.getRawQueries()[0].includes("pg_advisory"), false);
  assert.equal(shouldNotifyAutoDispatchedDriver(result), true);
});

test("traffic off auto-dispatches by free coordinate estimate without calling Google", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [
      allocationDriver("driver-a", "Alpha", 43.51),
      allocationDriver("driver-b", "Bravo", 43.53)
    ],
    routeDurations: directRouteDurations(30, 600),
    googleLiveTrafficEnabled: false
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");

  assert.equal(result.dispatched, true);
  assert.equal(result.driverId, "driver-b");
  assert.equal(result.routeCalculationMode, "FREE_COORDINATE_ESTIMATE");
  assert.equal(harness.getRouteFetchCount(), 0);
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "driver-b");
});

test("audit persistence failure does not roll back a successful automatic dispatch", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver("driver-a", "Alpha", 43.51)],
    routeDurations: directRouteDurations(60),
    eventFailure: true
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");

  assert.equal(result.dispatched, true);
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "driver-a");
  assert.equal(harness.orderRows.get("order-a").orderStatus, OrderStatus.DISPATCHED);
  assert.equal(harness.getDispatchEvents().length, 0);
});

test("concurrent orders can both go to the same closest driver", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101), autoDispatchOrder("order-b", 102)],
    drivers: [
      allocationDriver("driver-a", "Alpha", 43.51),
      allocationDriver("driver-b", "Bravo", 43.52)
    ],
    routeDurations: directRouteDurations(600, 60),
    waitForInitialOrderReads: 2
  });

  const results = await Promise.all([
    autoDispatchCreatedOrderWithPickupPlan("order-a"),
    autoDispatchCreatedOrderWithPickupPlan("order-b")
  ]);

  assert.equal(results.every((result) => result.dispatched), true);
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "driver-b");
  assert.equal(harness.orderRows.get("order-b").assignedDriverId, "driver-b");
  assert.equal(harness.getRawQueries().filter(query => query.includes('FROM "Order"')).length, 2);
  assert.equal(harness.getRawQueries().filter(query => query.includes('FROM "User"')).length, 2);
  assert.equal(
    harness.getRawQueries().every((query) => !query.includes("pg_advisory")),
    true
  );
});

test("concurrent attempts for one order commit once and notify once", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver("driver-a", "Alpha", 43.51)],
    routeDurations: directRouteDurations(),
    waitForInitialOrderReads: 2
  });

  const results = await Promise.all([
    autoDispatchCreatedOrderWithPickupPlan("order-a"),
    autoDispatchCreatedOrderWithPickupPlan("order-a")
  ]);

  assert.equal(results.filter((result) => result.dispatched).length, 1);
  assert.equal(
    results.filter(shouldNotifyAutoDispatchedDriver).length,
    1
  );
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "driver-a");
  assert.equal(harness.orderRows.get("order-a").orderStatus, OrderStatus.DISPATCHED);
});

test("stale driver presence and GPS are excluded", async (t) => {
  const staleAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [
      allocationDriver("driver-a", "Alpha", 43.51, {
        lastSeenAt: staleAt,
        locationUpdatedAt: staleAt
      }),
      allocationDriver("driver-b", "Bravo", 43.52)
    ],
    routeDurations: directRouteDurations(30, 300)
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");

  assert.equal(result.dispatched, true);
  assert.equal(result.driverId, "driver-b");
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "driver-b");
});

test("a driver whose GPS changes is rerouted before choosing a fallback", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [
      allocationDriver("driver-a", "Alpha", 43.51),
      allocationDriver("driver-b", "Bravo", 43.52)
    ],
    routeDurations: directRouteDurations(30, 300),
    beforeFirstTransaction: (drivers) => {
      drivers[0].latitude = 43.515;
      drivers[0].locationUpdatedAt = new Date(
        drivers[0].locationUpdatedAt.getTime() + 1000
      );
    }
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");

  assert.equal(result.dispatched, true);
  assert.equal(result.driverId, "driver-b");
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "driver-b");
  assert.equal(harness.getRouteFetchCount(), 2);
  assert.equal(harness.getRouteOrigins()[1][0].waypoint.location.latLng.latitude, 43.515);
});

for (const googleLiveTrafficEnabled of [true, false]) {
  test(`stationary heartbeat allows Rob assignment (live traffic ${googleLiveTrafficEnabled})`, async t => {
    const harness = installAllocationHarness(t, {
      orders: [autoDispatchOrder("order-a", 101), ...robWorkload(3)],
      drivers: [allocationDriver(ROB_ID, "Rob", 43.51)],
      routeDurations: directRouteDurations(),
      googleLiveTrafficEnabled,
      beforeFirstTransaction: drivers => {
        drivers[0].locationUpdatedAt = new Date(drivers[0].locationUpdatedAt.getTime() + 1);
        drivers[0].lastSeenAt = drivers[0].locationUpdatedAt;
      }
    });
    const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
    assert.equal(result.dispatched, true);
    assert.equal(result.driverId, ROB_ID);
    assert.equal(harness.getTransactionCount(), 1);
    assert.equal(harness.getRouteFetchCount(), googleLiveTrafficEnabled ? 1 : 0);
    assert.equal(harness.getDispatchEvents().length, 1);
    assert.equal(harness.getStopDeleteCount(), 1);
  });
}

test("moving Rob is rerouted from his new position and keeps priority", async t => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51), allocationDriver("other", "Other", 43.51)],
    routeDurations: directRouteDurations(30, 300),
    beforeFirstTransaction: drivers => { drivers[0].latitude = 43.52; }
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
  assert.equal(result.driverId, ROB_ID);
  assert.equal(result.routeDurationSeconds, 300);
  assert.equal(harness.getRouteFetchCount(), 2);
  assert.equal(harness.getRouteOrigins()[1][0].waypoint.location.latLng.latitude, 43.52);
  assert.equal(harness.getDispatchEvents().length, 1);
});

test("continuous movement stops after three route calculations without assignment", async t => {
  const warnings = [];
  replaceForTest(t, console, "warn", message => warnings.push(message));
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51)],
    routeDurations: directRouteDurations(),
    beforeTransaction: ({ drivers }) => {
      drivers[0].latitude = drivers[0].latitude === 43.51 ? 43.52 : 43.51;
    }
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "DRIVER_LOCATION_CHANGED");
  assert.equal(harness.getRouteFetchCount(), 3);
  assert.equal(harness.getTransactionCount(), 3);
  assert.equal(harness.getDispatchEvents().length, 0);
  assert.equal(harness.getStopDeleteCount(), 0);
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, null);
  const held = JSON.parse(warnings.at(-1));
  assert.equal(held.event, "AUTO_DISPATCH");
  assert.equal(held.outcome, "held");
  assert.equal(held.reason, "DRIVER_LOCATION_CHANGED");
  assert.equal(held.detail, "LOCATION_RETRY_LIMIT");
  assert.equal(held.orderNumber, 101);
  assert.equal(held.attempt, 3);
});

test("location retry preserves Rob priority when workload grows", async t => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101), ...robWorkload(3)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51)],
    routeDurations: directRouteDurations(),
    beforeTransaction: ({ drivers, orderRows, transactionCount }) => {
      if (transactionCount === 1) {
        drivers[0].latitude = 43.52;
        orderRows.set("fourth", autoDispatchOrder("fourth", 204, {
          assignedDriverId: ROB_ID, orderStatus: OrderStatus.DISPATCHED
        }));
      }
    }
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
  assert.equal(result.reason, "DISPATCHED");
  assert.equal(result.driverId, ROB_ID);
  assert.equal(harness.getRouteFetchCount(), 2);
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, ROB_ID);
});

test("location retry stops when auto-dispatch is disabled", async t => {
  t.after(() => { process.env.AUTO_DISPATCH_ENABLED = "true"; });
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51)],
    routeDurations: directRouteDurations(),
    beforeFirstTransaction: drivers => {
      drivers[0].latitude = 43.52;
    },
    afterTransaction: () => { process.env.AUTO_DISPATCH_ENABLED = "false"; }
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
  assert.equal(result.reason, "AUTO_DISPATCH_DISABLED");
  assert.equal(harness.getRouteFetchCount(), 1);
  assert.equal(harness.getDispatchEvents().length, 0);
});

test("location retry does not overwrite an intervening manual assignment", async t => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51)],
    routeDurations: directRouteDurations(),
    beforeTransaction: ({ drivers, orderRows, transactionCount }) => {
      if (transactionCount === 1) {
        drivers[0].latitude = 43.52;
      } else {
        Object.assign(orderRows.get("order-a"), {
          assignedDriverId: "manual-driver", orderStatus: OrderStatus.DISPATCHED,
          dispatchSource: DispatchSource.MANUAL
        });
      }
    }
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");
  assert.equal(result.reason, "ORDER_CHANGED");
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, "manual-driver");
  assert.equal(harness.getDispatchEvents().length, 0);
});

test("an unavailable direct route leaves the order unassigned", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver("driver-a", "Alpha", 43.51)],
    routeDurations: {}
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");

  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "ROUTING_UNAVAILABLE");
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, null);
});

test("a transaction failure rolls back the assignment", async (t) => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("order-a", 101)],
    drivers: [allocationDriver("driver-a", "Alpha", 43.51)],
    routeDurations: directRouteDurations(),
    stopDeletionFailure: true
  });

  const result = await autoDispatchCreatedOrderWithPickupPlan("order-a");

  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "ALLOCATION_UNAVAILABLE");
  assert.equal(harness.orderRows.get("order-a").assignedDriverId, null);
  assert.equal(harness.orderRows.get("order-a").orderStatus, OrderStatus.PLACED);
});

const robWorkload = (count) => Array.from({ length: count }, (_, index) =>
  autoDispatchOrder("existing-" + index, 200 + index, {
    assignedDriverId: ROB_ID,
    orderStatus: [OrderStatus.PLACED, OrderStatus.DISPATCHED, OrderStatus.ACCEPTED, OrderStatus.OUT_FOR_DELIVERY][index % 4],
    dispatchSource: index % 2 ? DispatchSource.AUTO : DispatchSource.MANUAL
  })
);

for (const count of [0, 1, 2, 3, 4, 5, 10, 25]) {
  test("Rob priority with " + count + " unfinished calls", async t => {
    const harness = installAllocationHarness(t, {
      orders: [autoDispatchOrder("new", 101), ...robWorkload(count)],
      drivers: [allocationDriver(ROB_ID, "Rob", 43.51), allocationDriver("other", "Other", 43.52)],
      routeDurations: directRouteDurations(600, 60)
    });
    const result = await autoDispatchCreatedOrderWithPickupPlan("new");
    assert.equal(result.driverId, ROB_ID);
    assert.equal(harness.orderRows.get("new").orderStatus, OrderStatus.DISPATCHED);
  });
}

test("Rob receives another call when already above the old cap and alone", async t => {
  installAllocationHarness(t, {
    orders: [autoDispatchOrder("new", 101), ...robWorkload(4)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51)],
    routeDurations: directRouteDurations(30, 600)
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan("new");
  assert.equal(result.dispatched, true);
  assert.equal(result.driverId, ROB_ID);
});

test("completed and cancelled calls do not change Rob priority", async t => {
  const existing = robWorkload(5);
  existing[0].orderStatus = OrderStatus.DELIVERED;
  existing[1].orderStatus = OrderStatus.CANCELLED;
  installAllocationHarness(t, {
    orders: [autoDispatchOrder("new", 101), ...existing],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51), allocationDriver("other", "Other", 43.52)],
    routeDurations: directRouteDurations(600, 60)
  });
  assert.equal((await autoDispatchCreatedOrderWithPickupPlan("new")).driverId, ROB_ID);
});

test("concurrent calls both go to Rob across the former cap", async t => {
  const harness = installAllocationHarness(t, {
    orders: [autoDispatchOrder("new-a", 101), autoDispatchOrder("new-b", 102), ...robWorkload(3)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51), allocationDriver("other", "Other", 43.52)],
    routeDurations: directRouteDurations(600, 60),
    waitForInitialOrderReads: 2
  });
  const results = await Promise.all([
    autoDispatchCreatedOrderWithPickupPlan("new-a"),
    autoDispatchCreatedOrderWithPickupPlan("new-b")
  ]);
  assert.ok(results.every(result => result.dispatched && result.driverId === ROB_ID));
  assert.equal([...harness.orderRows.values()].filter(order => order.assignedDriverId === ROB_ID).length, 5);
});

test("Rob signing out before allocation falls back to another driver", async t => {
  installAllocationHarness(t, {
    orders: [autoDispatchOrder("new", 101)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51), allocationDriver("other", "Other", 43.52)],
    routeDurations: directRouteDurations(600, 60),
    beforeFirstTransaction: drivers => { drivers[0].isOnline = false; }
  });
  assert.equal((await autoDispatchCreatedOrderWithPickupPlan("new")).driverId, "other");
});

test("disabling Rob priority restores closest-driver allocation", async t => {
  replaceForTest(t, process.env, "AUTO_DISPATCH_ROB_PRIORITY_ENABLED", "false");
  installAllocationHarness(t, {
    orders: [autoDispatchOrder("new", 101), ...robWorkload(4)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51), allocationDriver("other", "Other", 43.52)],
    routeDurations: directRouteDurations(30, 600)
  });
  assert.equal((await autoDispatchCreatedOrderWithPickupPlan("new")).driverId, ROB_ID);
});

test("stale Rob GPS does not bypass normal eligibility", async t => {
  const stale = new Date(Date.now() - 2 * 60 * 60 * 1000);
  installAllocationHarness(t, {
    orders: [autoDispatchOrder("new", 101)],
    drivers: [allocationDriver(ROB_ID, "Rob", 43.51, { locationUpdatedAt: stale }), allocationDriver("other", "Other", 43.52)],
    routeDurations: directRouteDurations(600, 60)
  });
  assert.equal((await autoDispatchCreatedOrderWithPickupPlan("new")).driverId, "other");
});

test('auto-dispatch diagnostics expose the held reason without address, IDs or provider exceptions', async t => {
  const records = [];
  for (const level of ['log', 'warn', 'error']) replaceForTest(t, console, level, line => {
    if (line.startsWith('{')) records.push(JSON.parse(line));
  });
  installAllocationHarness(t, {
    orders: [autoDispatchOrder('private-order-id', 501, { geocodeStatus: 'NEEDS_REVIEW' })],
    drivers: [allocationDriver(ROB_ID, 'Rob', 43.51)], routeDurations: directRouteDurations()
  });
  const result = await autoDispatchCreatedOrderWithPickupPlan('private-order-id');
  assert.equal(result.dispatched, false);
  const event = records.find(e => e.event === 'AUTO_DISPATCH');
  assert.equal(event.orderNumber, 501);
  assert.equal(event.reason, 'ROUTING_UNAVAILABLE');
  assert.equal(event.detail, 'ADDRESS_NOT_VERIFIED');
  for (const secret of ['private-order-id', ROB_ID, 'Test Customer', '10 Test Street']) assert(!JSON.stringify(records).includes(secret));
});
