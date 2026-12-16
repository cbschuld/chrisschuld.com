import { getCollection, type CollectionEntry } from 'astro:content';
import { execFileSync } from 'node:child_process';

export type Post = CollectionEntry<'posts'> & {
  slug: string;
  url: string;
  date: Date;
  updated?: Date;
  year: number;
  hasAffiliateLinks: boolean;
};

export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function gitUpdated(file?: string): Date | undefined {
  if (!file) return undefined;
  try {
    const count = execFileSync('git', ['rev-list', '--count', 'HEAD', '--', file], { encoding: 'utf8' }).trim();
    if (Number(count) < 2) return undefined;
    const iso = execFileSync('git', ['log', '-1', '--format=%cI', '--', file], { encoding: 'utf8' }).trim();
    return iso ? new Date(iso) : undefined;
  } catch {
    return undefined;
  }
}

let cache: Post[] | undefined;

export async function getPosts(): Promise<Post[]> {
  if (cache) return cache;
  // Like Jekyll, only files named YYYY-MM-DD-slug.md are published.
  const entries = await getCollection('posts', (p) => !p.data.draft && /\/\d{4}-\d{2}-\d{2}-[^/]+\.md$/.test(p.filePath ?? ''));
  cache = entries
    .map((e) => {
      const m = e.filePath?.match(/(\d{4})-(\d{2})-(\d{2})-[^/]+\.md$/);
      const date = e.data.date ?? (m ? new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00-07:00`) : new Date(0));
      const updated = e.data.updated ?? gitUpdated(e.filePath);
      return {
        ...e,
        slug: e.id,
        url: `/${e.id}/`,
        date,
        updated: updated && updated > date ? updated : undefined,
        year: date.getFullYear(),
        hasAffiliateLinks: /amzn\.to\/|amazon\.com\//i.test(e.body ?? ''),
      } as Post;
    })
    .sort((a, b) => b.date.valueOf() - a.date.valueOf());
  return cache;
}

/** Topic hubs for the home page, built from post categories. */
export const TOPICS = [
  { name: 'AWS', match: ['AWS'] },
  { name: 'Home Automation', match: ['Home Automation', 'Home Assistant', 'Alarm'] },
  { name: 'Docker and Raspberry Pi', match: ['Docker', 'Raspberry Pi'] },
  { name: 'Linux and Servers', match: ['Linux'] },
];

export function postsInTopic(posts: Post[], match: string[]) {
  return posts.filter((p) => p.data.categories.some((c) => match.includes(c)));
}

export function groupBy<T>(items: T[], key: (t: T) => string[]) {
  const map = new Map<string, T[]>();
  for (const it of items) for (const k of key(it)) map.set(k, [...(map.get(k) ?? []), it]);
  return map;
}

export const fmtDate = (d: Date) =>
  d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/Phoenix' });

export const readingMinutes = (body = '') => Math.max(1, Math.round(body.split(/\s+/).length / 230));
