const assert = require("node:assert/strict");
const test = require("node:test");

const { prisma } = require("../dist/lib/prisma.js");
const deliveryGeocodingService = require("../dist/services/deliveryGeocoding.service.js");
const businessController = require("../dist/controllers/business.controller.js");
const {
  createOrderController,
  updateOrderDetailsController,
  createChatGPTOrderController
} = require("../dist/controllers/order.controller.js");
const {
  updateCustomerController
} = require("../dist/controllers/customer.controller.js");

const firstOrderBody = {
  customerName: "Test Customer",
  customerPhone: "519-555-0100",
  customerEmail: "test@example.com",
  addressLine1: "10A Industrial Dr",
  unitNumber: "4B",
  buzzCode: "1234",
  city: "Guelph",
  province: "Ontario",
  items: [
    { name: "Test item", quantity: 1, unitPrice: 10, totalPrice: 10 }
  ],
  subtotal: 10,
  deliveryFee: 5,
  tax: 1.95,
  tip: 0,
  discount: 0,
  total: 16.95,
  paymentMethod: "CASH"
};

const responseRecorder = () => {
  const result = {
    statusCode: 200,
    body: undefined,
    status(code) {
      result.statusCode = code;
      return result;
    },
    json(body) {
      result.body = body;
      return result;
    }
  };

  return result;
};

const replaceForTest = (t, target, property, replacement) => {
  const original = target[property];
  target[property] = replacement;
  t.after(() => {
    target[property] = original;
  });
};

// Ordinary-order fixtures explicitly have no enrolled synthetic policy.
test.beforeEach(t => replaceForTest(t, prisma.systemSetting, "findUnique",
  async ({ where }) => where.key === "syntheticOrderSafety.v1" ? null : { value: "false" }));


const verifiedLocation = {
  deliveryLatitude: 43.53,
  deliveryLongitude: -80.22,
  geocodeStatus: "VERIFIED",
  geocodedAddress: "10A Industrial Dr, Guelph, ON, Canada",
  geocodePlaceId: "test-place",
  geocodeAddressFingerprint: "test-fingerprint"
};

const needsReviewLocation = {
  ...verifiedLocation,
  deliveryLatitude: null,
  deliveryLongitude: null,
  geocodeStatus: "NEEDS_REVIEW",
  geocodedAddress: null,
  geocodePlaceId: null
};

const clone = (value) => JSON.parse(JSON.stringify(value));



test("website orders stop before database writes when Google cannot verify the address", async (t) => {
  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  let options;
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async (_address, value) => { options = value; return needsReviewLocation; });
  replaceForTest(t, prisma, "$transaction", async () => { assert.fail("An unverified website order must not reach the database"); });
  const response = responseRecorder();
  await createOrderController({ body: firstOrderBody, headers: { origin: "https://www.speedysweeties.ca" } }, response);
  assert.equal(options.requireRooftop, true);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, "ADDRESS_CHECK_UNAVAILABLE");
});

