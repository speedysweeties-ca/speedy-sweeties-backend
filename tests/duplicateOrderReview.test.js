const test = require('node:test');
const assert = require('node:assert/strict');
const { findDuplicateOrderReview, duplicateReviewWarning, withDuplicateReviewWarning,
  resolvedDuplicateReviewNotes } = require('../dist/services/duplicateOrderReview.service');
const { createOrderSubmissionFingerprint } = require('../dist/middleware/orderDuplicateGuard');

test('review reuses the existing exact-submission comparison and selects an active order', async () => {
  const body = { customerPhone: '519-555-0100', addressLine1: '1 Synthetic Street', items: [{ name: 'Water', quantity: 1 }] };
  const tx = { $queryRaw: async (sql, fingerprint) => {
    assert.equal(fingerprint, createOrderSubmissionFingerprint(body));
    assert.match(sql.join('?'), /"privacyErasedAt" IS NULL/);
    assert.match(sql.join('?'), /'PLACED', 'DISPATCHED', 'ACCEPTED', 'OUT_FOR_DELIVERY'/);
    assert.match(sql.join('?'), /ORDER BY "createdAt" ASC, "orderNumber" ASC/);
    return [{ orderNumber: 1234 }];
  } };
  assert.deepEqual(await findDuplicateOrderReview(tx, body), {
    submissionFingerprint: createOrderSubmissionFingerprint(body), possibleDuplicateOrderNumber: 1234
  });
});

test('no active match records a fingerprint without a review reference', async () => {
  const result = await findDuplicateOrderReview({ $queryRaw: async () => [] }, {});
  assert.equal(result.possibleDuplicateOrderNumber, null);
  assert.match(result.submissionFingerprint, /^[a-f0-9]{64}$/);
});

test('warning stays first exactly once and preserves pre-existing instructions', () => {
  const warning = duplicateReviewWarning(1234);
  const once = withDuplicateReviewWarning('Use side door.\nKeep receipt.', 1234);
  assert.equal(once, `${warning}\nUse side door.\nKeep receipt.`);
  assert.equal(withDuplicateReviewWarning(once, 1234), once);
  assert.equal(withDuplicateReviewWarning(`Use side door.\n${warning}`, 1234), `${warning}\nUse side door.`);
  assert.equal(withDuplicateReviewWarning(null, 1234), warning);
  assert.equal(withDuplicateReviewWarning('Ordinary notes', null), 'Ordinary notes');
  assert.equal(withDuplicateReviewWarning(null, null), null);
});

test('assignment replaces the pending instruction without claiming customer contact was verified', () => {
  const resolved = resolvedDuplicateReviewNotes(withDuplicateReviewWarning('Use side door.', 1234), 1234);
  assert.match(resolved, /^DUPLICATE REVIEW: dispatcher assigned/);
  assert.match(resolved, /#1234/);
  assert.ok(resolved.endsWith('Use side door.'));
  assert.ok(!resolved.includes('held for dispatcher review'));
});
