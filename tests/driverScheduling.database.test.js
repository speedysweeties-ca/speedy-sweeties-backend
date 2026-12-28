const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');

test('driver scheduling migration, isolation, request retries, stale edits and concurrent conflicts in PostgreSQL', {
  skip: process.env.CHECK_DRIVER_SCHEDULING_DATABASE !== 'yes'
}, async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/speedy_scheduling_synthetic');
  const { prisma: db } = require('../dist/lib/prisma');
  const service = require('../dist/services/driverScheduling.service');
  assert.equal(await db.user.count(), 0, 'requires a fresh disposable database');
  t.after(() => db.$disconnect());
  await db.$executeRawUnsafe('DROP TABLE "DriverTimeOffRequest", "DriverShift"');
  await db.$executeRawUnsafe('DROP TYPE "TimeOffStatus"');
  for (const sql of readFileSync('prisma/migrations/20261228150000_driver_scheduling/migration.sql', 'utf8').split(';').filter(s => s.trim())) await db.$executeRawUnsafe(sql);
  const createDriver = name => db.user.create({ data: { email: `${name}@example.invalid`, firstName: name, role: 'DRIVER', passwordHash: 'synthetic-only' } });
  const a = await createDriver('A'), b = await createDriver('B');
  const owner = 'synthetic-owner';
  const year = new Date().getUTCFullYear() + 2;
  const day = `${year}-01-10`, next = `${year}-01-11`;
  const body = { driverId: a.id, startLocal: day+'T09:30', endLocal: day+'T17:00', note: 'A only' };
  const concurrent = await Promise.allSettled([service.saveShift(owner, body), service.saveShift(owner, body)]);
  assert.equal(concurrent.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(concurrent.find(r => r.status === 'rejected').reason.statusCode, 409);
  const shift = concurrent.find(r => r.status === 'fulfilled').value;
  const updated = await service.saveShift(owner, { ...body, note: 'updated', version: 0 }, shift.id);
  await assert.rejects(service.saveShift(owner, { ...body, version: 0 }, shift.id), error => error.statusCode === 409);
  const submission = { startDate: day, endDate: day, note: 'private medical reason', requestId: randomUUID() };
  const request = await service.requestTimeOff(a.id, submission);
  assert.equal((await service.requestTimeOff(a.id, submission)).id, request.id);
  await assert.rejects(service.requestTimeOff(a.id, { ...submission, requestId: randomUUID() }), error => error.statusCode === 409);
  await assert.rejects(service.cancelRequest(b.id, request.id, 0), error => error.statusCode === 409);
  await assert.rejects(service.decideTimeOff(owner, request.id, { status: 'APPROVED', version: 0, reviewNote: 'approved' }), error => error.statusCode === 409);
  await service.cancelShift(owner, shift.id, updated.version);
  await service.decideTimeOff(owner, request.id, { status: 'APPROVED', version: 0, reviewNote: 'approved' });
  await assert.rejects(service.saveShift(owner, body), error => error.statusCode === 409);
  await assert.rejects(service.cancelRequest(a.id, request.id, 1), error => error.statusCode === 409);
  const ownB = await service.readSchedule({ userId: b.id, role: 'DRIVER' }, day, next);
  assert.deepEqual(ownB.requests, []); assert.deepEqual(ownB.shifts, []); assert.deepEqual(ownB.drivers, []);
  const dispatcher = await service.readSchedule({ userId: owner, role: 'DISPATCHER' }, day, next);
  assert.equal(dispatcher.requests.length, 1); assert.equal('note' in dispatcher.requests[0], false);
  assert.equal((await service.readSchedule({ userId: a.id, role: 'DRIVER' }, day, next)).requests[0].note, submission.note);
  await service.revokeTimeOff(owner, request.id, 1);
  assert.equal((await db.driverTimeOffRequest.findUnique({ where: { id: request.id } })).status, 'CANCELLED');
  await service.saveShift(owner, body);
  const reqB = await service.requestTimeOff(b.id, { ...submission, requestId: randomUUID(), startDate: next, endDate: next });
  const race = await Promise.allSettled([
    service.saveShift(owner, { ...body, driverId: b.id, startLocal: next+'T10:00', endLocal: next+'T15:00' }),
    service.decideTimeOff(owner, reqB.id, { status: 'APPROVED', version: 0, reviewNote: '' })
  ]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1, 'approval and conflicting shift must not both succeed');
  await db.user.update({ where: { id: b.id }, data: { isActive: false } });
  await assert.rejects(service.saveShift(owner, { ...body, driverId: b.id }), error => error.statusCode === 409);
});
