import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultShiftEnd, monday, monthStart, moveDay, localInput, shiftTouchesDay, shiftOverlapsRequest } from './scheduling.ts';

test('calendar weeks and wall times stay in Toronto across DST and year boundaries', () => {
  assert.equal(monday('2027-01-03'), '2026-12-28');
  assert.equal(defaultShiftEnd('2026-12-28'), '2026-12-28T21:00');
  assert.equal(defaultShiftEnd('2027-01-02'), '2027-01-02T21:00');
  assert.equal(defaultShiftEnd('2027-01-03'), '2027-01-03T18:00');
  assert.equal(defaultShiftEnd('2027-03-14'), '2027-03-14T18:00', 'DST Sunday keeps its local closing time');
  assert.equal(defaultShiftEnd('2027-11-07'), '2027-11-07T18:00', 'fall DST Sunday keeps its local closing time');
  assert.equal(moveDay('2027-03-13', 2), '2027-03-15');
  assert.equal(localInput('2027-03-14T07:30:00Z'), '2027-03-14T03:30');
  const shift = { driverId: 'one', startsAt: '2027-01-11T03:00:00Z', endsAt: '2027-01-11T05:00:00Z' };
  assert.equal(shiftTouchesDay(shift, '2027-01-10'), true);
  assert.equal(shiftTouchesDay(shift, '2027-01-11'), false, 'midnight end belongs to the previous day');
  assert.equal(shiftOverlapsRequest(shift, { driverId: 'one', startDate: '2027-01-11', endDate: '2027-01-11' }), false);
  assert.equal(shiftOverlapsRequest(shift, { driverId: 'two', startDate: '2027-01-10', endDate: '2027-01-10' }), false);
});

test('month navigation cannot skip short months and keeps the selected month across week boundaries', () => {
  assert.equal(monthStart('2027-01-31', 1), '2027-02-01');
  assert.equal(monthStart('2028-02-29', 1), '2028-03-01');
  assert.equal(monthStart('2027-12-31', 1), '2028-01-01');
  assert.equal(monthStart('2027-01-03', -1), '2026-12-01');
  const february = monthStart('2026-01-31', 1);
  assert.equal(monday(february), '2026-01-26', 'the first of February is in a week starting in January');
  assert.equal(monthStart(february, 1), '2026-03-01', 'Next month uses February, not the preceding Monday');
  assert.equal(monthStart(monthStart(february, 1), -1), february);
});
