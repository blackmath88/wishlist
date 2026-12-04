# Deploying Wünschki to Cloudflare

Status: **instructions only.** Nothing described here has been created or deployed. Every step that touches a Cloudflare account needs the owner's explicit approval first (see `AGENTS.md`). The repository's `npm run infra:deploy` shortcut intentionally stops at a handoff message. It does not deploy.

## What gets deployed

| Piece | Source in repo | Role |
| --- | --- | --- |
| Worker `wuenschki` | `app/worker.ts` (bundles `app/handler.ts`, `app/view.ts`, `app/access.ts`, `app/storage.ts`, `app/domain.ts`) | Renders every page server-side with Foldkit. Checks the Access JWT on `/owner*` and serves `/s/<token>` read-only. |
| Static assets | `public/` (`wishlist.css`, `share.js`, `art/*.svg`) | Served through the `ASSETS` binding, allowlisted in `app/handler.ts` |
| D1 database `wuenschki` | `migrations/0001_wishlist.sql` | The `wishes` and `sharing` tables, seeded with the three example wishes from the brief |
| Config template | `wrangler.example.jsonc` → ignored `wrangler.jsonc` | Worker name, D1 binding `DB`, assets binding, Access variables. Sets `workers_dev` and `preview_urls` to false and turns observability off. |

No KV, R2, Queues, Durable Objects, secrets or paid add-ons are used. Uploaded photos are stored inline in D1 as data URLs of 96 KB or less.

## Cloudflare resources: existing vs. new

The repository alone cannot show what the account already holds. Nothing in the repo references a real account, zone, database ID or Access application. `HANDOFF.md` records that no Cloudflare deployment or provisioning has happened. Before approving, the owner should confirm the left column with read-only commands such as `wrangler whoami`, `wrangler d1 list` and the Zero Trust dashboard.

| Resource | Needed | Status as far as the repo shows |
| --- | --- | --- |
| Cloudflare account | yes | **Unselected.** No account ID anywhere in the repo. |
| Zone, i.e. a domain on Cloudflare | yes, for a custom domain. Access cannot protect a `workers.dev` URL that is disabled. | **Unselected.** Possibly an existing zone the owner already has. To confirm. |
| Custom domain or route, e.g. `wunsch.<zone>` | yes | **NEW** |
| Worker `wuenschki` | yes | **NEW** |
| D1 database `wuenschki` | yes | **NEW**. `database_id` is `REPLACE_WITH_APPROVED_DATABASE_ID`. |
| Zero Trust organisation (team domain `<team>.cloudflareaccess.com`) | yes | **Unknown.** It may already exist on the account. If not, **NEW** on the Zero Trust Free plan. |
| Access application for `<host>/owner*` plus an Allow policy for the owner email | yes | **NEW** |
| Alchemy stack `Cloudflare.Website.Foldkit('Web')` in `alchemy.run.ts` | **no** | Inherited from the starter and never deployed. **Do not deploy it.** It would create a separate static site that has no D1 and no Access. |
| Wrangler CLI | yes (tooling) | **Not a dependency** of this repo. Use a pinned `npx wrangler@<version>` (owner decision). |

Cost: the Worker bundle is about 0.76 MB minified, and D1 and Access are used at personal scale. That should fit the Workers Free, D1 free and Zero Trust Free allowances, but none of this has been checked against the actual account or plan.

## Steps (after approval)

0. **Local gate.** Run all of these on Node 24.2+. `npm ci` fails on Node 22's npm because of lockfile peer resolution.
   ```sh
   npm ci
   npm run typecheck && npm run lint && npm test && npm run test:infra-guard && npm run build
   ```
1. **Select the account and confirm what exists** (read-only):
   ```sh
   npx wrangler@<pinned> login
   npx wrangler@<pinned> whoami
   npx wrangler@<pinned> d1 list
   ```
