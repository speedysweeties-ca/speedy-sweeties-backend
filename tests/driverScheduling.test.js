const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/schedule_test';
process.env.JWT_SECRET = 'schedule-test-only';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{}';
const service = require('../dist/services/driverScheduling.service');
const { prisma } = require('../dist/lib/prisma');
const { signAuthToken } = require('../dist/utils/jwt');

test('Toronto shift times handle seasons and refuse ambiguous or nonexistent clocks', () => {
  assert.equal(service.torontoLocalInstant('2027-01-04T09:30').toISOString(), '2027-01-04T14:30:00.000Z');
  assert.equal(service.torontoLocalInstant('2027-07-05T09:30').toISOString(), '2027-07-05T13:30:00.000Z');
  for (const value of ['2027-03-14T02:30', '2027-11-07T01:30', '2027-02-30T09:00', '2027-01-04T25:00', '2027-01-04T09:00Z']) {
    assert.throws(() => service.torontoLocalInstant(value), undefined, value);
  }
  const spring = service.calendarRange('2027-03-14', '2027-03-14');
  const fall = service.calendarRange('2027-11-07', '2027-11-07');
  assert.equal((spring.endsAt - spring.startsAt) / 3600000, 23);
  assert.equal((fall.endsAt - fall.startsAt) / 3600000, 25);
  assert.throws(() => service.calendarRange('2027-01-10', '2027-01-09'));
  assert.throws(() => service.calendarRange('2027-01-01', '2027-04-01'));
});

test('schedule routes enforce roles, bind driver identity, redact request reasons and preserve other driver routes', async t => {
  const express = require('express');
  const { default: staff, driverScheduleRoutes } = require('../dist/routes/driverScheduling.routes');
  const { errorHandler } = require('../dist/middleware/errorHandler');
  const users = Object.fromEntries(['ADMIN', 'DISPATCHER', 'DRIVER'].map(role => [role, { id: role, email: role+'@example.invalid', role, isActive: true, authVersion: 0 }]));
  const priorFind = prisma.user.findUnique, priorTx = prisma.$transaction;
  t.after(() => { prisma.user.findUnique = priorFind; prisma.$transaction = priorTx; });
  let authLookups = 0, transactions = 0, selectedDriver;
  prisma.user.findUnique = async ({ where }) => { authLookups++; return users[where.id]; };
  prisma.$transaction = async (fn, options) => {
    transactions++; assert.equal(options.isolationLevel, 'RepeatableRead');
    return fn({ user: { findMany: async () => [] }, driverShift: { findMany: async query => {
      selectedDriver = query.where.driverId; return [];
    } }, driverTimeOffRequest: { findMany: async query => {
      if (selectedDriver === 'DRIVER') assert.equal(query.where.driverId, 'DRIVER');
      else if (query.where.status) assert.equal(query.where.status, 'APPROVED');
      return [{ id: 'request', driverId: 'DRIVER', startDate: new Date('2027-01-04'), endDate: new Date('2027-01-05'), status: 'APPROVED', note: 'private reason', reviewNote: 'private response', version: 0 }];
    } } });
  };
  const app = express(); app.use(express.json()); app.use('/staff', staff); app.use('/driver', driverScheduleRoutes);
  app.get('/driver/orders', (_req,res) => res.json({ existing: true })); app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, role, method = 'GET', body) => fetch(base+path, { method, headers: {
    ...(role ? { Authorization: 'Bearer '+signAuthToken({ userId: role, email: users[role].email, role }) } : {}), 'Content-Type':'application/json'
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const range = '?startDate=2027-01-04&endDate=2027-01-10';
  assert.equal((await call('/staff'+range)).status, 401);
  assert.equal((await call('/staff'+range, 'DRIVER')).status, 403);
  for (const path of ['/staff/shifts','/staff/shifts/id/cancel','/staff/requests/id/decision','/staff/requests/id/revoke']) {
    assert.equal((await call(path, 'DISPATCHER', 'POST', {})).status, 403);
  }
  assert.equal(transactions, 0);
  const dispatcher = await call('/staff'+range, 'DISPATCHER');
  assert.equal(dispatcher.status, 200); assert.equal(dispatcher.headers.get('cache-control'), 'no-store');
  const view = await dispatcher.json(); assert.equal(view.canManage, false);
  assert.equal(JSON.stringify(view).includes('private'), false);
  assert.equal((await (await call('/staff'+range, 'ADMIN')).json()).requests[0].note, 'private reason');
  const own = await call('/driver/schedule'+range, 'DRIVER'); assert.equal(own.status, 200);
  assert.equal(selectedDriver, 'DRIVER');
  assert.equal((await call('/driver/schedule'+range+'&driverId=another', 'DRIVER')).status, 400);
  assert.equal((await call('/driver/schedule'+range, 'DISPATCHER')).status, 403);
  assert.equal((await call('/driver/time-off-requests', 'ADMIN', 'POST', {})).status, 403);
  const before = authLookups;
  assert.equal((await call('/driver/orders')).status, 200);
  assert.equal(authLookups, before, 'schedule middleware must not change unrelated driver routes');
  users.DRIVER.isActive = false;
  assert.equal((await call('/driver/schedule'+range, 'DRIVER')).status, 401);
});
