const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { parseHTML } = require('linkedom');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const source = name => fs.readFileSync(path.join(root, 'src/js', name), 'utf8');
const acknowledgement = {
  success: true,
  order: { id: '11111111-2222-4333-8444-555555555555', orderNumber: 42, orderStatus: 'PLACED' },
  trackingToken: 'a'.repeat(43)
};

function harness({ live = true, closed = false, order = acknowledgement, status = 200, failOrder = false, token = 'synthetic-token', attribution } = {}) {
  const { document, CustomEvent, Event } = parseHTML(html);
  const calls = [];
  let isClosed = closed, refreshHours;
  const window = { speedyOrderAttribution: attribution, speedySite: { live }, location: { hostname: 'www.speedysweeties.ca' }, addEventListener() {},
    speedyAddress: { verify: async () => {}, matches: () => true },
    speedyHumanVerification: { ready: () => Boolean(token), getToken: () => token, mount() {}, reset() {} } };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/business/status')) return { ok: true, json: async () => ({ success: true, source: 'google_places', isOpen: !isClosed }) };
    if (!url.endsWith('/orders')) throw Error('Unexpected request: ' + url);
    if (failOrder) throw Error('Connection lost after sending');
    return { ok: status >= 200 && status < 300, status, json: async () => order };
  };
  const context = vm.createContext({ window, document, fetch, AbortController, CustomEvent, console,
    setTimeout, clearTimeout, setInterval(callback) { refreshHours = callback; } });
  const form = document.getElementById('email-form');
  form.checkValidity = () => true;
  form.reportValidity = () => {};
  vm.runInContext(source('order-form.js'), context);
  document.dispatchEvent(new Event('DOMContentLoaded'));
  const fields = { 'Name-5': 'Synthetic Test', Address: '1 Example Street', 'Apartment-Unit-Number': '4B', 'Buzz-Code': '2468', City: 'Guelph',
    Email: 'synthetic@example.invalid', 'Confirm-Email': 'synthetic@example.invalid', Phone: '5195550100', Items: '2 x test item', 'Additional-Notes': '' };
  for (const [id, value] of Object.entries(fields)) document.getElementById(id).value = value;
  // LinkeDOM does not implement the native select.value setter.
  Object.defineProperty(document.getElementById('City'), 'value', { value: 'Guelph', writable: true });
  document.getElementById('Payment-Method---Cash').checked = true;
  return { document, calls, form, Event,
    setClosed: value => { isClosed = value; refreshHours(); },
    submit: () => form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })) };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const posts = h => h.calls.filter(call => call.options?.method === 'POST');

test('preview form sends no requests and never reports a received order', async () => {
  const h = harness({ live: false });
  h.submit(); await settle();
  assert.equal(h.calls.length, 0);
  assert.match(h.document.querySelector('.w-form-fail').textContent, /No order has been sent/);
  assert.notEqual(h.form.style.display, 'none');
});

