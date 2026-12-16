// All encryption happens here, in the browser, with the Web Crypto API.
//
// key      32 random bytes, placed in the link after the # (never sent to the server)
// phrase   optional; PBKDF2-SHA256 (600,000 rounds) turns it into 64 bytes:
//            the first 32 are mixed into the AES key, the last 32 are a "check"
//            the server stores only a SHA-256 of, so a wrong passphrase is
//            refused without using up a view. The check cannot decrypt anything.
// cipher   AES-256-GCM with a random 96-bit IV
// files    the same key encrypts the file bytes and, separately, its name and
//          type, each with its own random IV. The server sees only the size.

const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ROUNDS = 600000;

export function toB64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function phraseBits(phrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(phrase.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: PBKDF2_ROUNDS, hash: 'SHA-256' }, base, 512);
  const all = new Uint8Array(bits);
  return { part: all.slice(0, 32), check: all.slice(32) };
}

async function aesKey(linkKey, phrasePart) {
  let raw = linkKey;
  if (phrasePart) {
    const joined = new Uint8Array(64);
    joined.set(linkKey, 0);
    joined.set(phrasePart, 32);
    raw = new Uint8Array(await crypto.subtle.digest('SHA-256', joined));
  }
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// file: an optional File or Blob. Returns fileCt (bytes to upload) when given.
export async function seal(text, phrase, file) {
  const linkKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = { iv: toB64url(iv) };
  let part = null;
  if (phrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const bits = await phraseBits(phrase, salt);
    part = bits.part;
    out.salt = toB64url(salt);
    out.check = toB64url(bits.check);
  }
  const key = await aesKey(linkKey, part);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  out.ct = toB64url(new Uint8Array(ct));
  let fileCt = null;
  if (file) {
    const fiv = crypto.getRandomValues(new Uint8Array(12));
    const metaIv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await file.arrayBuffer();
    fileCt = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: fiv }, key, bytes));
    const meta = JSON.stringify({ name: (file.name || 'file').slice(0, 200), type: (file.type || '').slice(0, 100) });
    const metaCt = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: metaIv }, key, enc.encode(meta));
    out.file = { size: fileCt.byteLength, iv: toB64url(fiv), meta: toB64url(new Uint8Array(metaCt)), metaIv: toB64url(metaIv) };
  }
  return { payload: out, linkKey: toB64url(linkKey), fileCt };
}

// bits: the result of phraseBits() when the secret has a passphrase, else null.
export async function open({ ct, iv }, linkKeyB64, bits) {
  const key = await aesKey(fromB64url(linkKeyB64), bits ? bits.part : null);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, key, fromB64url(ct));
  return dec.decode(pt);
}

// Decrypts a file's name and type: { name, type }.
export async function openFileMeta({ meta, metaIv }, linkKeyB64, bits) {
  return JSON.parse(await open({ ct: meta, iv: metaIv }, linkKeyB64, bits));
}

// Decrypts downloaded file bytes (an ArrayBuffer) into an ArrayBuffer.
export async function openFile(fileCt, { iv }, linkKeyB64, bits) {
  const key = await aesKey(fromB64url(linkKeyB64), bits ? bits.part : null);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, key, fileCt);
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