const installOrderCreationDatabase = (t, initialCustomer = null) => {
  const originalAutoDispatchSetting = process.env.AUTO_DISPATCH_ENABLED;
  process.env.AUTO_DISPATCH_ENABLED = "false";
  t.after(() => {
    if (originalAutoDispatchSetting === undefined) {
      delete process.env.AUTO_DISPATCH_ENABLED;
    } else {
      process.env.AUTO_DISPATCH_ENABLED = originalAutoDispatchSetting;
    }
  });

  let database = {
    customer: initialCustomer
      ? {
          loyaltyRewardBalance: initialCustomer.loyaltyFreeDelivery ? 1 : 0,
          ...clone(initialCustomer)
        }
      : null,
    addresses: [],
    orders: [],
    loyaltyRedemptions: [],
    customerUpdates: []
  };

  replaceForTest(t, prisma.customer, "findFirst", async () => database.customer);
  replaceForTest(t, prisma.order, "findUnique", async ({ where }) => ({ ...database.orders.find(o => o.id === where.id), items: [] }));
  replaceForTest(t, prisma, "$transaction", async (callback) => {
    const checkpoint = clone(database);
    const tx = {
      $executeRaw: async () => 1,
      $queryRawUnsafe: async () => [],
      privacyDeletedIdentity: { findUnique: async () => null, findFirst: async () => null },
      orderLoyaltyRedemption: {
        create: async ({ data }) => { database.loyaltyRedemptions.push(data); return data; }
      },
      customerAddress: {
        findMany: async () => clone(database.addresses),
        updateMany: async ({ data }) => { database.addresses.forEach(a => Object.assign(a, data)); },
        update: async ({ where, data }) => Object.assign(database.addresses.find(a => a.id === where.id), data),
        create: async ({ data }) => { const row = { id: `address-${database.addresses.length + 1}`, ...data }; database.addresses.push(row); return row; }
      },
      customer: {
        findFirst: async () => database.customer,
        create: async ({ data }) => {
          database.customer = {
            id: "customer-1",
            recurringDriverNotes: null,
            loyaltyCompletedOrders: 0,
            loyaltyRewardsEarned: 0,
            loyaltyRewardsUsed: 0,
            loyaltyRewardBalance: 0,
            loyaltyFreeDelivery: false,
            ...data
          };
          return database.customer;
        },
        update: async ({ where, data }) => {
          assert.equal(where.id, database.customer.id);
          const {
            loyaltyRewardsUsed,
            loyaltyRewardBalance,
            ...customerData
          } = data;
          const updatedCustomer = {
            ...database.customer,
            ...customerData
          };
          if (loyaltyRewardsUsed !== undefined) {
            updatedCustomer.loyaltyRewardsUsed =
              loyaltyRewardsUsed && typeof loyaltyRewardsUsed === "object"
                ? database.customer.loyaltyRewardsUsed + loyaltyRewardsUsed.increment
                : loyaltyRewardsUsed;
          }
          if (loyaltyRewardBalance !== undefined) {
            updatedCustomer.loyaltyRewardBalance =
              loyaltyRewardBalance && typeof loyaltyRewardBalance === "object"
                ? database.customer.loyaltyRewardBalance + loyaltyRewardBalance.increment
                : loyaltyRewardBalance;
          }
          database.customer = updatedCustomer;
          database.customerUpdates.push({ where, data });
          return database.customer;
        }
      },
      order: {
        update: async ({ where, data }) => Object.assign(database.orders.find(o => o.id === where.id), data),
        findFirst: async ({ where }) => database.orders.find(order =>
          order.customerId === where.OR[0].customerId && order.orderStatus !== "CANCELLED") ?? null,
        create: async ({ data }) => {
          const order = { id: `order-${database.orders.length + 1}`, orderNumber: database.orders.length + 101, ...data };
          database.orders.push(order);
          return order;
        },
        findUniqueOrThrow: async ({ where }) => ({
          ...database.orders.find((order) => order.id === where.id),
          items: [],
          assignedDriver: null
        })
      },
      itemCatalog: {
        findFirst: async () => ({ id: "catalog-item", pickupType: "OTHER" }),
        create: async () => ({ id: "catalog-item", pickupType: "OTHER" })
      },
      orderItem: {
        findMany: async () => [],
        deleteMany: async () => ({ count: 0 }),
        create: async () => ({ id: "order-item" })
      },
      systemSetting: {
        findUnique: async ({ where }) => where.key === "syntheticOrderSafety.v1" ? null : { value: "false" }
      }
      };
      tx.$queryRaw = async (queryStrings, ...queryValues) => {
        const sql = queryStrings.join("?");
        if (sql.includes('"submissionFingerprint"')) {
          return database.orders.filter(row => row.submissionFingerprint === queryValues[0]
            && !row.privacyErasedAt
            && ["PLACED", "DISPATCHED", "ACCEPTED", "OUT_FOR_DELIVERY"].includes(row.orderStatus))
            .sort((a, b) => a.orderNumber - b.orderNumber)
            .slice(0, 1).map(row => ({ orderNumber: row.orderNumber }));
        }
        if (sql.includes('FROM "Order"')) {
          assert.match(sql, /FOR UPDATE/, "order edits must hold the receipt coordination lock");
          const order = database.orders.find(row => row.id === queryValues[0]);
          return order ? [{ id: order.id, orderStatus: order.orderStatus,
            duplicateReviewRequired: order.duplicateReviewRequired,
            possibleDuplicateOrderNumber: order.possibleDuplicateOrderNumber }] : [];
        }
        return queryValues.includes(database.customer?.id) ? [clone(database.customer)] : [];
      };
      tx.customer.findUnique = async ({ where }) =>
        where.id === database.customer?.id ? database.customer : null;

    try {
      return await callback(tx);
    } catch (error) {
      database = checkpoint;
      throw error;
    }
  });

  return {
    get database() {
      return database;
    }
  };
};

