const { test } = require('node:test');
const assert = require('node:assert/strict');
const { christmasCampaignActive, christmasCardForOrder, CHRISTMAS_CARD_DRIVER_ID: rob } = require('../dist/services/christmasCard.service');
const now = () => new Date('2026-12-10T17:00:00Z');
const completed = { id: 'a', customerId: 'c1', orderStatus: 'DELIVERED', deliveredAt: now(), privacyErasedAt: null, customer: { normalizedPhone: '5195550101' } };
function fixture() {
  const orders = new Map([['a', completed], ['b', { ...completed, id: 'b', customerId: 'c2', orderStatus: 'ACCEPTED', deliveredAt: null }]]);
  const decisions = new Map();
  const tx = {
    $executeRaw: async () => {}, $queryRaw: async () => [],
    order: { findFirst: async ({ where }) => where.assignedDriverId === rob ? orders.get(where.id) || null : null },
    christmasCardDecision: {
      findFirst: async ({ where }) => [...decisions.values()].find(d => d.year === where.year && d.given && (d.customerId === where.OR[0].customerId || orders.get(d.orderId)?.customer.normalizedPhone === where.OR[1].customer.normalizedPhone)) || null,
      findUnique: async ({ where }) => decisions.get(where.orderId) || null,
      create: async ({ data }) => { assert.ok(!decisions.has(data.orderId)); decisions.set(data.orderId, data); return data; }
    }
  };
  return { tx, orders, decisions };
}
test('campaign uses exact Toronto boundaries and immutable driver ID', () => {
  for (const [date, expected] of [['2026-12-01T04:59:59.999Z', false], ['2026-12-01T05:00:00Z', true], ['2027-01-01T04:59:59.999Z', true], ['2027-01-01T05:00:00Z', false]]) {
    assert.equal(christmasCampaignActive(rob, new Date(date)), expected);
  }
  assert.equal(christmasCampaignActive('other', now()), false);
});
test('yes suppresses repeats across profiles; retries cannot create duplicate decisions', async () => {
  const { tx, decisions } = fixture();
  assert.equal((await christmasCardForOrder(tx, rob, 'b', undefined, now)).status, 'REMIND');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', undefined, now)).status, 'CONFIRM');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, now)).status, 'GIVEN');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, now)).status, 'GIVEN');
  assert.equal((await christmasCardForOrder(tx, rob, 'b', undefined, now)).status, 'GIVEN');
  assert.equal(decisions.size, 1);
});
test('no suppresses only the answered order, leaving a later delivery eligible', async () => {
  const { tx, orders } = fixture();
  assert.equal((await christmasCardForOrder(tx, rob, 'a', false, now)).status, 'DECLINED');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', undefined, now)).status, 'DECLINED');
  assert.equal((await christmasCardForOrder(tx, rob, 'b', undefined, now)).status, 'REMIND');
  orders.set('b', { ...orders.get('b'), orderStatus: 'DELIVERED', deliveredAt: now() });
  assert.equal((await christmasCardForOrder(tx, rob, 'b', true, now)).status, 'GIVEN');
});
test('refuses other drivers, unassigned, incomplete, erased, cancelled and out-of-season writes', async () => {
  const { tx, orders, decisions } = fixture();
  assert.equal((await christmasCardForOrder(tx, 'other', 'a', true, now)).httpStatus, 403);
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
  const clock = () => new Date(calls++ ? '2027-01-01T05:00:00Z' : '2027-01-01T04:59:59Z');
  assert.equal((await christmasCardForOrder(tx, rob, 'a', true, clock)).httpStatus, 403);
  assert.equal(decisions.size, 0);
});
