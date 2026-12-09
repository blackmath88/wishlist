# Deploy wishlist

Status: prepared, not deployed. Follow the current acceptance receipt in HANDOFF.md. Issue #3 requires review of publishable gift data, account, owner identity, credential method and free-tier constraints before provisioning. The requested hostname is `wishlist.bridge-work.ai`; no paid add-ons are authorized.

## Exact release shape

- One Worker named `wishlist`, source `app/worker.ts`, with static assets from `public/`.
- Custom domain `wishlist.bridge-work.ai`, with `workers_dev` and preview URLs disabled.
- One Access application protecting `/owner` and `/owner/*` for all methods, with an Allow policy for the exact approved owner email. Public `/` and static assets must remain outside Access.
- Public repository `blackmath88/wishlist`, dedicated `wishlist-data` branch, `data/wishlist.json`. Only data lives on that branch; no workflows, application build or deploy loop. Do not bypass repository rules or branch protection.
- Worker secret `GITHUB_TOKEN`: dedicated, expiring fine-grained token restricted to this repository, Contents read/write (metadata read is implicit). Do not reuse the developer's broad GitHub login. Never paste the token into chat or command arguments. A GitHub App installation token is usable only with a separately arranged secure renewal process.
- No database, object storage, queues, scheduled jobs, analytics, paid inference or paid plan upgrade.

## Commissioning

1. On Node 24, `npm ci`; run typecheck, lint, test, test:infra-guard, test:browser, build. Wrangler is pinned in package-lock.json. `npm audit` should be reviewed.
2. Authenticate locally with `npx wrangler login`, then `npx wrangler whoami`. Confirm the account containing the `bridge-work.ai` zone and its current plan. Confirm Zero Trust organization and available free Access seats. Authentication credentials must stay local.
3. Review the exact `data/wishlist.json` contents with the owner. Current bootstrap is empty; do not silently reintroduce the older personal seeds. Confirm whether the existing three wishes and personal notes are approved. The original brief remains public historical evidence, not new publication authorization.
4. Prepare a data-only branch at the approved application release: create `wishlist-data` with only the approved `data/wishlist.json`. Check repository/branch rules first. If contents writes are prohibited, agree on a permitted data branch; do not disable protections to make the adapter work.
5. Copy `wrangler.example.jsonc` to ignored `wrangler.jsonc`. Set the approved account ID, `ACCESS_TEAM`, application `ACCESS_AUD`, exact `OWNER_EMAIL`, repository and data branch. Create the Access application/policy described above; validate both `/owner` and nested paths.
6. Create the dedicated GitHub credential with the owner, then use `npx wrangler secret put GITHUB_TOKEN` to enter it privately. Never commit `.dev.vars`, a secret export or a filled secret in configuration. Record expiration/reminder with the owner, not the token.
7. Run `npx wrangler deploy --dry-run`. Review final account, domain, resources, public content, credential scope and plan. Obtain any still-required final approval against that concrete release.
8. Deploy with `WISHLIST_DEPLOY_APPROVED=wishlist.bridge-work.ai npm run infra:deploy`. The local guard verifies the selected identity configuration and exact domain, and blocks CI. Do not use temporary preview accounts or the removed starter stack.
9. Record the source commit and Worker deployment/version ID. Test the real URL as below before calling it complete.

## Live acceptance

- In a clean browser, root is HTTP 200 with the intended cards, loaded illustrations, filters and copy control; no login or owner controls. Inspect at 1440, 390 and 320 px.
- Root POST/PUT/PATCH/DELETE are 405; old share paths are 404; owner without an Access session is blocked/redirected. No broad Access policy may cover root.
- Sign in as the approved owner. Create an explicitly public temporary test wish, edit it, open an independent browser and see it, archive/restore it, then remove it (history persists). Confirm each data commit changes only the JSON branch and does not deploy code.
- Two editor tabs: save one, then the stale one must show 409 with draft retained. Reload before retrying. Cross-origin and unauthorized writes remain rejected.
- Compare production JSON with the intended data; verify no secret in HTML/assets/config/source. Confirm token is a Worker secret. Revisit token expiry and quota monitoring without adding a paid service.

## Cost and operational limits

Cloudflare's Workers Free documentation (checked 2026-12-09) lists 100,000 requests/day and 10 ms CPU/invocation; static assets are free/unlimited. Actual rendering CPU and account plan still need live verification. Access Free availability/seats must be checked in the selected account. No assertion that this account is already free is made. GitHub Contents API has its own credential-dependent primary and secondary rate limits. One fresh read per page is appropriate for a small personal audience; quota exhaustion returns unavailable, not stale or silently lost edits.

Sources: https://developers.cloudflare.com/workers/platform/pricing/ ; https://docs.github.com/en/rest/repos/contents ; https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

## Rollback

Record the deployment/version ID before each later release. Use `npx wrangler rollback <previous-version-id>` to restore the previous application version; keep Access policy and secrets in place. For a bad data edit, restore the last known good JSON via a new conditional Contents commit against the current SHA. Never force-push the data branch or overwrite someone else's intervening work. App rollback does not roll back data.

For the initial launch with no prior Worker version, remove the custom-domain route to take the site offline. Do not remove Access while leaving owner routes exposed. Taking the site offline or deleting wishes does not make already committed repository data private. If a credential leaks, revoke/rotate it and replace the Worker secret; rewriting visible content is not credential revocation.