test("NEEDS_REVIEW orders create or retain a customer and save the latest order address", async (t) => {
  const database = installOrderCreationDatabase(t);

  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  let geocodedInput;
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async (input) => {
    geocodedInput = input;
    return needsReviewLocation;
  });

  const firstResponse = responseRecorder();
  await createOrderController({ body: firstOrderBody }, firstResponse);

  assert.equal(firstResponse.statusCode, 201);
  assert.equal(firstResponse.body.loyaltyAccessToken !== null, true);
  assert.equal(database.database.orders[0].customerId, "customer-1");
  assert.deepEqual(
    {
      addressLine1: database.database.customer.addressLine1,
      unitNumber: database.database.customer.unitNumber,
      buzzCode: database.database.customer.buzzCode,
      city: database.database.customer.city,
      province: database.database.customer.province
    },
    {
      addressLine1: "10A Industrial Dr",
      unitNumber: "4B",
      buzzCode: "1234",
      city: "Guelph",
      province: "Ontario"
    }
  );
  assert.deepEqual(geocodedInput, {
    addressLine1: "10A Industrial Dr",
    city: "Guelph",
    province: "Ontario"
  });

  database.database.customer.recurringDriverNotes = "Use the side entrance";
  database.database.customer.postalCode = "N1G 2W1";
  database.database.customer.notes = "Existing customer note";
  database.database.customer.createdAt = "2026-01-01T00:00:00.000Z";
  database.database.customer.loyaltyCompletedOrders = 7;
  database.database.customer.loyaltyRewardsEarned = 2;
  database.database.customer.loyaltyRewardsUsed = 1;
  database.database.customer.dispatcherNotes = "Prefers afternoon";

  const secondOrderBody = {
    ...firstOrderBody,
    addressLine1: "99 New Street",
    unitNumber: "12",
    buzzCode: "99",
    city: "Kitchener"
  };
  const secondResponse = responseRecorder();
  await createOrderController({ body: secondOrderBody }, secondResponse);

  assert.equal(secondResponse.statusCode, 201);
  assert.equal(secondResponse.body.loyaltyAccessToken !== null, true);
  assert.equal(database.database.orders[1].customerId, "customer-1");
  assert.deepEqual(
    {
      addressLine1: database.database.customer.addressLine1,
      unitNumber: database.database.customer.unitNumber,
      buzzCode: database.database.customer.buzzCode,
      city: database.database.customer.city,
      province: database.database.customer.province
    },
    {
      addressLine1: "99 New Street",
      unitNumber: "12",
      buzzCode: "99",
      city: "Kitchener",
      province: "Ontario"
    }
  );
  assert.equal(database.database.orders[0].addressLine1, "10A Industrial Dr");
  assert.equal(database.database.orders[0].unitNumber, "4B");
  assert.equal(database.database.orders[0].buzzCode, "1234");
  assert.equal(database.database.orders[0].city, "Guelph");
  assert.equal(database.database.orders[1].addressLine1, "99 New Street");
  assert.deepEqual(
    {
      addressLine1: database.database.customer.addressLine1,
      unitNumber: database.database.customer.unitNumber,
      buzzCode: database.database.customer.buzzCode,
      city: database.database.customer.city,
      province: database.database.customer.province
    },
    {
      addressLine1: database.database.orders[1].addressLine1,
      unitNumber: database.database.orders[1].unitNumber,
      buzzCode: database.database.orders[1].buzzCode,
      city: database.database.orders[1].city,
      province: database.database.orders[1].province
    }
  );
  assert.equal(database.database.customer.recurringDriverNotes, "Use the side entrance");
  assert.equal(database.database.customer.loyaltyCompletedOrders, 7);
  assert.equal(database.database.customer.loyaltyRewardsEarned, 2);
  assert.equal(database.database.customer.loyaltyRewardsUsed, 1);
  assert.equal(database.database.customer.dispatcherNotes, "Prefers afternoon");
  assert.equal(database.database.customer.postalCode, "N1G 2W1");
  assert.equal(database.database.customer.notes, "Existing customer note");
  assert.equal(database.database.customer.createdAt, "2026-01-01T00:00:00.000Z");
});

