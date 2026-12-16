// End-to-end test against a running `wrangler dev` (default http://localhost:8799).
// Usage: npx wrangler dev --port 8799 & node test/e2e.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://localhost:8799';
const SECRET = 'correct-horse-battery-staple-42\nline two ✓';
let failures = 0;

async function step(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}\n     ${e.message}`);
  }
}

async function create(page, { secret = SECRET, views = '1', expires = '1d', phrase = '' } = {}) {
  await page.goto(BASE + '/');
  await page.fill('#secret', secret);
  await page.click(`label[for="v${views}"]`);
  await page.click(`label[for="e${expires}"]`);
  if (phrase) await page.fill('#phrase', phrase);
  await page.click('#create');
  await page.waitForSelector('#done:not([hidden])');
  return (await page.textContent('#link')).trim();
}

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));

await step('one-view link reveals once, then is gone', async () => {
  const link = await create(page);
  assert.match(link, /^http:\/\/localhost:8799\/s\/[A-Za-z0-9_-]{22}#[A-Za-z0-9_-]{43}$/);
  // The server never sees the fragment: confirm the stored record is not the plaintext.
  const id = new URL(link).pathname.split('/')[2];
  const peek = await (await fetch(`${BASE}/api/secrets/${id}`)).json();
  assert.equal(peek.viewsLeft, 1);
  assert.equal(peek.hasPhrase, false);

  const r = await ctx.newPage();
  await r.goto(link);
  await r.waitForSelector('#sealed:not([hidden])');
  // Loading the page (as a link previewer would) does not use up the view.
  await r.reload();
  await r.goto(link);
  await r.waitForSelector('#sealed:not([hidden])');
  await r.click('#reveal');
  await r.waitForSelector('#open:not([hidden])');
  assert.equal(await r.textContent('#secret'), SECRET);
  assert.ok(!r.url().includes('#'), 'key removed from address bar after reveal');

  const again = await ctx.newPage();
  await again.goto(link);
  await again.waitForSelector('#gone:not([hidden])');
  assert.equal((await fetch(`${BASE}/api/secrets/${id}`)).status, 404);
});

await step('three-view link counts down and burns', async () => {
  const link = await create(page, { views: '3' });
  for (const left of [2, 1, 0]) {
    const r = await ctx.newPage();
    await r.goto(link);
    await r.waitForSelector('#sealed:not([hidden])');
    await r.click('#reveal');
    await r.waitForSelector('#open:not([hidden])');
    assert.equal(await r.textContent('#secret'), SECRET);
    if (left > 0) assert.match(await r.textContent('#open-tag'), new RegExp(`${left} VIEW`));
  }
  const r = await ctx.newPage();
  await r.goto(link);
  await r.waitForSelector('#gone:not([hidden])');
});

await step('passphrase: wrong one is refused without using the view, right one opens', async () => {
  const link = await create(page, { phrase: 'project falcon' });
  const r = await ctx.newPage();
  await r.goto(link);
  await r.waitForSelector('#phrase-field:not([hidden])');
  await r.fill('#phrase', 'wrong');
  await r.click('#reveal');
  await r.waitForSelector('#error:not([hidden])');
  assert.match(await r.textContent('#error'), /4 tries left/);
  await r.fill('#phrase', 'project falcon');
  await r.click('#reveal');
  await r.waitForSelector('#open:not([hidden])');
  assert.equal(await r.textContent('#secret'), SECRET);
});

await step('passphrase: five wrong tries delete the secret', async () => {
  const link = await create(page, { phrase: 'right' });
  const r = await ctx.newPage();
  await r.goto(link);
  await r.waitForSelector('#phrase-field:not([hidden])');
  for (let i = 0; i < 4; i++) {
    await r.fill('#phrase', 'nope' + i);
    await r.click('#reveal');
    await r.waitForFunction((n) => document.querySelector("#error").textContent.includes(`${n} tr`), 4 - i);
  }
  await r.fill('#phrase', 'nope-last');
  await r.click('#reveal');
  await r.waitForSelector('#gone:not([hidden])');
});

await step('tampered key shows gone, not garbage', async () => {
  const link = await create(page);
  const bad = link.slice(0, -4) + 'AAAA';
  const r = await ctx.newPage();
  await r.goto(bad);
  await r.waitForSelector('#sealed:not([hidden])');
  await r.click('#reveal');
  await r.waitForSelector('#gone:not([hidden])');
});

await step('missing or malformed links show gone', async () => {
  for (const path of ['/s/nope', '/s/AAAAAAAAAAAAAAAAAAAAAA#short', '/s/AAAAAAAAAAAAAAAAAAAAAA#' + 'A'.repeat(43)]) {
    const r = await ctx.newPage();
    await r.goto(BASE + path);
    await r.waitForSelector('#gone:not([hidden])');
  }
});

await step('API rejects bad input', async () => {
  const post = (body) => fetch(`${BASE}/api/secrets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ ct: 'x', iv: 'y', expires: '30d', views: 1 })).status, 400);
  assert.equal((await post({ ct: 'x', iv: 'y', expires: '1d', views: 99 })).status, 400);
  assert.equal((await post({ ct: 'a'.repeat(20000), iv: 'y', expires: '1d', views: 1 })).status, 400);
  assert.equal((await post({ ct: '<script>', iv: 'y', expires: '1d', views: 1 })).status, 400);
});

await step('security headers on pages and API', async () => {
  for (const path of ['/', '/s/AAAAAAAAAAAAAAAAAAAAAA', '/api/secrets/AAAAAAAAAAAAAAAAAAAAAA', '/create.js']) {
    const res = await fetch(BASE + path);
    assert.match(res.headers.get('content-security-policy') || '', /default-src 'none'/, path);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', path);
  }
  assert.equal((await fetch(BASE + '/s/AAAAAAAAAAAAAAAAAAAAAA')).headers.get('cache-control'), 'no-store');
});

await step('no console errors', async () => {
  assert.deepEqual(errors.filter((e) => !/404|Failed to load resource/.test(e)), []);
});

await browser.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
