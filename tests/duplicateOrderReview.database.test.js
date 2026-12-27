const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

test('duplicate review migration, real submissions and dispatch decisions on isolated PostgreSQL', {
  skip: process.env.CHECK_DUPLICATE_REVIEW_DATABASE !== 'yes'
}, async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/speedy_duplicate_review_synthetic');
  const { prisma: db } = require('../dist/lib/prisma');
  assert.equal(await db.order.count(), 0, 'requires a fresh disposable database');
  t.after(() => db.$disconnect());
  await db.$executeRawUnsafe('ALTER TABLE "Order" DROP COLUMN "submissionFingerprint", DROP COLUMN "duplicateReviewRequired", DROP COLUMN "possibleDuplicateOrderNumber"');
  const migration = readFileSync('prisma/migrations/20261227190000_duplicate_order_review/migration.sql', 'utf8');
  for (const sql of migration.split(';').filter(s => s.trim())) await db.$executeRawUnsafe(sql);

  const business = require('../dist/controllers/business.controller');
  const geocoding = require('../dist/services/deliveryGeocoding.service');
  const loyalty = require('../dist/services/loyalty.service');
  const assignmentNotification = require('../dist/services/driverAssignmentNotification.service');
  const { createOrderController: create, createManualOrderController: manual,
    updateOrderStatusController: cancel, updateOrderDetailsController: edit } = require('../dist/controllers/order.controller');
  const { assignDriverToOrderController: assign } = require('../dist/controllers/orderAssignment.controller');
  const { autoDispatchCreatedOrderWithPickupPlan: auto } = require('../dist/services/autoDispatchPickupPlan.service');
  const { preventDuplicatePublicOrderSubmission: guard, createOrderSubmissionFingerprint: fingerprint } = require('../dist/middleware/orderDuplicateGuard');
  const replace = (obj, key, fn) => { const old = obj[key]; obj[key] = fn; t.after(() => { obj[key] = old; }); };
  replace(business, 'isBusinessConfirmedClosed', async () => false);
  replace(geocoding, 'geocodeDeliveryAddress', async () => ({ geocodeStatus: 'VERIFIED', deliveryLatitude: 43.5, deliveryLongitude: -80.2 }));
  replace(loyalty, 'sendCustomerLoyaltyNotification', async () => {});
  let driverPushes = 0;
  replace(assignmentNotification, 'sendDriverAssignmentNotification', async () => { driverPushes++; });
  replace(global, 'fetch', async () => { throw Error('No network calls are permitted by this test'); });
  const previousAuto = process.env.AUTO_DISPATCH_ENABLED;
  process.env.AUTO_DISPATCH_ENABLED = 'true';
  t.after(() => { if (previousAuto === undefined) delete process.env.AUTO_DISPATCH_ENABLED; else process.env.AUTO_DISPATCH_ENABLED = previousAuto; });
  await db.systemSetting.create({ data: { key: 'autoDispatchEnabled', value: 'true' } });
  await db.systemSetting.create({ data: { key: 'googleLiveTrafficEnabled', value: 'false' } });
  // No driver until manual-review tests, so ordinary orders remain PLACED.
  const staff = await db.user.create({ data: { email: 'review-staff@example.invalid', passwordHash: 'synthetic-only', role: 'DISPATCHER' } });
  let sequence = 0;
  const body = (source = 'ANDROID_APP') => {
    const phone = `519556${String(++sequence).padStart(4, '0')}`;
    return { customerName: 'Synthetic Duplicate', customerPhone: phone,
      customerEmail: `${phone}@example.invalid`, addressLine1: '1 Synthetic Street', city: 'Guelph', province: 'ON',
      unitNumber: '2', buzzCode: '123', paymentMethod: 'CASH', orderSource: source, additionalNotes: 'Use side door.',
      items: [{ name: 'Synthetic chips', quantity: 1, unitPrice: 2 }] };
  };
  const response = () => ({ statusCode: 200, events: {}, once(event, fn) { this.events[event] = fn; },
    status(n) { this.statusCode = n; return this; }, json(body) { this.body = body; return this; } });
  async function submit(payload, controller = create) {
    const res = response();
    await controller({ headers: {}, body: payload, user: { userId: staff.id, role: 'DISPATCHER' } }, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.ok(res.body.trackingToken);
    assert.equal(Object.hasOwn(res.body.order, 'submissionFingerprint'), false);
    return res.body.order;
  }
  async function call(controller, id, payload) {
    const res = response();
    await controller({ params: { id }, body: payload, user: { userId: staff.id, role: 'DISPATCHER' } }, res);
    return res;
  }
  const saved = id => db.order.findUniqueOrThrow({ where: { id } });

  await t.test('existing short blocker stays intact; an expired reservation produces a saved review hold', async () => {
    const payload = body(); const start = Date.now(); const firstResponse = response(); let allowed = false;
    await guard({ body: payload }, firstResponse, () => { allowed = true; }); assert.equal(allowed, true);
    const key = `orderSubmission:${fingerprint(payload)}`;
    const reservation = await db.systemSetting.findUniqueOrThrow({ where: { key } });
    assert.ok(Date.parse(reservation.value) - start >= 59000 && Date.parse(reservation.value) - start <= 62000);
    const original = await submit(payload);
    const blocked = response();
    await guard({ body: payload }, blocked, () => assert.fail('short duplicate must be blocked'));
    assert.equal(blocked.statusCode, 409);
    await db.systemSetting.update({ where: { key }, data: { value: new Date(Date.now() - 1000).toISOString() } });
    const retry = response(); allowed = false;
    await guard({ body: payload }, retry, () => { allowed = true; }); assert.equal(allowed, true);
    const duplicate = await submit(payload);
    assert.notEqual(duplicate.id, original.id);
    const order = await saved(duplicate.id);
    assert.equal(order.duplicateReviewRequired, true);
    assert.equal(order.possibleDuplicateOrderNumber, original.orderNumber);
    assert.match(order.additionalNotes, new RegExp(`^POSSIBLE DUPLICATE of order #${original.orderNumber}`));
    assert.ok(order.additionalNotes.endsWith('Use side door.'));
    assert.equal(order.orderStatus, 'PLACED'); assert.equal(order.assignedDriverId, null);
    assert.deepEqual(await auto(order.id), { dispatched: false, reason: 'DUPLICATE_REVIEW_REQUIRED' });
    assert.equal(driverPushes, 0);
  });

  await t.test('all customer channels match active orders without rejecting or confusing completed orders', async () => {
    for (const source of ['ANDROID_APP', 'IOS_APP', 'WEBFLOW']) {
      const payload = body(source); const original = await submit(payload);
      const duplicate = await submit(payload);
      assert.equal((await saved(duplicate.id)).possibleDuplicateOrderNumber, original.orderNumber);
      await call(cancel, duplicate.id, { orderStatus: 'CANCELLED' });
      await db.order.update({ where: { id: original.id }, data: { orderStatus: 'DELIVERED' } });
      assert.equal((await saved((await submit(payload)).id)).duplicateReviewRequired, false);
    }
  });

  await t.test('different customer, address, item, quantity, payment or notes are ordinary new orders', async () => {
    const payload = body(); await submit(payload);
    const changed = [
      { customerPhone: '5195579999', customerEmail: 'different@example.invalid' },
      { addressLine1: '2 Synthetic Street' }, { unitNumber: '3' },
      { items: [{ name: 'Synthetic pop', quantity: 1, unitPrice: 2 }] },
      { items: [{ name: 'Synthetic chips', quantity: 2, unitPrice: 2 }] },
      { paymentMethod: 'DEBIT' }, { additionalNotes: 'New instruction' }
    ];
    for (const change of changed) assert.equal((await saved((await submit({ ...payload, ...change })).id)).duplicateReviewRequired, false);
  });

  await t.test('all active stages and cross-channel retries qualify without matching erased records', async () => {
    for (const orderStatus of ['PLACED', 'DISPATCHED', 'ACCEPTED', 'OUT_FOR_DELIVERY']) {
      const payload = body('ANDROID_APP'); const original = await submit(payload);
      await db.order.update({ where: { id: original.id }, data: { orderStatus } });
      const retry = await submit({ ...payload, orderSource: 'IOS_APP' });
      assert.equal((await saved(retry.id)).possibleDuplicateOrderNumber, original.orderNumber);
    }
    const payload = body(); const erased = await submit(payload);
    await db.order.update({ where: { id: erased.id }, data: { privacyErasedAt: new Date() } });
    assert.equal((await saved((await submit(payload)).id)).duplicateReviewRequired, false);
  });

  await t.test('concurrent submissions serialize; every later identical order points to the first', async () => {
    const payload = body();
    const orders = await Promise.all(Array.from({ length: 3 }, () => submit(payload)));
    const rows = await db.order.findMany({ where: { id: { in: orders.map(o => o.id) } }, orderBy: { orderNumber: 'asc' } });
    assert.equal(rows[0].duplicateReviewRequired, false);
    assert.ok(rows.slice(1).every(o => o.duplicateReviewRequired && o.possibleDuplicateOrderNumber === rows[0].orderNumber));
  });

  await t.test('manual orders bypass review; old rows without fingerprints are never inferred from notes', async () => {
    const payload = body(); const original = await submit(payload);
    const telephone = await submit(payload, manual);
    assert.equal((await saved(telephone.id)).duplicateReviewRequired, false);
    assert.equal((await saved(telephone.id)).submissionFingerprint, null);
    await db.order.update({ where: { id: original.id }, data: { submissionFingerprint: null } });
    assert.equal((await saved((await submit(payload)).id)).duplicateReviewRequired, false);
  });

  await t.test('edits and forged client flags cannot clear a hold; warnings survive notes edits', async () => {
    const payload = body(); const original = await submit(payload);
    const duplicate = await submit({ ...payload, duplicateReviewRequired: false, possibleDuplicateOrderNumber: null, submissionFingerprint: 'forged' });
    assert.equal((await saved(duplicate.id)).duplicateReviewRequired, true);
    const edited = await call(edit, duplicate.id, { ...payload, additionalNotes: 'Edited note' });
    assert.equal(edited.statusCode, 200);
    const current = await saved(duplicate.id);
    assert.equal(current.duplicateReviewRequired, true);
    assert.ok(current.additionalNotes.startsWith(`POSSIBLE DUPLICATE of order #${original.orderNumber}`));
    assert.ok(current.additionalNotes.endsWith('Edited note'));
    assert.equal(current.submissionFingerprint, null);
    // Completing/cancelling the earlier order does not silently release this hold.
    await call(cancel, original.id, { orderStatus: 'CANCELLED' });
    assert.deepEqual(await auto(duplicate.id), { dispatched: false, reason: 'DUPLICATE_REVIEW_REQUIRED' });
  });

  await t.test('cancelling a held reward order preserves the earlier exactly-once loyalty fix', async () => {
    const payload = body(); const original = await submit(payload);
    await db.customer.update({ where: { id: original.customerId }, data: { loyaltyRewardBalance: 1, loyaltyRewardsEarned: 1, loyaltyFreeDelivery: true } });
    const held = await submit(payload);
    assert.ok(await db.orderLoyaltyRedemption.findUnique({ where: { orderId: held.id } }));
    assert.equal((await call(cancel, held.id, { orderStatus: 'CANCELLED' })).statusCode, 200);
    assert.equal((await call(cancel, held.id, { orderStatus: 'CANCELLED' })).statusCode, 409);
    assert.equal((await saved(held.id)).duplicateReviewRequired, false);
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: original.customerId } })).loyaltyRewardBalance, 1);
  });

  await t.test('only successful manual assignment releases the hold; driver selection and failed assignment do not', async () => {
    const payload = body(); await submit(payload); const held = await submit(payload);
    assert.equal((await call(assign, held.id, { driverId: null })).statusCode, 200);
    assert.equal((await saved(held.id)).duplicateReviewRequired, true);
    const driver = await db.user.create({ data: { email: 'review-driver@example.invalid', passwordHash: 'synthetic-only', role: 'DRIVER', isOnline: false } });
    assert.equal((await call(assign, held.id, { driverId: driver.id })).statusCode, 409);
    assert.equal((await saved(held.id)).duplicateReviewRequired, true);
    await db.user.update({ where: { id: driver.id }, data: { isOnline: true, lastSeenAt: new Date(), latitude: 43.5, longitude: -80.2, locationUpdatedAt: new Date() } });
    // Even with an eligible driver, retrying auto assignment cannot release it.
    assert.deepEqual(await auto(held.id), { dispatched: false, reason: 'DUPLICATE_REVIEW_REQUIRED' });
    assert.equal((await call(assign, held.id, { driverId: driver.id })).statusCode, 200);
    const reviewed = await saved(held.id);
    assert.equal(reviewed.duplicateReviewRequired, false); assert.equal(reviewed.orderStatus, 'DISPATCHED');
    assert.equal(reviewed.assignedDriverId, driver.id); assert.equal(reviewed.dispatchedByUserId, staff.id);
    assert.ok(reviewed.additionalNotes.startsWith('DUPLICATE REVIEW: dispatcher assigned'));
  });
});
