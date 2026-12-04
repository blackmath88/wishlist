# Wünschki

From the repository root, run `npm ci`, then `npm run dev` with Node 24.2+ or 26. Open the single-use address stored in `.local/owner-link.txt` on the Mac. The server listens on 127.0.0.1:4336. Each start generates a fresh owner entry ticket. The owner cookie is HttpOnly, SameSite Strict and scoped to /owner. Restarting invalidates local owner sessions. Only people with filesystem access to the private ticket can establish the owner session. Sharing creates a separate revocable family link. Local SQLite survives restarts. All three example prices and gift suggestions come from the product brief.

The public page is rendered on request by Foldkit's pinned static server renderer. That produces an editorial collection with semantic HTML and native category links, disclosure controls and provider links. The authenticated editor uses the same Foldkit renderer, standard forms and Effect request handlers. Submitted values survive validation failures. Images can be small uploaded JPEGs or PNGs, independently drawn category illustrations, or omitted. No merchant images or third-party scripts are fetched. A failed clipboard write selects the family link for manual copying.

The Worker authorizes owner requests through a signed Cloudflare Access assertion. Owner writes require an exact Origin. Family URLs grant read access to active wishes only. The database stores a SHA-256 digest of a random 256-bit bearer. Only its creation response contains the full link. Rotating or revoking replaces the prior digest. Pages use no-store and noindex headers. Family and error pages send no referrer. Owner pages use a same-origin referrer policy, so browsers send the exact Origin the write check needs. Cloud providers and reverse proxies can still retain the requested path in operational logs. Protect those logs and avoid analytics that capture full URLs.

## Cloudflare handoff

Step-by-step deployment, with the resources that would be new, is in [DEPLOY.md](DEPLOY.md).

The prepared target is one Worker, one D1 database and the supplied static assets. Neither a Cloudflare account, zone, domain nor spend is selected. Cost and available allowances are unknown. Production deployment requires separate approval.

1. After confirming the target and account, copy wrangler.example.jsonc to the ignored wrangler.jsonc. Configure the approved D1 database ID, Access team slug, Access application audience and owner email. Choose the approved custom domain.
2. Configure Access policy for the exact owner identity on /owner and /owner/*, including POST operations. Keep /s/* and the allowlisted local assets available to family. Disable workers.dev and preview URLs as configured. The Worker checks the JWT signature and claims itself on each owner path.
3. Review migrations/0001_wishlist.sql before applying it to the selected D1 database with Wrangler migrations. The migration creates the schema and the three editable example wishes. A migration command in remote mode modifies the selected account.
4. Run npm run typecheck, npm test, npm run test:infra-guard and npm run build before deployment. After approval use Wrangler with the reviewed config and test owner login, independent recipient reads, direct write denials and revocation against the actual custom domain. The inherited Alchemy website declaration belongs to the original starter. The package deployment shortcut terminates at the Wünschki handoff.

Local synthetic auth lives only in app/dev.mjs. The Worker entry imports no local bootstrap path. Until valid Access configuration exists, owner routes are closed. No Cloudflare provision or deployment was executed.
