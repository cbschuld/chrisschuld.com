import { defineConfig } from 'astro/config';
import { writeFile } from 'node:fs/promises';
import { remarkStripKramdownAttrs, rehypeLinks } from './src/lib/markdown.mjs';
import { buildRedirects } from './scripts/redirects.mjs';

// Writes Cloudflare's _redirects file into the build output so every
// old URL (WordPress-era dates, Jekyll pages) answers with a real 301.
const cloudflareFiles = {
  name: 'cloudflare-files',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const lines = await buildRedirects();
      await writeFile(new URL('_redirects', dir), lines.join('\n') + '\n');
    },
  },
};

export default defineConfig({
  site: 'https://chrisschuld.com',
  trailingSlash: 'always',
  build: { format: 'directory' },
  markdown: {
    remarkPlugins: [remarkStripKramdownAttrs],
    rehypePlugins: [rehypeLinks],
    shikiConfig: { theme: 'github-dark-dimmed' },
  },
  integrations: [cloudflareFiles],
});
