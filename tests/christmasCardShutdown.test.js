const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/cards_test';
process.env.JWT_SECRET = 'cards-test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{}';
const { prisma } = require('../dist/lib/prisma');
const { christmasCardController } = require('../dist/controllers/christmasCard.controller');

test('after Christmas the controller sends the installed-app inactive contract without accessing card data', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-26T05:00:00Z') });
  const originalTransaction = prisma.$transaction;
  t.after(() => { prisma.$transaction = originalTransaction; });
  prisma.$transaction = async () => assert.fail('inactive campaign must not start a card transaction');
  for (const driver of ['driver-rob', 'driver-miles', 'driver-bell', 'driver-ryan']) {
    for (const method of ['GET', 'POST']) {
      const res = { headers: {}, set(name, value) { this.headers[name] = value; return this; },
        status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
      await christmasCardController({ method, params: { id: 'synthetic-order' }, body: { given: true },
        user: { userId: driver, role: 'DRIVER' } }, res);
      assert.equal(res.headers['Cache-Control'], 'no-store');
      assert.equal(res.statusCode, method === 'GET' ? 200 : 403);
      assert.deepEqual(res.body, { success: method === 'GET', status: 'INACTIVE' });
    }
  }
});
