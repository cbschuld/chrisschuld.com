import type { APIRoute } from 'astro';
import { getPosts } from '../lib/posts';
import { postMarkdown } from './[slug].md';

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  return new Response(posts.map(postMarkdown).join('\n\n---\n\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