test("older clients retain profile access details only for the same civic address", async (t) => {
  const database = installOrderCreationDatabase(t, {
    id: "customer-1",
    addressLine1: "10 Working Street",
    unitNumber: "8C",
    buzzCode: "2468",
    city: "Guelph",
    province: "Ontario",
    recurringDriverNotes: null,
    loyaltyFreeDelivery: false
  });
  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);

  const legacyBody = { ...firstOrderBody, addressLine1: " 10 Working Street ", province: "ON" };
  delete legacyBody.unitNumber;
  delete legacyBody.buzzCode;

  const response = responseRecorder();
  await createOrderController({ body: legacyBody }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(database.database.customer.unitNumber, "8C");
  assert.equal(database.database.customer.buzzCode, "2468");
  assert.equal(database.database.orders[0].unitNumber, null);
  assert.equal(database.database.orders[0].buzzCode, null);
});

test("iOS E_TRANSFER orders are stored with the Prisma ETRANSFER value", async (t) => {
  const database = installOrderCreationDatabase(t);

  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);

  const response = responseRecorder();
  await createOrderController(
    {
      body: {
        ...firstOrderBody,
        paymentMethod: "E_TRANSFER"
      }
    },
    response
  );

  assert.equal(response.statusCode, 201);
  assert.equal(database.database.orders[0].paymentMethod, "ETRANSFER");
});

test("invalid and rejected orders do not overwrite a saved customer address", async (t) => {
  const database = installOrderCreationDatabase(t, {
    id: "customer-1",
    addressLine1: "10 Working Street",
    city: "Guelph",
    province: "Ontario",
    recurringDriverNotes: "Use the side entrance",
    loyaltyFreeDelivery: false
  });
  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => true);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => {
    throw new deliveryGeocodingService.DeliveryAddressValidationError(
      "Please select a valid delivery address."
    );
  });

  const closedResponse = responseRecorder();
  await createOrderController({ body: firstOrderBody }, closedResponse);
  assert.equal(closedResponse.statusCode, 409);
  assert.equal(database.database.customer.addressLine1, "10 Working Street");

  businessController.isBusinessConfirmedClosed = async () => false;
  const invalidAddressResponse = responseRecorder();
  await createOrderController({ body: firstOrderBody }, invalidAddressResponse);
  assert.equal(invalidAddressResponse.statusCode, 400);
  assert.equal(database.database.customer.addressLine1, "10 Working Street");
  assert.equal(database.database.customer.city, "Guelph");
});

test("NEEDS_REVIEW orders retain existing loyalty reward processing", async (t) => {
  const database = installOrderCreationDatabase(t, {
    id: "customer-1",
    addressLine1: "10 Working Street",
    city: "Guelph",
    province: "Ontario",
    loyaltyFreeDelivery: true,
    loyaltyRewardsUsed: 2
  });

  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);

  const response = responseRecorder();
  await createOrderController(
    {
      body: {
        ...firstOrderBody,
        addressLine1: "99 New Street",
        orderSource: "ANDROID_APP"
      }
    },
    response
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.loyaltyAccessToken !== null, true);
  assert.equal(database.database.orders[0].customerId, "customer-1");
  assert.equal(database.database.customer.addressLine1, "99 New Street");
  assert.equal(database.database.customer.loyaltyFreeDelivery, false);
  assert.equal(database.database.customer.loyaltyRewardsUsed, 3);
  assert.deepEqual(database.database.loyaltyRedemptions, [
    { orderId: database.database.orders[0].id, customerId: "customer-1" }
  ]);
});

