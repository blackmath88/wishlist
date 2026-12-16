# wishlist

A family wishlist protected by a four-digit PIN in production with an authenticated owner editor. German UI, Effect validation and Foldkit server rendering; one Cloudflare Worker and repository-backed JSON.

On **Node 24**, run `npm ci` and `npm run dev`. Open `http://127.0.0.1:4336/` for the loopback preview without a PIN; the one-use owner sign-in URL is in `.local/owner-link.txt`. Local edits update `data/wishlist.json` atomically and survive restarts. The initial list is empty until you add wishes.

Production target: **https://wishlist.bridge-work.ai/**. This is the intended address, not a claim that deployment has completed. `/owner` uses Cloudflare Access plus server-side signature/owner checks. Production edits commit to `data/wishlist.json` on the dedicated `wishlist-data` branch through GitHub Contents API, without rebuilding the site.

```sh
npm run typecheck
npm run lint
npm test
npm run test:infra-guard
npm run build
npm run test:browser
node tests/family-browser.mjs
npm run deploy:check
```

Browser checks use installed Chromium (`CHROMIUM_PATH` overrides `/usr/bin/chromium`) and temporary synthetic data. Screenshots are saved under `.local/screenshots/`.

See [application and data contract](docs/WISHLIST.md), [deployment and rollback](docs/DEPLOY.md), and [current acceptance evidence](docs/HANDOFF.md).
