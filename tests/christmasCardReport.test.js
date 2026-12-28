const { test } = require('node:test');
const assert = require('node:assert/strict');
const { christmasCardReport } = require('../dist/services/christmasCardReport.service');
const now = new Date('2026-12-14T17:00:00Z');
const row = (id, phone, extra = {}) => ({ id, customerId: 'c' + id, customerName: 'Customer ' + id, phone,
  addressLine1: '1 Synthetic Street', city: 'Guelph', unitNumber: null, createdAt: now,
  customer: { normalizedPhone: phone }, orderStatus: 'DELIVERED', ...extra });
const card = (customerId, phone, extra = {}) => ({ customerId, decidedAt: now, recordedByDriverId: 'rob',
  recordedByDriverName: 'Rob Driver', attributionSource: 'AUTHENTICATED_DRIVER',
  customer: { normalizedPhone: phone }, order: { orderNumber: 12 }, ...extra });
const options = { status: 'ALL', search: '', page: 1 };
function fixture(orders, decisions = []) {
  return { order: { findMany: async ({ where }) => {
    assert.equal(where.createdAt.gte.toISOString(), '2026-12-01T05:00:00.000Z');
    assert.ok(where.createdAt.lt <= new Date('2027-01-01T05:00:00Z'));
    assert.equal(where.privacyErasedAt, null);
    assert.ok(where.OR[1].cancellationReason.not.startsWith('Synthetic test order:'));
    return orders;
  } }, christmasCardDecision: { findMany: async ({ where }) => {
    assert.equal(where.given, true); assert.equal(where.year, 2026);
    assert.deepEqual(where.order, { privacyErasedAt: null }); return decisions;
  } } };
}
test('same-phone customers combine and a later yes wins over missing/no decisions', async () => {
  const tx = fixture([row('1', '+1 (519) 555-0101'), row('2', '5195550101', { orderStatus: 'CANCELLED' }),
    row('3', '5195550102', { orderStatus: 'PLACED' })], [card('c2', '5195550101')]);
  const report = await christmasCardReport(tx, options, now);
  assert.deepEqual(report.summary, { customers: 2, received: 1, notRecorded: 1 });
  assert.equal(report.customers[0].orderCount, 2);
  assert.equal(report.customers[0].deliveredCount, 1);
  assert.equal(report.customers[0].cancelledCount, 1);
  assert.equal(report.customers[0].card.driverName, 'Rob Driver');
  assert.equal(report.customers[1].card, null);
  const missing = await christmasCardReport(tx, { ...options, status: 'NOT_RECORDED' }, now);
  assert.equal(missing.total, 1);
  assert.deepEqual(missing.summary, report.summary);
  assert.equal((await christmasCardReport(tx, { ...options, search: 'rob' }, now)).total, 1);
  assert.equal((await christmasCardReport(tx, { ...options, search: '5550101' }, now)).total, 1);
});
test('unlinked or invalid-phone orders remain visible without combining unrelated people', async () => {
  const tx = fixture([row('1', '', { customerId: null, customer: null }), row('2', '', { customerId: null, customer: null }),
    row('3', '5195550103', { customerId: null, customer: null })], [card('legacy', '5195550103')]);
  const report = await christmasCardReport(tx, options, now);
  assert.deepEqual(report.summary, { customers: 3, received: 1, notRecorded: 2 });
});
test('customer ID still matches an earlier card after a phone edit; snapshots can be absent', async () => {
  const tx = fixture([row('1', '5195550111')], [card('c1', '5195550101', { recordedByDriverName: null })]);
  const report = await christmasCardReport(tx, options, now);
  assert.equal(report.summary.received, 1);
  assert.equal(report.customers[0].card.driverName, null);
});
test('pagination is complete and campaign remains readable after December', async () => {
  const tx = fixture(Array.from({ length: 121 }, (_, i) => row(String(i), String(5195550100 + i))));
  const first = await christmasCardReport(tx, options, new Date('2027-02-01T00:00:00Z'));
  const last = await christmasCardReport(tx, { ...options, page: 3 }, now);
  assert.equal(first.total, 121); assert.equal(first.customers.length, 50);
  assert.equal(last.customers.length, 21);
  assert.equal(first.through.toISOString(), '2027-01-01T05:00:00.000Z');
});
test('legacy decisions during rollout show historical assignment without claiming an authenticated capture', async () => {
  const tx = fixture([row('1', '5195550101')], [card('c1', '5195550101', {
    recordedByDriverId: null, recordedByDriverName: null, attributionSource: null,
    order: { orderNumber: 12, assignedDriverId: 'rob', assignedDriver: { firstName: 'Rob', lastName: 'Driver' } }
  })]);
  const report = await christmasCardReport(tx, options, now);
  assert.equal(report.customers[0].card.driverName, 'Rob Driver');
  assert.equal(report.customers[0].card.attributionSource, 'ORDER_ASSIGNMENT');
});


test('driver reminder shutdown preserves the full December report window and recorded cards', async () => {
  const afterShutdown = new Date('2026-12-27T17:00:00Z');
  const report = await christmasCardReport(fixture([row('1', '5195550101')], [card('c1', '5195550101')]), options, afterShutdown);
  assert.equal(report.through.toISOString(), afterShutdown.toISOString());
  assert.equal(report.summary.received, 1);
  assert.equal(report.customers[0].card.driverName, 'Rob Driver');
});
