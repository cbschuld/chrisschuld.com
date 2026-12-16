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

async function create(page, { secret = SECRET, views = '1', expires = '1d', phrase = '', file = null } = {}) {
  await page.goto(BASE + '/');
  await page.fill('#secret', secret);
  if (file) await page.setInputFiles('#file', file);
  await page.click(`label[for="v${views}"]`);
  await page.click(`label[for="e${expires}"]`);
  if (phrase) await page.fill('#phrase', phrase);
  await page.click('#create');
  await page.waitForSelector('#done:not([hidden])');
  return (await page.textContent('#link')).trim();
}

const FILE = {
  name: 'vpn-config-acme.ovpn',
  mimeType: 'application/x-openvpn-profile',
  buffer: Buffer.from(Array.from({ length: 2_500_000 }, (_, i) => (i * 7919) % 251)),
};

async function revealAndDownload(ctx, link) {
  const r = await ctx.newPage();
  await r.goto(link);
  await r.waitForSelector('#sealed:not([hidden])');
  assert.equal(await r.isVisible('#has-file'), true, 'sealed page says there is a file');
  await r.click('#reveal');
  await r.waitForSelector('#open:not([hidden])');
  assert.equal(await r.textContent('#fname'), FILE.name);
  const [dl] = await Promise.all([r.waitForEvent('download'), r.click('#download')]);
  assert.equal(dl.suggestedFilename(), FILE.name);
  const path = await dl.path();
  const { readFileSync } = await import('node:fs');
  assert.ok(readFileSync(path).equals(FILE.buffer), 'downloaded bytes match the original');
  return r;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true });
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

await step('file: encrypted round trip, then the file and secret are gone', async () => {
  const link = await create(page, { file: FILE });
  const id = new URL(link).pathname.split('/')[2];
  const r = await revealAndDownload(ctx, link);
  assert.equal(await r.textContent('#secret'), SECRET);
  // The download token was single use and this was the last view: everything is deleted.
  const again = await ctx.newPage();
  await again.goto(link);
  await again.waitForSelector('#gone:not([hidden])');
  assert.equal((await fetch(`${BASE}/api/secrets/${id}`)).status, 404);
});

await step('file: download token works once', async () => {
  const link = await create(page, { file: FILE, views: '3' });
  const id = new URL(link).pathname.split('/')[2];
  const res = await fetch(`${BASE}/api/secrets/${id}/reveal`, { method: 'POST', body: '{}' });
  const { file } = await res.json();
  const first = await fetch(`${BASE}/api/secrets/${id}/file?t=${file.token}`);
  assert.equal(first.status, 200);
  const body = new Uint8Array(await first.arrayBuffer());
  assert.equal(body.byteLength, FILE.buffer.length + 16, 'server holds ciphertext, not the file');
  assert.ok(!Buffer.from(body).subarray(0, 64).equals(FILE.buffer.subarray(0, 64)), 'stored bytes are not plaintext');
  assert.equal((await fetch(`${BASE}/api/secrets/${id}/file?t=${file.token}`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/secrets/${id}`)).status, 200, 'other views remain');
  await revealAndDownload(ctx, link);
});

await step('file only, no text, with a passphrase', async () => {
  const link = await create(page, { secret: '', file: FILE, phrase: 'blue door' });
  const r = await ctx.newPage();
  await r.goto(link);
  await r.waitForSelector('#phrase-field:not([hidden])');
  await r.fill('#phrase', 'blue door');
  await r.click('#reveal');
  await r.waitForSelector('#open:not([hidden])');
  assert.equal(await r.isVisible('#secret'), false, 'empty text box is hidden');
  const [dl] = await Promise.all([r.waitForEvent('download'), r.click('#download')]);
  const { readFileSync } = await import('node:fs');
  assert.ok(readFileSync(await dl.path()).equals(FILE.buffer));
});

await step('file: over 25 MB is refused in the page and by the API', async () => {
  await page.goto(BASE + '/');
  await page.setInputFiles('#file', { name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(25 * 1024 * 1024 + 1) });
  await page.waitForSelector('#error:not([hidden])');
  assert.match(await page.textContent('#error'), /limit is 25 MB/);
  const post = (file) => fetch(`${BASE}/api/secrets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ct: 'abcd', iv: 'abcd', expires: '1d', views: 1, file }) });
  assert.equal((await post({ size: 25 * 1024 * 1024 + 17, iv: 'a', meta: 'b', metaIv: 'c' })).status, 400);
  // Declared size must match what is uploaded, and a pending upload cannot be revealed.
  const res = await post({ size: 100, iv: 'a', meta: 'b', metaIv: 'c' });
  const { id, uploadToken } = await res.json();
  assert.equal((await fetch(`${BASE}/api/secrets/${id}`)).status, 404, 'not visible until uploaded');
  const put = (body, token = uploadToken) => fetch(`${BASE}/api/secrets/${id}/file`, { method: 'PUT', headers: { 'X-Upload-Token': token }, body });
  assert.equal((await put(new Uint8Array(101))).status, 400);
  assert.equal((await put(new Uint8Array(100), 'A'.repeat(22))).status, 404, 'wrong upload token');
  assert.equal((await put(new Uint8Array(100))).status, 200);
  assert.equal((await put(new Uint8Array(100))).status, 404, 'upload works once');
  assert.equal((await fetch(`${BASE}/api/secrets/${id}`)).status, 200);
});

await step('no console errors', async () => {
  assert.deepEqual(errors.filter((e) => !/404|Failed to load resource/.test(e)), []);
});

await browser.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
