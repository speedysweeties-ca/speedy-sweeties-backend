const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(path.join(__dirname, '../src/js/tracking.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function harness(initial) {
  const { document, Event, HTMLSelectElement } = parseHTML('<html><body><div class="w-form"><form id="email-form"></form></div></body></html>');
  Object.defineProperty(HTMLSelectElement.prototype, 'value', {
    configurable: true, get() { return this._value || ''; }, set(value) { this._value = value; }
  });
  let data = initial;
  const storage = new Map([['speedy.order-tracking.v1', JSON.stringify([
    { token: 'a'.repeat(43), orderNumber: 42, savedAt: Date.now() }
  ])]]);
  const window = { speedySite: { live: true }, addEventListener() {},
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) } };
  vm.runInNewContext(source, { window, document, navigator: { onLine: true }, AbortController,
    setTimeout: () => 1, clearTimeout() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ success: true, data }) }) });
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await settle();
  return { document, role: role => document.querySelector(`[data-role="${role}"]`),
    async refresh(next) { data = next; document.querySelector('[data-action="refresh"]').dispatchEvent(new Event('click')); await settle(); },
    forget() { document.querySelector('[data-action="forget"]').dispatchEvent(new Event('click')); } };
}
const order = (driver = { firstName: 'Rob', name: 'Rob PrivateSurname' }, orderStatus = 'OUT_FOR_DELIVERY') =>
  ({ orderNumber: 42, orderStatus, receiptTotal: 42.5, driver });

test('on-the-way tracking shows the given name beside the unchanged total and refreshes reassignment', async () => {
  const h = await harness(order());
  assert.equal(h.role('status').textContent, 'On the way — Rob is on the way with your order!');
  assert.equal(h.role('total').textContent, 'Total to pay at the door: $42.50');
  assert(!h.document.body.textContent.includes('PrivateSurname'));
  await h.refresh(order({ firstName: 'Miles', name: 'Miles Driver' }));
  assert.match(h.role('status').textContent, /Miles is on the way/);
  assert(!h.role('status').textContent.includes('Rob'));
  h.forget();
  assert.equal(h.role('status').textContent, '');
  assert.equal(h.role('total').textContent, '');
});

test('missing names and older API responses retain generic wording; earlier and cancelled statuses never claim arrival', async () => {
  const h = await harness(order(null));
  for (const driver of [null, {}, { firstName: '' }, { firstName: '   ' }, { firstName: 42 }, { name: 'Rob PrivateSurname' }]) {
    await h.refresh(order(driver));
    assert.equal(h.role('status').textContent, 'On the way — Your items have been picked up and are on the way.');
  }
  await h.refresh(order({ firstName: 'Rob' }, 'ACCEPTED'));
  assert(!h.role('status').textContent.includes('Rob'));
  assert.match(h.role('total').textContent, /Total will appear/);
  await h.refresh(order({ firstName: 'Rob' }, 'CANCELLED'));
  assert.match(h.role('status').textContent, /^Order cancelled/);
  assert.equal(h.role('total').hidden, true);
});

test('driver name is rendered as text and never interpreted as markup', async () => {
  const h = await harness(order({ firstName: '<img src=x onerror=alert(1)>' }));
  assert.match(h.role('status').textContent, /<img src=x onerror=alert\(1\)> is on the way/);
  assert.equal(h.role('status').querySelector('img'), null);
});
