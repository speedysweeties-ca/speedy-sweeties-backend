const { test } = require('node:test');
const assert = require('node:assert/strict');
const { christmasCampaignActive, christmasCardForOrder } = require('../dist/services/christmasCard.service');
const rob = 'driver-rob';
const drivers = [rob, 'driver-miles', 'driver-bell', 'driver-ryan'];
const now = () => new Date('2026-12-10T17:00:00Z');
const completed = { id: 'a', assignedDriverId: rob, customerId: 'c1', orderStatus: 'DELIVERED', deliveredAt: now(), privacyErasedAt: null, customer: { normalizedPhone: '5195550101' } };
function fixture() {
  const orders = new Map([['a', completed], ['b', { ...completed, id: 'b', customerId: 'c2', orderStatus: 'ACCEPTED', deliveredAt: null }]]);
  const decisions = new Map();
  const tx = {
    $executeRaw: async () => {}, $queryRaw: async () => [],
    user: { findUnique: async ({ where }) => ({ firstName: where.id, lastName: "Driver" }) },
    order: { findFirst: async ({ where }) => orders.get(where.id)?.assignedDriverId === where.assignedDriverId ? orders.get(where.id) : null },
    christmasCardDecision: {
      findFirst: async ({ where }) => [...decisions.values()].find(d => d.year === where.year && d.given && (d.customerId === where.OR[0].customerId || orders.get(d.orderId)?.customer.normalizedPhone === where.OR[1].customer.normalizedPhone)) || null,
      findUnique: async ({ where }) => decisions.get(where.orderId) || null,
      create: async ({ data }) => { assert.ok(!decisions.has(data.orderId)); decisions.set(data.orderId, data); return data; }
    }
  };
  return { tx, orders, decisions };
}
test('campaign uses exact Toronto boundaries for every identified driver', () => {
  for (const [date, expected] of [['2026-12-01T04:59:59.999Z', false], ['2026-12-01T05:00:00Z', true], ['2026-12-26T04:59:59.999Z', true], ['2026-12-26T05:00:00Z', false], ['2026-12-26T17:00:00Z', false], ['2027-12-01T05:00:00Z', false]]) {
    for (const driver of drivers) assert.equal(christmasCampaignActive(driver, new Date(date)), expected);
  }
  for (const invalid of ['', '   ']) assert.equal(christmasCampaignActive(invalid, now()), false);
});
test('yes suppresses repeats across profiles; retries cannot create duplicate decisions', async () => {
  const { tx, decisions } = fixture();
  assert.equal((await christmasCardForOrder(tx, rob, 'b', undefined, now)).status, 'REMIND');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', undefined, now)).status, 'CONFIRM');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, now)).status, 'GIVEN');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, now)).status, 'GIVEN');
  assert.equal((await christmasCardForOrder(tx, rob, 'b', undefined, now)).status, 'GIVEN');
  assert.equal(decisions.size, 1);
  assert.equal(decisions.get('a').recordedByDriverId, rob);
  assert.equal(decisions.get('a').recordedByDriverName, rob + ' Driver');
  assert.equal(decisions.get('a').attributionSource, 'AUTHENTICATED_DRIVER');
  assert.deepEqual(decisions.get('a').decidedAt, now());
});
test('no suppresses only the answered order, leaving a later delivery eligible', async () => {
  const { tx, orders } = fixture();
  assert.equal((await christmasCardForOrder(tx, rob, 'a', false, now)).status, 'DECLINED');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', undefined, now)).status, 'DECLINED');
  assert.equal((await christmasCardForOrder(tx, rob, 'b', undefined, now)).status, 'REMIND');
  orders.set('b', { ...orders.get('b'), orderStatus: 'DELIVERED', deliveredAt: now() });
  assert.equal((await christmasCardForOrder(tx, rob, 'b', true, now)).status, 'GIVEN');
});
test('refuses another driver’s order, unassigned, incomplete, erased, cancelled and out-of-season writes', async () => {
  const { tx, orders, decisions } = fixture();
  assert.equal((await christmasCardForOrder(tx, 'other', 'a', true, now)).httpStatus, 404);
  assert.equal((await christmasCardForOrder(tx, rob, 'missing', true, now)).httpStatus, 404);
  assert.equal((await christmasCardForOrder(tx, rob, 'b', true, now)).httpStatus, 409);
  for (const patch of [{ orderStatus: 'CANCELLED' }, { privacyErasedAt: now() }, { customerId: null }, { deliveredAt: new Date('2026-11-30T23:00:00Z') }]) {
    orders.set('a', { ...completed, ...patch });
    assert.equal((await christmasCardForOrder(tx, rob, 'a', true, now)).httpStatus, 409);
  }
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, () => new Date('2027-01-01T05:00:00Z'))).httpStatus, 403);
  assert.equal(decisions.size, 0);
});
test('expiry while waiting for the lock fails closed', async () => {
  const { tx, decisions } = fixture(); let calls = 0;
  const clock = () => new Date(calls++ ? '2026-12-26T05:00:00Z' : '2026-12-26T04:59:59Z');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, clock)).httpStatus, 403);
  assert.equal(decisions.size, 0);
});

