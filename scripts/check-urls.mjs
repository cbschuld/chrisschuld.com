// Checks that every URL from the old Jekyll site still resolves in dist/,
// either as a page/file or through a 301 in dist/_redirects.
// Usage: node scripts/check-urls.mjs old-urls.txt
import { readFileSync, existsSync } from 'node:fs';

const list = process.argv[2] ?? 'scripts/old-urls.txt';
const urls = readFileSync(list, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
const redirects = new Map(
  readFileSync('dist/_redirects', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/\s+/)),
);
const exists = (u) => {
  const p = 'dist' + decodeURI(u.split('#')[0]);
  return existsSync(p.endsWith('/') ? p + 'index.html' : p) || existsSync(p + '/index.html');
};
const missing = [];
for (const u of urls) {
  if (exists(u)) continue;
  const to = redirects.get(u);
  if (to && (exists(to) || to.startsWith('/#'))) continue;
  missing.push(to ? `${u} -> ${to} (target missing)` : u);
}
console.log(`${urls.length - missing.length}/${urls.length} old URLs resolve`);
if (missing.length) {
  console.log(missing.join('\n'));
  process.exit(1);
}
