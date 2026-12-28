const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

test('loyalty cancellation migration, creation, rollback and races on isolated PostgreSQL', {
  skip: process.env.CHECK_LOYALTY_CANCELLATION_DATABASE !== 'yes'
}, async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/speedy_loyalty_cancellation_synthetic');
  const { prisma: db } = require('../dist/lib/prisma');
  assert.equal(await db.order.count(), 0, 'requires a fresh disposable database');
  t.after(() => db.$disconnect());
  // Exercise the checked-in SQL, not just the Prisma schema definition.
  await db.$executeRawUnsafe('DROP TABLE "OrderLoyaltyRedemption"');
  const sql = readFileSync('prisma/migrations/20261227160000_order_loyalty_redemption/migration.sql', 'utf8');
  for (const statement of sql.split(';').filter(s => s.trim())) await db.$executeRawUnsafe(statement);

  const business = require('../dist/controllers/business.controller');
  const geocoding = require('../dist/services/deliveryGeocoding.service');
  const dispatch = require('../dist/services/autoDispatchPickupPlan.service');
  const loyalty = require('../dist/services/loyalty.service');
  const notifications = require('../dist/services/customerOrderNotification.service');
  const { createOrderController: create, updateOrderStatusController: cancel } = require('../dist/controllers/order.controller');
  const { driverActionController: deliver } = require('../dist/controllers/driverAction.controller');
  const replace = (obj, key, fn) => { const old = obj[key]; obj[key] = fn; t.after(() => { obj[key] = old; }); };
  replace(business, 'isBusinessConfirmedClosed', async () => false);
  replace(geocoding, 'geocodeDeliveryAddress', async () => ({ geocodeStatus: 'VERIFIED', deliveryLatitude: 43.5, deliveryLongitude: -80.2 }));
  replace(dispatch, 'autoDispatchCreatedOrderWithPickupPlan', async () => ({ dispatched: false }));
  replace(loyalty, 'sendCustomerLoyaltyNotification', async () => {});
  replace(notifications, 'sendCustomerOrderNotification', async () => {});
  let sequence = 0;
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  async function newCustomer() {
    const phone = `519555${String(++sequence).padStart(4, '0')}`;
    return db.customer.create({ data: { fullName: 'Synthetic Loyalty', normalizedFullName: 'synthetic loyalty',
      phone, normalizedPhone: phone, addressLine1: '1 Synthetic Street', city: 'Guelph', province: 'ON',
      loyaltyRewardBalance: 1, loyaltyFreeDelivery: true, loyaltyRewardsEarned: 1,
      loyaltyProgressMonth: loyalty.getCurrentLoyaltyMonth() } });
  }
  async function createFor(customer, source = 'ANDROID_APP') {
    const res = response();
    await create({ headers: {}, body: { customerName: customer.fullName, customerPhone: customer.phone,
      customerEmail: `${customer.phone}@example.invalid`, addressLine1: customer.addressLine1,
      city: customer.city, province: customer.province, paymentMethod: 'CASH', orderSource: source,
      items: [{ name: 'Synthetic chips', quantity: 1, unitPrice: 2 }] } }, res);
    assert.equal(res.statusCode, 201);
    return res.body.order;
  }
  async function cancelOrder(id, role = 'DISPATCHER') {
    const res = response();
    await cancel({ params: { id }, body: { orderStatus: 'CANCELLED', cancellationReason: 'Synthetic cancellation' }, user: { userId: 'synthetic-staff', role } }, res);
    return res;
  }
  const balance = id => db.customer.findUniqueOrThrow({ where: { id } });
  const redemption = id => db.orderLoyaltyRedemption.findUnique({ where: { orderId: id } });

  await t.test('Android and iOS creation records the debit and cancellation restores it once', async () => {
    for (const source of ['ANDROID_APP', 'IOS_APP']) {
      const customer = await newCustomer(); const order = await createFor(customer, source);
      assert.equal((await balance(customer.id)).loyaltyRewardBalance, 0);
      assert.equal((await redemption(order.id)).customerId, customer.id);
      const responses = await Promise.all(Array.from({ length: 8 }, () => cancelOrder(order.id)));
      assert.equal(responses.filter(r => r.statusCode === 200).length, 1);
      assert.ok(responses.every(r => [200, 409].includes(r.statusCode)));
      assert.equal((await balance(customer.id)).loyaltyRewardBalance, 1);
      assert.equal((await balance(customer.id)).loyaltyRewardsUsed, 0);
      assert.ok((await redemption(order.id)).refundedAt);
    }
  });

  await t.test('all cancellable stages return the reward; drivers remain forbidden', async () => {
    for (const status of ['PLACED', 'DISPATCHED', 'ACCEPTED', 'OUT_FOR_DELIVERY']) {
      const customer = await newCustomer(); const order = await createFor(customer);
      await db.order.update({ where: { id: order.id }, data: { orderStatus: status } });
      assert.equal((await cancelOrder(order.id, 'DRIVER')).statusCode, 403);
      assert.equal((await cancelOrder(order.id, 'ADMIN')).statusCode, 200);
      assert.equal((await balance(customer.id)).loyaltyRewardBalance, 1);
    }
  });

  await t.test('month rollover and changed order contact still refund the original customer', async () => {
    const original = await newCustomer(); const order = await createFor(original);
    const replacement = await newCustomer();
    await db.order.update({ where: { id: order.id }, data: { customerId: replacement.id } });
    await db.customer.update({ where: { id: original.id }, data: { loyaltyProgressMonth: '2027-01', loyaltyCompletedOrders: 3 } });
    assert.equal((await cancelOrder(order.id)).statusCode, 200);
    const saved = await balance(original.id);
    assert.equal(saved.loyaltyRewardBalance, 1);
    assert.equal(saved.loyaltyProgressMonth, '2027-01');
    assert.equal(saved.loyaltyCompletedOrders, 3);
    assert.equal(saved.loyaltyRewardsEarned, 1);
    assert.equal((await balance(replacement.id)).loyaltyRewardBalance, 1);
  });

  await t.test('failed refund rolls back cancellation and claim, then retry succeeds', async () => {
    const customer = await newCustomer(); const order = await createFor(customer);
    await db.$executeRawUnsafe(`CREATE FUNCTION loyalty_refund_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic refund failure'; END; $$`);
    await db.$executeRawUnsafe('CREATE TRIGGER loyalty_refund_fail BEFORE UPDATE ON "Customer" FOR EACH ROW EXECUTE FUNCTION loyalty_refund_fail()');
    try { await assert.rejects(cancelOrder(order.id), /synthetic refund failure/); }
    finally {
      await db.$executeRawUnsafe('DROP TRIGGER loyalty_refund_fail ON "Customer"');
      await db.$executeRawUnsafe('DROP FUNCTION loyalty_refund_fail()');
    }
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).orderStatus, 'PLACED');
    assert.equal((await redemption(order.id)).refundedAt, null);
    assert.equal((await balance(customer.id)).loyaltyRewardBalance, 0);
    assert.equal((await cancelOrder(order.id)).statusCode, 200);
    assert.equal((await balance(customer.id)).loyaltyRewardBalance, 1);
  });

  await t.test('failed ledger creation rolls back both order and reward debit', async () => {
    const customer = await newCustomer(); const before = await db.order.count();
    await db.$executeRawUnsafe(`CREATE FUNCTION loyalty_record_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic ledger failure'; END; $$`);
    await db.$executeRawUnsafe('CREATE TRIGGER loyalty_record_fail BEFORE INSERT ON "OrderLoyaltyRedemption" FOR EACH ROW EXECUTE FUNCTION loyalty_record_fail()');
    try { await assert.rejects(createFor(customer), /synthetic ledger failure/); }
    finally {
      await db.$executeRawUnsafe('DROP TRIGGER loyalty_record_fail ON "OrderLoyaltyRedemption"');
      await db.$executeRawUnsafe('DROP FUNCTION loyalty_record_fail()');
    }
    assert.equal(await db.order.count(), before);
    assert.equal((await balance(customer.id)).loyaltyRewardBalance, 1);
    assert.equal((await balance(customer.id)).loyaltyRewardsUsed, 0);
  });

  await t.test('legacy notes, non-app orders and deleted customers cannot mint rewards', async () => {
    const customer = await newCustomer(); const web = await createFor(customer, 'WEBFLOW');
    assert.equal(await redemption(web.id), null);
    await db.order.update({ where: { id: web.id }, data: { additionalNotes: 'LOYALTY REWARD: Customer earned free delivery.' } });
    assert.equal((await cancelOrder(web.id)).statusCode, 200);
    assert.equal((await balance(customer.id)).loyaltyRewardBalance, 1);
    const app = await createFor(customer);
    await db.customer.delete({ where: { id: customer.id } });
    assert.equal((await redemption(app.id)).customerId, null);
    assert.equal((await cancelOrder(app.id)).statusCode, 200);
    assert.equal(await db.customer.findUnique({ where: { id: customer.id } }), null);
  });

  await t.test('cancellation racing a new redemption preserves reward accounting', async () => {
    const customer = await newCustomer(); const oldOrder = await createFor(customer);
    const [cancelled, nextOrder] = await Promise.all([cancelOrder(oldOrder.id), createFor(customer)]);
    assert.equal(cancelled.statusCode, 200);
    const outstanding = await db.orderLoyaltyRedemption.count({ where: { customerId: customer.id, refundedAt: null } });
    const saved = await balance(customer.id);
    assert.equal(saved.loyaltyRewardBalance + outstanding, 1);
    assert.equal(saved.loyaltyRewardsUsed, outstanding);
    assert.equal((await cancelOrder(nextOrder.id)).statusCode, 200);
    assert.equal((await balance(customer.id)).loyaltyRewardBalance, 1);
  });

  await t.test('completion racing cancellation cannot both earn progress and return the reward', async () => {
    const customer = await newCustomer(); const order = await createFor(customer);
    const driver = await db.user.create({ data: { email: 'loyalty-driver@example.invalid', passwordHash: 'synthetic-only', role: 'DRIVER' } });
    await db.order.update({ where: { id: order.id }, data: { orderStatus: 'OUT_FOR_DELIVERY', assignedDriverId: driver.id,
      digitalReceipt: { create: { receiptNumber: 'loyalty-race', createdByDriverId: driver.id, itemTotal: 2, deliveryCharge: 0, taxOrFees: 0, grandTotal: 2 } } } });
    const completion = response();
    const [cancelled] = await Promise.all([cancelOrder(order.id), deliver({ params: { id: order.id }, body: { action: 'DELIVERED' }, user: { userId: driver.id, role: 'DRIVER' } }, completion)]);
    const saved = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const state = await balance(customer.id);
    if (saved.orderStatus === 'CANCELLED') {
      assert.equal(cancelled.statusCode, 200); assert.equal(completion.statusCode, 409);
      assert.equal(state.loyaltyRewardBalance, 1); assert.equal(state.loyaltyCompletedOrders, 0);
    } else {
      assert.equal(saved.orderStatus, 'DELIVERED');
      assert.equal(completion.statusCode, 200); assert.equal(cancelled.statusCode, 409);
      assert.equal(state.loyaltyRewardBalance, 0); assert.equal(state.loyaltyCompletedOrders, 1);
      assert.equal((await redemption(order.id)).refundedAt, null);
    }
  });
});
