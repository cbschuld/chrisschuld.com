import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const toList = (v: unknown): string[] => {
  if (v == null) return [];
  if (Array.isArray(v)) return v.map(String).filter(Boolean);
  return String(v).split(/[\s,]+/).filter(Boolean);
};

// Jekyll-style posts: src/content/posts/YYYY/YYYY-MM-DD-slug.md
// The id is the slug (filename minus the date prefix), which matches the
// old Jekyll permalink "/:title/", so every post keeps its URL.
const posts = defineCollection({
  loader: glob({
    pattern: '**/*.md',
    base: './src/content/posts',
    generateId: ({ entry }) =>
      entry.split('/').pop()!.replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, ''),
  }),
  schema: z
    .object({
      title: z.string(),
      description: z.string().optional(),
      categories: z.any().optional(),
      tags: z.any().optional(),
      redirect_from: z.any().optional(),
      date: z.coerce.date().optional(),
      updated: z.coerce.date().optional(),
      draft: z.boolean().optional(),
    })
    .passthrough()
    .transform((d) => ({
      ...d,
      categories: Array.isArray(d.categories) ? d.categories.map((c: unknown) => String(c).trim()) : d.categories ? [String(d.categories)] : [],
      tags: toList(d.tags).map((t) => t.toLowerCase()),
      redirect_from: toList(d.redirect_from),
    })),
});

const projects = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/projects' }),
  schema: z
    .object({
      title: z.string(),
      description: z.string().optional(),
      shortname: z.string().optional(),
      redirect_from: z.any().optional(),
    })
    .passthrough(),
});

export const collections = { posts, projects };
