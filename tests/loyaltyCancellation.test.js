const test = require('node:test');
const assert = require('node:assert/strict');
const { restoreCancelledOrderLoyalty: restore } = require('../dist/services/loyalty.service');

function fixture(overrides = {}) {
  const customer = { id: 'original-customer', loyaltyRewardsUsed: 1,
    loyaltyRewardBalance: 0, loyaltyFreeDelivery: false,
    loyaltyCompletedOrders: 3, loyaltyProgressMonth: '2027-01', loyaltyRewardsEarned: 4 };
  const redemption = { customerId: customer.id, refundedAt: null,
    order: { orderStatus: 'CANCELLED' }, ...overrides };
  const tx = {
    $queryRaw: async () => [{ id: customer.id }],
    orderLoyaltyRedemption: {
      findUnique: async () => redemption,
      updateMany: async ({ data }) => {
        if (redemption.refundedAt) return { count: 0 };
        redemption.refundedAt = data.refundedAt;
        return { count: 1 };
      }
    },
    customer: {
      findUnique: async () => customer,
      update: async ({ where, data }) => {
        assert.equal(where.id, 'original-customer');
        customer.loyaltyRewardBalance += data.loyaltyRewardBalance.increment;
        customer.loyaltyRewardsUsed = data.loyaltyRewardsUsed;
        customer.loyaltyFreeDelivery = data.loyaltyFreeDelivery;
      }
    }
  };
  return { customer, redemption, tx };
}

test('returns the reward once without changing monthly progress or rewards earned', async () => {
  const { tx, customer, redemption } = fixture();
  const now = new Date('2027-01-01T05:00:00Z');
  assert.equal(await restore(tx, 'order', now), true);
  assert.equal(await restore(tx, 'order', now), false);
  assert.equal(customer.loyaltyRewardBalance, 1);
  assert.equal(customer.loyaltyRewardsUsed, 0);
  assert.equal(customer.loyaltyFreeDelivery, true);
  assert.equal(customer.loyaltyCompletedOrders, 3);
  assert.equal(customer.loyaltyProgressMonth, '2027-01');
  assert.equal(customer.loyaltyRewardsEarned, 4);
  assert.equal(redemption.refundedAt, now);
});

for (const status of ['PLACED', 'DISPATCHED', 'ACCEPTED', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
  test(`does not restore a reward for ${status}`, async () => {
    const { tx, customer } = fixture({ order: { orderStatus: status } });
    assert.equal(await restore(tx, 'order'), false);
    assert.equal(customer.loyaltyRewardBalance, 0);
  });
}

test('does not infer an old redemption or recreate an erased customer', async () => {
  const { tx, customer } = fixture();
  tx.orderLoyaltyRedemption.findUnique = async () => null;
  assert.equal(await restore(tx, 'legacy-order'), false);
  tx.orderLoyaltyRedemption.findUnique = async () => ({ customerId: null });
  assert.equal(await restore(tx, 'erased-order'), false);
  assert.equal(customer.loyaltyRewardBalance, 0);
});

test('a lost claim never credits and an already corrected usage counter stays nonnegative', async () => {
  const first = fixture();
  first.tx.orderLoyaltyRedemption.updateMany = async () => ({ count: 0 });
  assert.equal(await restore(first.tx, 'order'), false);
  assert.equal(first.customer.loyaltyRewardBalance, 0);
  const second = fixture();
  second.customer.loyaltyRewardsUsed = 0;
  assert.equal(await restore(second.tx, 'order'), true);
  assert.equal(second.customer.loyaltyRewardsUsed, 0);
});
