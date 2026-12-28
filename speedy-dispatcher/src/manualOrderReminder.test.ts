import test from 'node:test';
import assert from 'node:assert/strict';
import { CHRISTMAS_EVE_REMINDER, isChristmasEve, withChristmasReminder } from './manualOrderReminder.ts';
const eve = new Date('2026-12-24T13:00:00Z');
const christmas = new Date('2026-12-25T05:00:00Z');
const blank = { itemName: '', quantity: '1' };
const product = { itemName: 'Bag of ice', quantity: '2' };
const reminder = { itemName: CHRISTMAS_EVE_REMINDER, quantity: '1' };

test('reminder follows Toronto midnight and recurs each December 24', () => {
  for (const [date, expected] of [
    ['2026-12-24T04:59:59Z', false], ['2026-12-24T05:00:00Z', true],
    ['2026-12-25T04:59:59Z', true], ['2026-12-25T05:00:00Z', false],
    ['2027-12-24T05:00:00Z', true], ['2026-11-24T13:00:00Z', false],
  ] as const) assert.equal(isChristmasEve(new Date(date)), expected, date);
});
test('new manual draft gets reminder first and a blank second item', () => {
  assert.deepEqual(withChristmasReminder([blank], eve), [reminder, blank]);
  assert.deepEqual(withChristmasReminder([blank], christmas), [blank]);
});
test('history loads retain products and quantities with exactly one reminder', () => {
  const source = [product, reminder, reminder];
  assert.deepEqual(withChristmasReminder(source, eve), [reminder, product]);
  assert.deepEqual(source, [product, reminder, reminder]);
  assert.deepEqual(withChristmasReminder([product], eve), [reminder, product]);
});
test('midnight and later history loads remove stale reminder without losing products', () => {
  assert.deepEqual(withChristmasReminder([reminder, product], christmas), [product]);
  assert.deepEqual(withChristmasReminder([reminder], christmas), [blank]);
  assert.deepEqual(withChristmasReminder(withChristmasReminder([product], eve), eve), [reminder, product]);
});

test('short reminder stays one item under comma-separated order parsing', () => {
  assert.equal(CHRISTMAS_EVE_REMINDER, 'Please remind customers stores are closed tomorrow');
  assert.equal(CHRISTMAS_EVE_REMINDER.includes(','), false);
});
test('previous orders with the old whole or split reminder load only the short reminder', () => {
  const legacy = { itemName: `${CHRISTMAS_EVE_REMINDER}, Christmas Day`, quantity: '1' };
  const fragment = { itemName: 'Christmas Day', quantity: '1' };
  assert.deepEqual(withChristmasReminder([legacy, product], eve), [reminder, product]);
  assert.deepEqual(withChristmasReminder([reminder, fragment, product], eve), [reminder, product]);
  assert.deepEqual(withChristmasReminder([reminder, fragment, product], christmas), [product]);
  assert.deepEqual(withChristmasReminder([legacy, product], christmas), [product]);
  assert.deepEqual(withChristmasReminder([fragment, product], christmas), [fragment, product]);
});
