const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/cards_test';
process.env.JWT_SECRET = 'cards-test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{}';
const express = require('express');
const { prisma } = require('../dist/lib/prisma');
const { signAuthToken } = require('../dist/utils/jwt');
const routes = require('../dist/routes/christmasCardReport.routes').default;
const { errorHandler } = require('../dist/middleware/errorHandler');
test('report protects customer data, validates filters and never writes', async t => {
  const users = Object.fromEntries(['ADMIN', 'DISPATCHER', 'DRIVER'].map(role => [role, { id: role, email: role+'@example.invalid', role, isActive: true, authVersion: 0 }]));
  const previousFind = prisma.user.findUnique; const previousTransaction = prisma.$transaction;
  t.after(() => { prisma.user.findUnique = previousFind; prisma.$transaction = previousTransaction; });
  prisma.user.findUnique = async ({ where }) => users[where.id];
  let transactions = 0;
  prisma.$transaction = async (fn, options) => {
    transactions++;
    assert.equal(options.isolationLevel, 'RepeatableRead');
    return fn({ order: { findMany: async () => [] }, christmasCardDecision: { findMany: async () => [] } });
  };
  const app = express(); app.use('/cards', routes); app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}/cards/report`;
  const get = (role, query = '') => fetch(base+query, { headers: role ? { Authorization: 'Bearer '+signAuthToken({ userId: role, email: users[role].email, role }) } : {} });
  assert.equal((await get()).status, 401);
  assert.equal((await get('DRIVER')).status, 403);
  assert.equal(transactions, 0);
  for (const role of ['ADMIN', 'DISPATCHER']) {
    const response = await get(role); assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual((await response.json()).summary, { customers: 0, received: 0, notRecorded: 0 });
  }
  for (const query of ['?page=0', '?status=INVALID', '?search='+ 'x'.repeat(101), '?page=1.5', '?unexpected=1']) {
    assert.equal((await get('ADMIN', query)).status, 400);
  }
  users.DISPATCHER.isActive = false;
  assert.equal((await get('DISPATCHER')).status, 401);
});
