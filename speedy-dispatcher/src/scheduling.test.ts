import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monday, moveDay, localInput, shiftTouchesDay, shiftOverlapsRequest } from './scheduling.ts';

test('calendar weeks and wall times stay in Toronto across DST and year boundaries', () => {
  assert.equal(monday('2027-01-03'), '2026-12-28');
  assert.equal(moveDay('2027-03-13', 2), '2027-03-15');
  assert.equal(localInput('2027-03-14T07:30:00Z'), '2027-03-14T03:30');
  const shift = { driverId: 'one', startsAt: '2027-01-11T03:00:00Z', endsAt: '2027-01-11T05:00:00Z' };
  assert.equal(shiftTouchesDay(shift, '2027-01-10'), true);
  assert.equal(shiftTouchesDay(shift, '2027-01-11'), false, 'midnight end belongs to the previous day');
  assert.equal(shiftOverlapsRequest(shift, { driverId: 'one', startDate: '2027-01-11', endDate: '2027-01-11' }), false);
  assert.equal(shiftOverlapsRequest(shift, { driverId: 'two', startDate: '2027-01-10', endDate: '2027-01-10' }), false);
});