test('matching form preserves API payload, access details and valid acknowledgement', async () => {
  const h = harness(); await settle(); h.submit(); await settle();
  assert.equal(posts(h).length, 1);
  const payload = JSON.parse(posts(h)[0].options.body);
  assert.equal(payload.unitNumber, '4B'); assert.equal(payload.buzzCode, '2468');
  assert.equal(payload.addressLine1, '1 Example Street');
  assert.equal(payload.paymentMethod, 'CASH');
  assert.equal(payload.turnstileToken, 'synthetic-token');
  assert.equal(payload.items[0].quantity, 2);
  assert.equal(h.form.style.display, 'none');
  assert.match(h.document.querySelector('.w-form-done').textContent, /order #42 has been received/);
});

test('mismatched email prevents order submission', async () => {
  const h = harness(); await settle();
  h.document.getElementById('Confirm-Email').value = 'other@example.invalid';
  h.submit(); await settle();
  assert.equal(posts(h).length, 0);
  assert.match(h.document.querySelector('.w-form-fail').textContent, /do not match/);
});

test('closed business prevents order POST even if submit event is dispatched', async () => {
  const h = harness({ closed: true }); await settle(); h.submit(); await settle();
  assert.equal(posts(h).length, 0);
  assert.match(h.document.getElementById('speedy-order-hours-top').textContent, /closed/);
});

test('ambiguous acknowledgement keeps entered details and blocks duplicate retry', async () => {
  for (const options of [{ order: { success: true } }, { failOrder: true }]) {
    const h = harness(options); await settle(); h.submit(); await settle();
    h.submit(); await settle();
    assert.equal(posts(h).length, 1);
    assert.notEqual(h.form.style.display, 'none');
    assert.equal(h.document.getElementById('Name-5').value, 'Synthetic Test');
    assert.match(h.document.querySelector('.w-form-fail').textContent, /avoid a duplicate order/);
  }
});

test('known rejection allows corrected retry', async () => {
  const h = harness({ status: 400, order: { success: false, code: 'INVALID_DELIVERY_ADDRESS', message: 'Check the address.' } });
  await settle(); h.submit(); await settle(); h.submit(); await settle();
  assert.equal(posts(h).length, 2);
  assert.match(h.document.querySelector('.w-form-fail').textContent, /Check the address/);
});

test('private tracking token is removed from the URL before analytics', () => {
  const token = 'x'.repeat(43); let replacement;
  const window = { location: { hash: '#track=' + token, pathname: '/', search: '' },
    history: { replaceState: (_a, _b, value) => replacement = value }, addEventListener() {} };
  vm.runInNewContext(source('tracking-link.js'), { window });
  assert.equal(window.speedyTrackingLink, token);
  assert.equal(replacement, '/#track-my-order');
  assert.ok(html.indexOf('/js/tracking-link.js') < html.indexOf('/js/analytics.js'));
});

test('all page and CSS assets are local and present; hosted editor is absent', () => {
  const { document } = parseHTML(html);
  const urls = [...document.querySelectorAll('[src],link[href]')].map(el => el.getAttribute('src') || el.getAttribute('href'));
  for (const url of urls.filter(url => url.startsWith('/'))) {
    if (url === '/js/site-config.js') continue;
    assert.ok(fs.existsSync(path.join(root, 'src', url)), url);
  }
  const styles = fs.readdirSync(path.join(root, 'src/assets')).filter(file => file.endsWith('.css'));
  for (const file of styles) {
    const css = fs.readFileSync(path.join(root, 'src/assets', file), 'utf8');
    for (const [, url] of css.matchAll(/url\(["']?(\/assets\/[^)'"\s]+)/g)) assert.ok(fs.existsSync(path.join(root, 'src', url)), url);
    assert.doesNotMatch(css, /https:\/\/(?:cdn\.prod\.website-files|uploads-ssl\.webflow)\.com/);
  }
  assert.doesNotMatch(html, /cdn\.prod\.website-files\.com|webflow\.[^"\s]*\.js|jquery|data-turnstile-sitekey/);
  assert.equal(document.querySelector('[type="submit"]').hasAttribute('disabled'), true);
  assert.equal(document.querySelector('form').getAttribute('method'), 'post');
});

test('build keeps previews isolated and requires owner key on the canonical production domain', () => {
  const build = (args, key = '0xSyntheticOwnerKeyForBuildTest') => execFileSync(process.execPath,
    [path.join(root, 'scripts/build.mjs'), ...args], { env: { ...process.env, TURNSTILE_SITE_KEY: key }, stdio: 'pipe' });
  const runConfig = hostname => {
    const { document } = parseHTML('<html><head></head><body></body></html>');
    const window = { location: { hostname } };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'dist/js/site-config.js'), 'utf8'), { window, document });
    return window.speedySite.live;
  };
  const checkLandingOutput = production => {
    const home = parseHTML(fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8')).document;
    assert.equal(Boolean(home.getElementById('preview-notice')), !production);
    const slugs = ['beer', 'alcohol', 'convenience'].map(name => `${name}-delivery-guelph`);
    const sitemap = fs.readFileSync(path.join(root, 'dist/sitemap.xml'), 'utf8');
    assert.equal([...sitemap.matchAll(/<loc>/g)].length, 8);
    assert.ok(sitemap.includes('https://www.speedysweeties.ca/privacy-policy/'));
    for (const slug of ['vape-delivery-guelph', 'cannabis-delivery-guelph']) {
      const { document } = parseHTML(fs.readFileSync(path.join(root, 'dist', slug, 'index.html'), 'utf8'));
      assert.equal(Boolean(document.querySelector('meta[name="robots"]')), !production);
      assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), `https://www.speedysweeties.ca/${slug}/`);
      assert.match(document.body.textContent, /Official Ontario sources/);
      assert.doesNotMatch(document.body.textContent, /This page is no longer available/);
      assert.equal(document.querySelectorAll('form,script,dialog,iframe,[data-page-counter]').length, 0);
      const orderLinks = document.querySelectorAll('a[href="/#contact-us"]');
      assert.equal(orderLinks.length, 1);
      assert.equal(orderLinks[0].textContent.trim(), 'Start my order ↗');
      assert.equal(orderLinks[0].closest('section').classList.contains('closing-cta'), true);
      assert.equal(orderLinks[0].closest('section').nextElementSibling.tagName, 'FOOTER');
      assert.ok(home.querySelector('#contact-us form[aria-label="Online order"]'));
      for (const link of document.querySelectorAll('a[href]')) {
        const href = link.getAttribute('href');
        if (href.startsWith('#')) assert.ok(document.getElementById(href.slice(1)));
        else if (href !== '/#contact-us') assert.equal(new URL(href).origin, 'https://www.ontario.ca');
      }
      assert.ok(sitemap.includes(`https://www.speedysweeties.ca/${slug}/`));
    }
    for (const slug of ['privacy-policy', 'privacy']) {
      const { document } = parseHTML(fs.readFileSync(path.join(root, `dist/${slug}/index.html`), 'utf8'));
      assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://www.speedysweeties.ca/privacy-policy/');
      assert.equal(Boolean(document.querySelector('meta[name="robots"]')), !production || slug === 'privacy');
      assert.equal(document.querySelectorAll('form,dialog,[src="/js/analytics.js"]').length, 0);
      assert.match(document.querySelector('article').textContent, /Google Analytics uses cookies/);
      assert.match(document.querySelector('article').textContent, /does not delete our order records/);
      for (const link of document.querySelectorAll('a[href^="#"]')) assert.ok(document.getElementById(link.getAttribute('href').slice(1)));
    }
    for (const slug of slugs) {
      const { document } = parseHTML(fs.readFileSync(path.join(root, `dist/${slug}/index.html`), 'utf8'));
      assert.equal(Boolean(document.querySelector('meta[name="robots"]')), !production);
      assert.ok(sitemap.includes(`https://www.speedysweeties.ca/${slug}/`));
      assert.equal(Boolean(document.getElementById('landing-preview')), !production);
    }
  };
  try {
    build([]);
    checkLandingOutput(false);
    assert.equal(runConfig('www.speedysweeties.ca'), false);
    assert.match(fs.readFileSync(path.join(root, 'dist/robots.txt'), 'utf8'), /Disallow: \//);
    build(['--production']);
    checkLandingOutput(true);
    assert.equal(runConfig('www.speedysweeties.ca'), true);
    assert.equal(runConfig('speedysweeties.ca'), false);
    assert.equal(runConfig('speedy-sweeties-website.onrender.com'), false);
    assert.equal(runConfig('speedysweeties.ca.example.invalid'), false);
    assert.equal(runConfig('localhost'), false);
    for (const key of ['', '1x00000000000000000000AA', '0x4AAAAAAAQTptj2So4dx43e']) {
      assert.throws(() => build(['--production'], key), /requires an owner-held/);
    }
  } finally {
    build([]);
  }
});

