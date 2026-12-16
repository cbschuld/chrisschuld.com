import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { load as yamlLoad } from 'js-yaml';

const POSTS = new URL('../src/content/posts/', import.meta.url);

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (p.endsWith('.md')) out.push(p);
  }
  return out;
}

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]).map(String);

// Old URLs that are not tied to a single post.
const STATIC = [
  ['/contact/', '/#contact'],
  ['/archives/', '/blog/'],
  ['/posts/', '/blog/'],
  ['/projects/browser-php', '/projects/browser-php-detecting-a-users-browser-from-php/'],
  ['/tag/fedora', '/tags/fedora/'],
  ['/projects/browser-php.html', '/projects/browser-php-detecting-a-users-browser-from-php/'],
  ['/tag/fedora.html', '/tags/fedora/'],
  ...Array.from({ length: 9 }, (_, i) => [`/page${i + 2}/`, '/blog/']),
];

export async function buildRedirects() {
  const pairs = [...STATIC];
  for (const file of await walk(POSTS.pathname)) {
    if (!/\d{4}-\d{2}-\d{2}-[^/]+\.md$/.test(file)) continue;
    const src = await readFile(file, 'utf8');
    const fm = src.match(/^---\n([\s\S]*?)\n---/);
    if (!fm) continue;
    const data = yamlLoad(fm[1]) ?? {};
    const slug = file.split('/').pop().replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '');
    for (const from of list(data.redirect_from)) pairs.push([from, `/${slug}/`]);
  }
  const lines = [];
  const seen = new Set();
  for (const [from, to] of pairs) {
    // Answer with and without the trailing slash, like GitHub Pages did.
    const variants = from.endsWith('/') ? [from, from.slice(0, -1)] : [from, from + '/'];
    for (const v of variants) {
      if (!v || v === to || seen.has(v)) continue;
      seen.add(v);
      lines.push(`${v} ${to} 301`);
    }
  }
  return lines;
}