test("a transaction failure rolls back a customer address update", async (t) => {
  const database = installOrderCreationDatabase(t, {
    id: "customer-1",
    addressLine1: "10 Working Street",
    city: "Guelph",
    province: "Ontario",
    recurringDriverNotes: "Use the side entrance",
    loyaltyCompletedOrders: 4,
    loyaltyFreeDelivery: false
  });

  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);
  replaceForTest(t, prisma, "$transaction", async (callback) => {
    const checkpoint = clone(database.database);
    const tx = {
      $executeRaw: async () => 1,
      $queryRawUnsafe: async () => [],
      privacyDeletedIdentity: { findUnique: async () => null, findFirst: async () => null },
      $queryRaw: async (_queryStrings, ...queryValues) =>
        queryValues.includes(database.database.customer?.id)
          ? [clone(database.database.customer)]
          : [],
      customer: {
        create: async () => {
          throw new Error("unexpected customer creation");
        },
        findFirst: async () => database.database.customer,
        findUnique: async ({ where }) =>
          where.id === database.database.customer?.id
            ? database.database.customer
            : null,
        update: async ({ where, data }) => {
          assert.equal(where.id, database.database.customer.id);
          database.database.customer = { ...database.database.customer, ...data };
          database.database.customerUpdates.push({ where, data });
          return database.database.customer;
        }
      },
      order: {
        create: async ({ data }) => {
          const order = { id: "order-1", ...data };
          database.database.orders.push(order);
          return order;
        },
        findFirst: async () => null,
        findUniqueOrThrow: async () => {
          throw new Error("should not read a failed order");
        }
      },
      itemCatalog: {
        findFirst: async () => ({ id: "catalog-item", pickupType: "OTHER" }),
        create: async () => ({ id: "catalog-item", pickupType: "OTHER" })
      },
      orderItem: {
        create: async () => {
          throw new Error("simulated order item write failure");
        }
      },
      systemSetting: {
        findUnique: async ({ where }) => where.key === "syntheticOrderSafety.v1" ? null : { value: "false" }
      }
    };

    try {
      return await callback(tx);
    } catch (error) {
      database.database.customer = checkpoint.customer;
      database.database.orders = checkpoint.orders;
      database.database.customerUpdates = checkpoint.customerUpdates;
      throw error;
    }
  });

  await assert.rejects(
    createOrderController(
      {
        body: {
          ...firstOrderBody,
          addressLine1: "99 New Street"
        }
      },
      responseRecorder()
    ),
    /simulated order item write failure/
  );

  assert.equal(database.database.customer.addressLine1, "10 Working Street");
  assert.equal(database.database.customer.city, "Guelph");
  assert.equal(database.database.customer.recurringDriverNotes, "Use the side entrance");
  assert.equal(database.database.customer.loyaltyCompletedOrders, 4);
  assert.equal(database.database.orders.length, 0);
});

test("customer profile edits trim unit details and can clear a buzz code", async (t) => {
  const existingCustomer = {
    id: "customer-1",
    fullName: "Test Customer",
    phone: "519-555-0100",
    email: "test@example.com",
    addressLine1: "10A Industrial Dr",
    unitNumber: "4B",
    buzzCode: "1234",
    city: "Guelph",
    province: "Ontario",
    dispatcherNotes: null
  };
  replaceForTest(t, prisma.customer, "findUnique", async () => existingCustomer);

  let updateData;
  replaceForTest(t, prisma.customer, "update", async ({ data }) => {
    updateData = data;
    return { ...existingCustomer, ...data };
  });

  const response = responseRecorder();
  await updateCustomerController(
    {
      params: { id: "customer-1" },
      body: { unitNumber: "  8C  ", buzzCode: "" }
    },
    response
  );

  assert.equal(response.statusCode, 200);
  assert.equal(updateData.unitNumber, "8C");
  assert.equal(updateData.buzzCode, null);
  assert.equal(updateData.addressLine1, "10A Industrial Dr");
});