2. **Create the D1 database** (NEW, modifies the account):
   ```sh
   npx wrangler@<pinned> d1 create wuenschki
   ```
   Put the printed `database_id` into `wrangler.jsonc`.
3. **Prepare config.** Run `cp wrangler.example.jsonc wrangler.jsonc`. The file is gitignored, so never commit it. Then set:
   - `d1_databases[0].database_id`
   - `vars.ACCESS_TEAM`: the team slug only, for example `acme` for `acme.cloudflareaccess.com`. It must match `^[a-z0-9-]{1,63}$`.
   - `vars.ACCESS_AUD`: the Access application's AUD tag (from step 5. You can fill it in after creating the app.)
   - `vars.OWNER_EMAIL`: the exact owner identity Access will assert
   - a `routes` entry with `{ "pattern": "wunsch.<zone>", "custom_domain": true }`
   - Leave `workers_dev: false`, `preview_urls: false` and `observability.enabled: false` as they are. Logs would capture `/s/<token>` URLs.
4. **Review, then apply the migration** (modifies the selected D1):
   ```sh
   npx wrangler@<pinned> d1 migrations apply wuenschki --local    # optional dry run in local mode
   npx wrangler@<pinned> d1 migrations apply wuenschki --remote
   ```
   This creates both tables and inserts the three example wishes, which stay editable. `INSERT OR IGNORE` makes a re-run harmless.
5. **Set up Cloudflare Access** in the Zero Trust dashboard (NEW):
   - Create a self-hosted application for `wunsch.<zone>`, path `owner`. Make sure it covers `/owner` and `/owner/*` for all methods, including POST.
   - Policy: Allow, include, Emails = owner email only. Session duration as preferred.
   - Do **not** cover `/s/*`, `/wishlist.css`, `/share.js` or `/art/*`. Family links must stay reachable without login.
   - Copy the application's AUD tag into `vars.ACCESS_AUD`.
6. **Deploy the Worker** (NEW, public once routed):
   ```sh
   npm run build                       # sanity check of the bundle
   npx wrangler@<pinned> deploy        # uses wrangler.jsonc, main = app/worker.ts
   ```
7. **Acceptance on the real domain:**
   - `https://wunsch.<zone>/owner` redirects to Access login. After signing in as the owner, the collection loads.
   - Creating, editing, archiving, restoring and deleting all succeed. A 403 here means a missing or wrong `Origin`. Owner pages must send `Referrer-Policy: same-origin`.
   - **Teilen → Familienlink erstellen.** Open the link in a private window with no Access session. The list renders with no edit controls.
   - `curl -X POST https://wunsch.<zone>/s/<token>` returns 405. `curl -X POST https://wunsch.<zone>/owner/new` without Access is blocked by Access or returns 403.
   - Replace the link, and the old one returns 404. Deactivate the link, and the current one returns 404.
   - A signed-in but different email gets 403 from the Worker even if the Access policy was misconfigured.

## Rollback

- Take the site offline: remove the custom-domain route, or run `wrangler delete wuenschki`. The D1 data stays.
- Kill all family links immediately: **Teilen → Familienlink deaktivieren**. Or, without the UI, run `wrangler d1 execute wuenschki --remote --command "UPDATE sharing SET hash=''"`.

## Security notes for the operator

- Family URLs are bearer secrets. Only a SHA-256 digest is stored. Keep Workers observability and Logpush off, or scrub paths. Avoid analytics that record full URLs.
- Owner pages use `Referrer-Policy: same-origin`, which browsers need in order to send a real `Origin` on form POSTs. Family and error pages use `no-referrer`. All pages are `private, no-store` and `noindex`, with a strict CSP.
- The Worker verifies the Access JWT itself: RS256 signature against `<team>.cloudflareaccess.com/cdn-cgi/access/certs`, plus `iss`, `aud`, `exp`, `nbf` and the email. A misconfigured Access policy alone therefore does not open the editor.
