# chrisschuld.com

Personal site of Chris Schuld. Built with [Astro](https://astro.build) and served from Cloudflare Workers static assets.

## Run locally

```sh
npm install
npm run dev        # http://localhost:4321
npm run build      # static site in dist/
npm run preview    # serves dist/ through Wrangler, with _redirects and _headers
npm run check:urls # confirms every URL from the old Jekyll site still resolves
```

## Writing

Posts live in `src/content/posts/YYYY/YYYY-MM-DD-slug.md` and publish at `/slug/`. Front matter: `title`, `description`, `categories` (list), `tags` (space separated or list), and optional `redirect_from` for old URLs, which become 301s in `dist/_redirects`. Products are in `src/data/products.ts`.

Every post is also served as Markdown at `/slug.md`, and the site publishes `/llms.txt` and `/llms-full.txt` for AI assistants.

## Deploy

The `chrisschuld-com` Worker in the Aztec Software Cloudflare account is connected to this repo through Workers Builds. Every push to `main` deploys to production (build command `npm run build`, deploy command `npx wrangler deploy`, see `wrangler.jsonc`), and every other branch or pull request gets its own preview URL.