test("customer profile edits reject overlong access details", async (t) => {
  replaceForTest(t, prisma.customer, "findUnique", async () => ({
    id: "customer-1",
    fullName: "Test Customer",
    phone: "519-555-0100",
    email: "test@example.com",
    addressLine1: "10A Industrial Dr",
    unitNumber: null,
    buzzCode: null,
    city: "Guelph",
    province: "Ontario",
    dispatcherNotes: null
  }));

  let updateCalled = false;
  replaceForTest(t, prisma.customer, "update", async () => {
    updateCalled = true;
  });

  const response = responseRecorder();
  await updateCustomerController(
    {
      params: { id: "customer-1" },
      body: { unitNumber: "U".repeat(51) }
    },
    response
  );

  assert.equal(response.statusCode, 400);
  assert.equal(updateCalled, false);
});

test('ChatGPT order mapping callback runs inside the real create transaction and failure rolls back the order',async t=>{
 const db=installOrderCreationDatabase(t);
 replaceForTest(t,businessController,'isBusinessConfirmedClosed',async()=>false);
 replaceForTest(t,deliveryGeocodingService,'geocodeDeliveryAddress',async()=>needsReviewLocation);
 let seen;
 await assert.rejects(createChatGPTOrderController({body:firstOrderBody},responseRecorder(),async(tx,id)=>{seen=await tx.order.findUniqueOrThrow({where:{id}});throw new Error('mapping write failed');}),/mapping write failed/);
 assert.equal(seen.customerName,firstOrderBody.customerName);assert.equal(db.database.orders.length,0,'an order must not commit without its owner/reference mapping');
 const res=responseRecorder();let mapped;
 await createChatGPTOrderController({body:firstOrderBody},res,async(tx,id)=>{mapped=(await tx.order.findUniqueOrThrow({where:{id}})).id;});
 assert.equal(res.statusCode,201);assert.equal(db.database.orders.length,1);assert.equal(mapped,res.body.order.id);
});

test("website precheck and actual order controller reuse the same strict lookup", async (t) => {
  const database = installOrderCreationDatabase(t);
  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  let calls = 0;
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async (_address, options) => {
    calls++;
    assert.equal(options.requireRooftop, true);
    return verifiedLocation;
  });
  const body = { ...firstOrderBody, addressLine1: "12 Synthetic Street" };
  const { getVerifiedDeliveryAddress } = require("../dist/services/verifiedDeliveryAddress.service.js");
  await getVerifiedDeliveryAddress(body);
  const response = responseRecorder();
  await createOrderController({ body, headers: { origin: "https://www.speedysweeties.ca" } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(calls, 1);
  assert.equal(database.database.orders[0].deliveryLatitude, verifiedLocation.deliveryLatitude);
});


test("successful manual orders keep previous addresses and reuse the latest address including changed buzz code", async t => {
  const db = installOrderCreationDatabase(t);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);
  const { createManualOrderController } = require("../dist/controllers/order.controller.js");
  for (const [street, buzz] of [["10 First Synthetic Street", "111"], ["20 Second Synthetic Street", "222"], ["20 Second Synthetic Street", "333"]]) {
    const res = responseRecorder();
    await createManualOrderController({ body: { ...firstOrderBody, addressLine1: street, buzzCode: buzz } }, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.addressBookFull, false);
  }
  assert.equal(db.database.addresses.length, 2);
  assert.deepEqual(db.database.addresses.map(a => [a.label, a.isDefault, a.buzzCode]), [["Address 1", false, "111"], ["Address 2", true, "333"]]);
  assert.equal(db.database.orders[1].buzzCode, "222", "existing order snapshot must not change");
});

