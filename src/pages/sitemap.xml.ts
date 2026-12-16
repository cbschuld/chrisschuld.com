import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { getPosts, groupBy, slugify } from '../lib/posts';
import { SITE } from '../data/site';

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const urls: { loc: string; lastmod?: Date }[] = [
    { loc: '/' }, { loc: '/products/' }, { loc: '/blog/' }, { loc: '/about/' }, { loc: '/categories/' }, { loc: '/tags/' }, { loc: '/projects/' },
    ...posts.map((p) => ({ loc: p.url, lastmod: p.updated ?? p.date })),
    ...[...groupBy(posts, (p) => p.data.categories).keys()].map((c) => ({ loc: `/categories/${slugify(c)}/` })),
    ...[...groupBy(posts, (p) => p.data.tags).keys()].map((t) => ({ loc: `/tags/${slugify(t)}/` })),
    ...(await getCollection('projects')).map((p) => ({ loc: `/projects/${p.id}/` })),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE.url}${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod.toISOString().slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