test('missing or expired verification prevents any order POST', async () => {
  const h = harness({ token: '' }); await settle(); h.submit(); await settle();
  assert.equal(posts(h).length, 0);
  assert.match(h.document.querySelector('.w-form-fail').textContent, /complete the human verification/);
});

test('server verification rejection is retryable and never claims an order was received', async () => {
  for (const [status, code] of [[400, 'HUMAN_VERIFICATION_REQUIRED'], [503, 'HUMAN_VERIFICATION_UNAVAILABLE']]) {
    const h = harness({ status, order: { success: false, code, message: 'Please verify again.' } });
    await settle(); h.submit(); await settle(); h.submit(); await settle();
    assert.equal(posts(h).length, 2);
    assert.notEqual(h.form.style.display, 'none');
    assert.match(h.document.querySelector('.w-form-fail').textContent, /Please verify again/);
  }
});


test('optional attribution accompanies the existing order POST and cannot block ordering', async () => {
  for (const [attribution, expectedSource] of [[{ fields: () => ({ utmSource: 'google', utmMedium: 'organic', utmContent: 'web_v1:beer:referrer' }) }, 'google'],
    [{ fields: () => { throw Error('Unavailable'); } }, undefined], [undefined, undefined]]) {
    const h = harness({ attribution }); await settle(); h.submit(); await settle();
    assert.equal(posts(h).length, 1);
    const payload = JSON.parse(posts(h)[0].options.body);
    assert.equal(payload.customerName, 'Synthetic Test');
    assert.equal(payload.turnstileToken, 'synthetic-token');
    assert.equal(payload.utmSource, expectedSource);
    assert.equal(h.form.style.display, 'none');
  }
});

