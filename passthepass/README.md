# PassThePass

One-time encrypted secret links at https://passthepass.chrisschuld.com.

- The browser encrypts the secret with AES-256-GCM ([public/crypto.js](public/crypto.js)). The 256-bit key goes in the link after the `#`, which browsers never send to a server.
- The Worker ([src/worker.js](src/worker.js)) stores only ciphertext, one Durable Object per secret, so view counting and deletion are atomic. An alarm deletes the secret when it expires.
- Loading a link does not use a view. Only pressing Reveal (a POST) does, so chat and email link previews cannot burn a secret.
- Optional passphrase: PBKDF2-SHA256 (600,000 rounds) derives 64 bytes. Half is mixed into the AES key; the server keeps only a SHA-256 of the other half, so a wrong passphrase is refused without using a view. Five wrong tries delete the secret.
- Limits: 10,000 characters, 1 hour to 7 days, 1, 3 or 5 views.
- No analytics, no third-party scripts, a strict Content Security Policy and `Referrer-Policy: no-referrer`.

## Develop

```sh
cd passthepass
npm install
npx wrangler dev --port 8799      # http://localhost:8799
node test/e2e.mjs                 # end-to-end test (needs Playwright and the dev server)
```

## Deploy

Cloudflare Workers Builds deploys the `passthepass` Worker from this folder (root directory `passthepass`) on every push to `main`, with preview URLs for other branches. The custom domain is `passthepass.chrisschuld.com`.
