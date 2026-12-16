import type { APIRoute } from 'astro';
import { getPosts, TOPICS, postsInTopic } from '../lib/posts';
import { visibleProducts } from '../data/products';
import { SITE } from '../data/site';

// https://llmstxt.org: a short, Markdown map of the site for AI assistants.
export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const lines = [
    '# Chris Schuld',
    '',
    `> ${SITE.description} Every article is also available as Markdown by adding .md to its URL, e.g. ${SITE.url}/whole-house-audio.md`,
    '',
    'Chris Schuld is a software builder in Chandler, Arizona: Computer Systems Engineering at ASU, then Intel, then a bootstrapped startup, an exit, and now leadership roles. Contact: ' + SITE.email,
    '',
    '## Products',
    '',
    ...visibleProducts.map((p) => `- ${p.url ? `[${p.name}](${p.url})` : p.name}: ${p.description}`),
    '',
    ...TOPICS.flatMap((t) => [
      `## ${t.name}`,
      '',
      ...postsInTopic(posts, t.match).map((p) => `- [${p.data.title}](${SITE.url}/${p.slug}.md)${p.data.description ? `: ${p.data.description}` : ''}`),
      '',
    ]),
    '## Optional',
    '',
    `- [All articles in one file](${SITE.url}/llms-full.txt)`,
    `- [All articles](${SITE.url}/blog/)`,
    '',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