test("a full saved list still accepts the order and remembers the profile address without deleting entries", async t => {
  const db = installOrderCreationDatabase(t);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);
  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  db.database.addresses.push(...Array.from({ length: 20 }, (_, i) => ({ id: String(i), customerId: "customer-1", label: `Address ${i + 1}`, addressLine1: `${i + 100} Synthetic Street`, unitNumber: null, buzzCode: null, city: "Guelph", province: "ON", isDefault: i === 0 })));
  const res = responseRecorder();
  await createOrderController({ body: firstOrderBody }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.addressBookFull, true);
  assert.equal(db.database.customer.addressLine1, firstOrderBody.addressLine1);
  assert.equal(db.database.addresses.length, 20);
  assert.equal(db.database.addresses[0].isDefault, true);
});

test("address-book write failure rolls back both the new order and the profile change", async t => {
  const db = installOrderCreationDatabase(t);
  replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);
  replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
  const service = require("../dist/services/customerSavedAddress.service.js");
  replaceForTest(t, service, "rememberOrderAddress", async () => { throw new Error("address write failed"); });
  await assert.rejects(createOrderController({ body: firstOrderBody }, responseRecorder()), /address write failed/);
  assert.equal(db.database.customer, null);
  assert.equal(db.database.orders.length, 0);
  assert.equal(db.database.addresses.length, 0);
});

for (const scenario of [
  { name: "new street, omitted access", patch: { addressLine1: "20 New Street" }, unit: null, buzz: null },
  { name: "new city, omitted access", patch: { city: "Cambridge" }, unit: null, buzz: null },
  { name: "new province, omitted access", patch: { province: "Quebec" }, unit: null, buzz: null },
  { name: "new embedded unit, omitted access", patch: { addressLine1: "Unit 2, 10A Industrial Dr" }, unit: null, buzz: null },
  { name: "new address, explicit unit only", patch: { addressLine1: "20 New Street", unitNumber: "7" }, unit: "7", buzz: null },
  { name: "same address, explicit blank access", patch: { unitNumber: "", buzzCode: null }, unit: null, buzz: null },
]) {
  test(`order address and next dispatcher selection stay coherent: ${scenario.name}`, async t => {
    const db = installOrderCreationDatabase(t, { id: "customer-1", ...firstOrderBody,
      recurringDriverNotes: null, loyaltyFreeDelivery: false });
    replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
    replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);
    const body = { ...firstOrderBody };
    delete body.unitNumber; delete body.buzzCode;
    Object.assign(body, scenario.patch);
    const response = responseRecorder();
    await createOrderController({ body }, response);
    assert.equal(response.statusCode, 201);
    for (const address of [db.database.customer, db.database.orders[0], db.database.addresses[0]]) {
      assert.equal(address.unitNumber, scenario.unit);
      assert.equal(address.buzzCode, scenario.buzz);
      assert.equal(address.addressLine1, body.addressLine1);
    }
    const { initialCustomerAddress } = await import("../speedy-dispatcher/src/customerAddressSelection.ts");
    const selected = initialCustomerAddress({ ...db.database.customer, savedAddresses: db.database.addresses });
    assert.equal(selected.unitNumber, scenario.unit);
    assert.equal(selected.buzzCode, scenario.buzz);
    assert.equal(selected.addressLine1, body.addressLine1);
  });
}

for (const patch of [{ addressLine1: "20 New Street" }, { city: "Cambridge" }, { province: "Quebec" }]) {
  test(`profile civic edit clears omitted access: ${Object.keys(patch)[0]}`, async t => {
    const existing = { id: "customer-1", ...firstOrderBody, fullName: "Test Customer", phone: "519-555-0100" };
    replaceForTest(t, prisma.customer, "findUnique", async () => existing);
    let updated;
    replaceForTest(t, prisma.customer, "update", async ({ data }) => (updated = { ...existing, ...data }));
    await updateCustomerController({ params: { id: existing.id }, body: patch }, responseRecorder());
    assert.equal(updated.unitNumber, null);
    assert.equal(updated.buzzCode, null);
  });
}

