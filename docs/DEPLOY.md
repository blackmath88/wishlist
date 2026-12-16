# Family wishlist deployment

Use Cloudflare Workers Builds with the production branch `main` only, root directory, Node 24, `npm run build` and `npx wrangler deploy`. Disable non-production branch builds so data edits never deploy. The tracked wrangler.jsonc supplies the Worker entry, public assets, PIN limiter and custom domain. Keep credentials out of this file. The historical example and manual guard are for a separate local configuration only. Never overwrite the checked-in config with account details.

1. Make blackmath88/wishlist private before storing wishes. Check the Cloudflare GitHub installation still has access. Prior public copies remain public. Keep the repo private. The Worker checks GitHub metadata before every data operation and fails closed if private is not true. The data branch wishlist-data starts with only data/wishlist.json. Do not put personal data on main.
2. In Cloudflare Access create one self-hosted app for wishlist.bridge-work.ai/owner and its descendants. Allow your exact email only. Leave the root outside Access so the Worker can show the PIN form. Keep workers.dev and preview URLs off.
3. Under Worker Settings → Variables and Secrets, add these runtime secrets, then deploy. Build-only variables are insufficient.

| Name | Value |
| --- | --- |
| FAMILY_PIN | Four digits, entered as text |
| SESSION_SECRET | A new random key from a password manager or openssl rand -hex 32 |
| GITHUB_TOKEN | Expiring fine-grained token restricted to blackmath88/wishlist, Contents read/write and default Metadata read. Set a renewal reminder. |
| ACCESS_TEAM | Team slug before .cloudflareaccess.com |
| ACCESS_AUD | Application audience tag of the owner Access app |
| OWNER_EMAIL | Exact allowed email address |

Keep the token out of logs and chat. Contents permission covers other branches too. Protect main against unintended changes. The family cookie is signed for 30 days. Change the signing secret to invalidate every session permanently. The shared limiter permits five submissions per minute per Cloudflare location, with approximate enforcement. This is casual privacy. Do not store sensitive information.

## Acceptance and rollback

Run npm ci, npm run typecheck, npm run lint, npm test, npm run build and npm run deploy:check. With CHROMIUM_PATH pointing at Chromium, run npm run test:browser and node tests/family-browser.mjs. The latter uses the Worker with synthetic storage and rate limiter on loopback.

Verify the deployed root in a fresh browser shows only the PIN screen. A wrong code must fail. Verify the right code opens the list, reload retains it and /owner requires Access. Sign in as owner, create one harmless test wish, verify it as family, then remove it. Check data commits land on wishlist-data only. If the app fails, restrict the whole hostname with Access before rollback. Earlier versions may serve the root publicly. Never revert to public storage.
