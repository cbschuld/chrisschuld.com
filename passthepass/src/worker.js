// PassThePass: one-time encrypted secret links.
//
// The browser encrypts every secret with AES-256-GCM before upload. The key is
// carried in the link's #fragment, which browsers never send to a server, so
// this Worker only ever stores ciphertext it cannot read.
//
// Each secret lives in its own Durable Object, which gives us a single-threaded
// place to count views and delete atomically: two people opening a one-view
// link at the same moment cannot both get it.

import { DurableObject } from 'cloudflare:workers';

const MAX_CIPHERTEXT = 16 * 1024; // base64 of ~10 KB of plaintext plus overhead
const EXPIRIES = { '1h': 3600, '1d': 86400, '3d': 3 * 86400, '7d': 7 * 86400 };
const VIEWS = [1, 3, 5];
const MAX_PHRASE_ATTEMPTS = 5;
const MAX_FILE = 25 * 1024 * 1024; // plaintext bytes
const MAX_FILE_CT = MAX_FILE + 16; // AES-GCM adds a 16-byte tag
const MAX_META_CT = 2048;
const CHUNK = 1024 * 1024; // SQLite rows in a Durable Object are capped at 2 MB
const UPLOAD_WINDOW = 15 * 60 * 1000; // a declared file must arrive within 15 minutes
const DOWNLOAD_WINDOW = 10 * 60 * 1000; // a download token from a reveal lasts 10 minutes
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function withSecurity(res, { noStore = false } = {}) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (noStore) out.headers.set('Cache-Control', 'no-store');
  return out;
}

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function isB64url(v, max) {
  return typeof v === 'string' && v.length > 0 && v.length <= max && B64URL_RE.test(v);
}

async function handleApi(request, env, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api','secrets',id?,action?]
  if (parts[1] !== 'secrets') return json({ error: 'not_found' }, 404);

  // Create: POST /api/secrets
  if (parts.length === 2 && request.method === 'POST') {
    const len = Number(request.headers.get('Content-Length') || 0);
    if (len > MAX_CIPHERTEXT * 2) return json({ error: 'too_large' }, 413);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    const { ct, iv, salt, check, expires, views, file } = body || {};
    if (!isB64url(ct, MAX_CIPHERTEXT)) return json({ error: 'bad_ciphertext' }, 400);
    if (!isB64url(iv, 32)) return json({ error: 'bad_iv' }, 400);
    if (!(expires in EXPIRIES)) return json({ error: 'bad_expiry' }, 400);
    if (!VIEWS.includes(views)) return json({ error: 'bad_views' }, 400);
    const hasPhrase = salt !== undefined || check !== undefined;
    if (hasPhrase && (!isB64url(salt, 64) || !isB64url(check, 64))) return json({ error: 'bad_phrase_fields' }, 400);
    let fileRecord = null;
    if (file !== undefined) {
      // file: { size, iv, meta, metaIv }. size is the ciphertext length in bytes;
      // meta is the encrypted name and type, so the server never sees either.
      const { size, iv: fiv, meta, metaIv } = file || {};
      if (!Number.isInteger(size) || size < 17 || size > MAX_FILE_CT) return json({ error: 'bad_file_size' }, 400);
      if (!isB64url(fiv, 32) || !isB64url(metaIv, 32) || !isB64url(meta, MAX_META_CT)) return json({ error: 'bad_file_fields' }, 400);
      fileRecord = { size, iv: fiv, meta, metaIv };
    }

    const id = randomId();
    const stub = env.SECRETS.get(env.SECRETS.idFromName(id));
    const uploadToken = fileRecord ? randomId() : null;
    await stub.put({
      file: fileRecord,
      uploadToken,
      ct,
      iv,
      salt: hasPhrase ? salt : null,
      checkHash: hasPhrase ? await sha256Hex(check) : null,
      viewsLeft: views,
      expiresAt: Date.now() + EXPIRIES[expires] * 1000,
    });
    return json(uploadToken ? { id, uploadToken } : { id }, 201);
  }

  const id = parts[2];
  if (!ID_RE.test(id || '')) return json({ error: 'gone' }, 404);
  const stub = env.SECRETS.get(env.SECRETS.idFromName(id));

  // Peek: GET /api/secrets/:id  (does not use up a view; safe for link previewers)
  if (parts.length === 3 && request.method === 'GET') {
    const meta = await stub.peek();
    return meta ? json(meta) : json({ error: 'gone' }, 404);
  }

  // Reveal: POST /api/secrets/:id/reveal  (uses up one view)
  if (parts.length === 4 && parts[3] === 'reveal' && request.method === 'POST') {
    let check;
    try {
      ({ check } = await request.json());
    } catch {
      check = undefined;
    }
    const checkHash = isB64url(check, 64) ? await sha256Hex(check) : null;
    const result = await stub.reveal(checkHash);
    if (result.status === 'ok') return json(result.secret);
    if (result.status === 'wrong_phrase') return json({ error: 'wrong_phrase', attemptsLeft: result.attemptsLeft }, 403);
    return json({ error: 'gone' }, 404);
  }

  // Upload: PUT /api/secrets/:id/file  (raw ciphertext body, once, right after create)
  // Download: GET /api/secrets/:id/file?t=<token from reveal>
  if (parts.length === 4 && parts[3] === 'file' && (request.method === 'PUT' || request.method === 'GET')) {
    if (request.method === 'PUT') {
      const token = request.headers.get('X-Upload-Token') || '';
      const len = Number(request.headers.get('Content-Length') || 0);
      if (!TOKEN_RE.test(token)) return json({ error: 'gone' }, 404);
      if (len > MAX_FILE_CT) return json({ error: 'too_large' }, 413);
    } else if (!TOKEN_RE.test(url.searchParams.get('t') || '')) {
      return json({ error: 'gone' }, 404);
    }
    return stub.fetch(request);
  }

  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      return withSecurity(await handleApi(request, env, url), { noStore: true });
    }

    // /s/<id> is the recipient page; the id and key are read by the page script.
    if (url.pathname.startsWith('/s/')) {
      const page = await env.ASSETS.fetch(new Request(new URL('/reveal', url), request));
      return withSecurity(page, { noStore: true });
    }

    return withSecurity(await env.ASSETS.fetch(request));
  },
};