test('same-page help starts on real input, focuses an unfinished field and never submits', async () => {
  const h = harness(); await settle();
  const help = h.document.getElementById('speedy-order-resume');
  const name = h.document.getElementById('Name-5');
  name.dispatchEvent(new h.Event('focusin', { bubbles: true }));
  assert.equal(help.hidden, true, 'Focus alone must not show recovery help');
  name.dispatchEvent(new h.Event('input', { bubbles: true }));
  assert.equal(help.hidden, false);
  for (const link of h.document.querySelectorAll('[data-order-start]')) assert.equal(link.textContent.trim(), 'Continue my order');
  const email = h.document.getElementById('Confirm-Email');
  Object.defineProperties(email, { willValidate: { value: true }, validity: { value: { valid: false } } });
  let focused = false; email.focus = () => { focused = true; };
  help.querySelector('button').click();
  assert.equal(focused, true);
  assert.equal(posts(h).length, 0);
  assert.equal(h.calls.length, 1, 'Resuming must not request hours or an address again');
  assert.equal(help.querySelector('a').getAttribute('href'), 'tel:5198268097');
  assert.equal(h.document.getElementById('Address').value, '1 Example Street');
  h.form.dispatchEvent(new h.Event('reset'));
  assert.equal(help.hidden, true);
  assert.match(h.document.querySelector('[data-order-start]').textContent, /Start my order/);
});

test('recovery help follows current hours and is absent on previews', async () => {
  for (const options of [{ closed: true }, { live: false }]) {
    const h = harness(options); await settle();
    h.document.getElementById('Items').dispatchEvent(new h.Event('input', { bubbles: true }));
    assert.equal(h.document.getElementById('speedy-order-resume').hidden, true);
    assert.match(h.document.querySelector('[data-order-start]').textContent, /Start my order/);
  }
  const h = harness(); await settle();
  h.document.getElementById('Items').dispatchEvent(new h.Event('input', { bubbles: true }));
  assert.equal(h.document.getElementById('speedy-order-resume').hidden, false);
  h.setClosed(true); await settle();
  assert.equal(h.document.getElementById('speedy-order-resume').hidden, true);
  h.setClosed(false); await settle();
  assert.equal(h.document.getElementById('speedy-order-resume').hidden, false);
});

test('success and uncertain receipt suppress recovery; known rejection remains correctable', async () => {
  for (const options of [{}, { failOrder: true }, { order: { success: true } },
    { status: 400, order: { success: false, code: 'INVALID_DELIVERY_ADDRESS', message: 'Check the address.' } }]) {
    const h = harness(options); await settle();
    h.document.getElementById('Items').dispatchEvent(new h.Event('input', { bubbles: true }));
    assert.equal(h.document.getElementById('speedy-order-resume').hidden, false);
    h.submit();
    assert.equal(h.document.getElementById('speedy-order-resume').hidden, true, 'Hide while submitting');
    await settle();
    assert.equal(h.document.getElementById('speedy-order-resume').hidden, options.status !== 400);
    if (options.failOrder || options.order?.success === true) {
      h.document.getElementById('Items').dispatchEvent(new h.Event('input', { bubbles: true }));
      assert.equal(h.document.getElementById('speedy-order-resume').hidden, true, 'Editing cannot undo uncertain-receipt protection');
      h.submit(); await settle();
      assert.equal(posts(h).length, 1);
    }
  }
});