for (const scenario of [
  { patch: {}, unit: "4B", buzz: "1234", name: "unchanged civic address" },
  { patch: { addressLine1: "20 New Street" }, unit: null, buzz: null, name: "new street" },
  { patch: { city: "Cambridge" }, unit: null, buzz: null, name: "new city" },
  { patch: { province: "Quebec" }, unit: null, buzz: null, name: "new province" },
  { patch: { unitNumber: "", buzzCode: null }, unit: null, buzz: null, name: "explicit clears" },
  { patch: { addressLine1: "20 New Street", unitNumber: "9", buzzCode: "900" }, unit: "9", buzz: "900", name: "new address and access" },
]) {
  test(`order edit keeps profile and order access coherent: ${scenario.name}`, async t => {
    const db = installOrderCreationDatabase(t);
    replaceForTest(t, businessController, "isBusinessConfirmedClosed", async () => false);
    replaceForTest(t, deliveryGeocodingService, "geocodeDeliveryAddress", async () => needsReviewLocation);
    await createOrderController({ body: firstOrderBody }, responseRecorder());
    const body = { ...firstOrderBody };
    delete body.unitNumber; delete body.buzzCode;
    Object.assign(body, scenario.patch);
    const response = responseRecorder();
    await updateOrderDetailsController({ params: { id: db.database.orders[0].id }, body }, response);
    assert.equal(response.statusCode, 200);
    for (const address of [db.database.customer, db.database.orders[0]]) {
      assert.equal(address.unitNumber, scenario.unit);
      assert.equal(address.buzzCode, scenario.buzz);
    }
  });
}

test('creation diagnostics distinguish a committed order from a later dispatch failure', async t => {
  const { withDiagnosticContext } = require('../dist/utils/operationalDiagnostics');
  const { randomUUID } = require('node:crypto');
  const events = [];
  for (const level of ['log', 'warn', 'error']) replaceForTest(t, console, level, line => {
    if (line.startsWith('{')) events.push(JSON.parse(line));
  });
  const db = installOrderCreationDatabase(t);
  replaceForTest(t, deliveryGeocodingService, 'geocodeDeliveryAddress', async () => needsReviewLocation);
  replaceForTest(t, businessController, 'isBusinessConfirmedClosed', async () => false);
  const dispatch = require('../dist/services/autoDispatchPickupPlan.service');
  replaceForTest(t, dispatch, 'autoDispatchCreatedOrderWithPickupPlan', async () => { throw new Error('dispatch unavailable'); });
  const requestId = randomUUID();
  await assert.rejects(withDiagnosticContext(requestId, () => createOrderController({ body: firstOrderBody }, responseRecorder())), /dispatch unavailable/);
  assert.equal(db.database.orders.length, 1);
  const committed = events.find(e => e.event === 'ORDER_CREATE' && e.outcome === 'committed');
  assert.equal(committed.orderNumber, 101);
  assert.equal(committed.requestId, requestId);
  for (const secret of [firstOrderBody.customerName, firstOrderBody.customerPhone, firstOrderBody.addressLine1]) assert(!JSON.stringify(events).includes(secret));
});

test('rolled back order creation never logs a committed order', async t => {
  const events = [];
  for (const level of ['log', 'warn', 'error']) replaceForTest(t, console, level, line => {
    if (line.startsWith('{')) events.push(JSON.parse(line));
  });
  installOrderCreationDatabase(t);
  replaceForTest(t, deliveryGeocodingService, 'geocodeDeliveryAddress', async () => needsReviewLocation);
  replaceForTest(t, businessController, 'isBusinessConfirmedClosed', async () => false);
  const service = require('../dist/services/customerSavedAddress.service');
  replaceForTest(t, service, 'rememberOrderAddress', async () => { throw new Error('address write failed'); });
  await assert.rejects(createOrderController({ body: firstOrderBody }, responseRecorder()), /address write failed/);
  assert(!events.some(e => e.event === 'ORDER_CREATE' && e.outcome === 'committed'));
});