export class SecretStore extends DurableObject {
  // One secret per object. Text lives in KV storage under 'secret'; an attached
  // file's ciphertext lives in a SQLite table in 1 MB chunks. deleteAll() wipes both.

  async put(record) {
    const pending = !!record.file;
    await this.ctx.storage.put('secret', { ...record, attempts: 0, pending, spent: false, tokens: {} });
    await this.ctx.storage.setAlarm(pending ? Math.min(Date.now() + UPLOAD_WINDOW, record.expiresAt) : record.expiresAt);
  }

  #liveTokens(s, now = Date.now()) {
    for (const [t, exp] of Object.entries(s.tokens || {})) if (exp <= now) delete s.tokens[t];
    return Object.keys(s.tokens || {}).length;
  }

  async #nextAlarm(s) {
    const now = Date.now();
    const live = this.#liveTokens(s, now);
    const last = live ? Math.max(...Object.values(s.tokens)) : 0;
    const due = s.spent ? last : Math.max(s.expiresAt, last);
    if (!due || due <= now) return this.#burn();
    await this.ctx.storage.setAlarm(due);
  }

  // Returns the record if it can still be peeked or revealed.
  async #load() {
    const s = await this.ctx.storage.get('secret');
    if (!s || s.pending || s.spent) return null;
    if (Date.now() >= s.expiresAt) {
      // A recipient may still be downloading with a token from an earlier reveal.
      if (this.#liveTokens(s)) return null;
      await this.#burn();
      return null;
    }
    return s;
  }

  async #burn() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async peek() {
    const s = await this.#load();
    return s
      ? { hasPhrase: !!s.checkHash, hasFile: !!s.file, salt: s.salt, viewsLeft: s.viewsLeft, expiresAt: s.expiresAt }
      : null;
  }

  async reveal(checkHash) {
    const s = await this.#load();
    if (!s) return { status: 'gone' };

    if (s.checkHash && checkHash !== s.checkHash) {
      s.attempts += 1;
      if (s.attempts >= MAX_PHRASE_ATTEMPTS) {
        await this.#burn();
        return { status: 'gone' };
      }
      await this.ctx.storage.put('secret', s);
      return { status: 'wrong_phrase', attemptsLeft: MAX_PHRASE_ATTEMPTS - s.attempts };
    }

    const secret = { ct: s.ct, iv: s.iv, salt: s.salt, viewsLeft: s.viewsLeft - 1 };
    if (s.file) {
      const token = randomId();
      s.tokens[token] = Date.now() + DOWNLOAD_WINDOW;
      secret.file = { size: s.file.size, iv: s.file.iv, meta: s.file.meta, metaIv: s.file.metaIv, token };
    }
    s.viewsLeft -= 1;
    s.attempts = 0;
    if (s.viewsLeft <= 0) {
      if (!s.file) {
        await this.#burn();
        return { status: 'ok', secret };
      }
      // The text is out; keep only the file until its download token is used or expires.
      s.spent = true;
      s.ct = s.iv = s.checkHash = null;
    }
    await this.ctx.storage.put('secret', s);
    if (s.file) await this.#nextAlarm(s);
    return { status: 'ok', secret };
  }

  async fetch(request) {
    const s = await this.ctx.storage.get('secret');
    if (!s || !s.file) return json({ error: 'gone' }, 404);
    return request.method === 'PUT' ? this.#upload(request, s) : this.#download(request, s);
  }

  async #upload(request, s) {
    if (!s.pending || request.headers.get('X-Upload-Token') !== s.uploadToken || Date.now() >= s.expiresAt) {
      return json({ error: 'gone' }, 404);
    }
    const sql = this.ctx.storage.sql;
    sql.exec('DROP TABLE IF EXISTS chunks');
    sql.exec('CREATE TABLE chunks (n INTEGER PRIMARY KEY, data BLOB NOT NULL)');
    let n = 0;
    let total = 0;
    let buf = new Uint8Array(CHUNK);
    let fill = 0;
    const reader = request.body ? request.body.getReader() : null;
    const flush = () => {
      if (!fill) return;
      sql.exec('INSERT INTO chunks (n, data) VALUES (?, ?)', n++, buf.slice(0, fill).buffer);
      fill = 0;
    };
    try {
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > s.file.size) throw new Error('too_large');
        let off = 0;
        while (off < value.byteLength) {
          const take = Math.min(CHUNK - fill, value.byteLength - off);
          buf.set(value.subarray(off, off + take), fill);
          fill += take;
          off += take;
          if (fill === CHUNK) flush();
        }
      }
      flush();
    } catch {
      sql.exec('DROP TABLE IF EXISTS chunks');
      return json({ error: 'bad_upload' }, 400);
    }
    if (total !== s.file.size) {
      sql.exec('DROP TABLE IF EXISTS chunks');
      return json({ error: 'bad_upload' }, 400);
    }
    s.pending = false;
    s.uploadToken = null;
    await this.ctx.storage.put('secret', s);
    await this.ctx.storage.setAlarm(s.expiresAt);
    return json({ ok: true });
  }

  async #download(request, s) {
    const token = new URL(request.url).searchParams.get('t');
    const exp = (s.tokens || {})[token];
    if (s.pending || !exp || exp <= Date.now()) return json({ error: 'gone' }, 404);

    const out = new Uint8Array(s.file.size);
    let off = 0;
    for (const row of this.ctx.storage.sql.exec('SELECT data FROM chunks ORDER BY n')) {
      const part = new Uint8Array(row.data);
      out.set(part, off);
      off += part.byteLength;
    }
    if (off !== s.file.size) return json({ error: 'gone' }, 404);

    // Each token works once. After the last view's download, everything is deleted.
    delete s.tokens[token];
    if (s.spent && !this.#liveTokens(s)) {
      await this.#burn();
    } else {
      await this.ctx.storage.put('secret', s);
      await this.#nextAlarm(s);
    }
    return new Response(out, {
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': String(out.byteLength) },
    });
  }

  async alarm() {
    const s = await this.ctx.storage.get('secret');
    if (!s || s.pending) return this.#burn();
    await this.#nextAlarm(s);
  }
}