test('every driver can remind, confirm and record their assigned delivery', async () => {
  for (const driver of drivers) {
    const { tx, orders, decisions } = fixture();
    orders.set('a', { ...completed, assignedDriverId: driver, orderStatus: 'ACCEPTED', deliveredAt: null });
    assert.equal((await christmasCardForOrder(tx, driver, 'a', undefined, now)).status, 'REMIND');
    orders.set('a', { ...completed, assignedDriverId: driver });
    assert.equal((await christmasCardForOrder(tx, driver, 'a', undefined, now)).status, 'CONFIRM');
    assert.equal((await christmasCardForOrder(tx, driver, 'a', true, now)).status, 'GIVEN');
    assert.equal(decisions.size, 1);
  }
});
test('a card recorded by one driver suppresses another driver’s reminder across customer profiles', async () => {
  const { tx, orders, decisions } = fixture();
  orders.set('b', { ...orders.get('b'), assignedDriverId: 'driver-miles' });
  assert.equal((await christmasCardForOrder(tx, 'driver-miles', 'b', undefined, now)).status, 'REMIND');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, now)).status, 'GIVEN');
  assert.equal((await christmasCardForOrder(tx, 'driver-miles', 'b', undefined, now)).status, 'GIVEN');
  assert.equal((await christmasCardForOrder(tx, 'driver-miles', 'a', undefined, now)).httpStatus, 404);
  assert.equal(decisions.size, 1);
});
test('a no answer allows a subsequent delivery by another driver to give a card', async () => {
  const { tx, orders } = fixture();
  orders.set('b', { ...orders.get('b'), assignedDriverId: 'driver-ryan' });
  assert.equal((await christmasCardForOrder(tx, rob, 'a', false, now)).status, 'DECLINED');
  assert.equal((await christmasCardForOrder(tx, 'driver-ryan', 'b', undefined, now)).status, 'REMIND');
  orders.set('b', { ...orders.get('b'), orderStatus: 'DELIVERED', deliveredAt: now() });
  assert.equal((await christmasCardForOrder(tx, 'driver-ryan', 'b', true, now)).status, 'GIVEN');
});

test('retry by another driver cannot replace the original actor or date', async () => {
  const { tx, orders, decisions } = fixture();
  await christmasCardForOrder(tx, rob, 'a', true, now);
  const original = { ...decisions.get('a') };
  orders.set('a', { ...completed, assignedDriverId: 'driver-miles' });
  assert.equal((await christmasCardForOrder(tx, 'driver-miles', 'a', true, now)).status, 'GIVEN');
  assert.deepEqual(decisions.get('a'), original);
});


test('shutdown suppresses active and completed reminders and refuses writes without changing records', async () => {
  const { tx, orders, decisions } = fixture();
  await christmasCardForOrder(tx, rob, 'a', true, now);
  const before = structuredClone({ orders, decisions });
  const stopped = () => new Date('2026-12-26T05:00:00Z');
  tx.$executeRaw = async () => { assert.fail('inactive campaign must not acquire a database lock'); };
  for (const driver of drivers) {
    for (const id of ['a', 'b']) {
      assert.deepEqual(await christmasCardForOrder(tx, driver, id, undefined, stopped), { status: 'INACTIVE', httpStatus: 200 });
      for (const given of [true, false]) {
        assert.deepEqual(await christmasCardForOrder(tx, driver, id, given, stopped), { status: 'INACTIVE', httpStatus: 403 });
      }
    }
  }
  assert.deepEqual({ orders, decisions }, before);
});
