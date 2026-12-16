import type { APIRoute } from 'astro';
import { getPosts, type Post } from '../lib/posts';
import { SITE } from '../data/site';

export async function getStaticPaths() {
  return (await getPosts()).map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

export function postMarkdown(post: Post) {
  const head = [
    `# ${post.data.title}`,
    '',
    `> ${post.data.description ?? ''}`.trimEnd(),
    '',
    `- Author: Chris Schuld`,
    `- Published: ${post.date.toISOString().slice(0, 10)}`,
    post.updated ? `- Updated: ${post.updated.toISOString().slice(0, 10)}` : '',
    `- URL: ${SITE.url}${post.url}`,
    '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  return head.join('\n') + '\n' + (post.body ?? '').replace(/\{:\s*[^}]*\}/g, '').trim() + '\n';
}

export const GET: APIRoute = ({ props }) =>
  new Response(postMarkdown(props.post as Post), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
