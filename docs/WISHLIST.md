# wishlist

`/` requires a family PIN or signed cookie in production, is read-only and noindex. Cards retain the existing illustrations, categories, favorites, price/currency, cadence, product links and buying guidance. The copy button shares the stable root URL. No visitor account, tracking or reservation workflow is present.

`/owner` is the authenticated collection/editor. Create, edit, archive, restore and delete submit native same-origin forms. `Referrer-Policy: same-origin` is retained on owner pages so Chromium sends a usable Origin. Every mutation verifies authorization and an exact Origin match. Production authentication verifies the Access JWT signature, issuer, audience, expiry and exact owner email. Local one-use sign-in is confined to the loopback-only development server and is never imported into the Worker.

## JSON contract

`data/wishlist.json` is a UTF-8 object with `version: 1` and an ordered `wishes` array. Every wish has a stable `id`, `archived`, `title`, `category`, `note`, `provider`, `price`, `currency`, `cadence`, `buying`, `favorite` and `image`. Array order is durable; favorites display first with stable ordering inside each priority. Prices are bounded decimal strings; blank means unknown. `image` selects only the three original bundled illustrations or none. Uploads are omitted, so no photo metadata can be published accidentally.

Effect validates both reads and writes, rejects unknown fields and unsupported versions, and enforces unique IDs, safe product links, field limits, at most 200 wishes and at most 256 KiB of JSON. Form bodies are limited to 16 KiB. Unknown/private fields are rejected, not silently retained. A corrupt file returns an unavailable response; it is never replaced by an empty list.

Keep this repository private. Anyone with repository read access can read all revisions. Never store private notes, delivery addresses, giver identity, credentials or confidential images. The archive hides cards from the page, not from the repository. Deletion does not erase Git history.

## Persistence and conflicts

The local adapter locks exclusively, compares the form revision, writes and syncs a temporary file, then atomically renames it. A second writer gets a conflict. After an unclean shutdown, remove a stale `data/wishlist.json.lock` only after checking no editor process is running. Local saves do not commit to Git automatically.

Production reads and conditional writes use GitHub Contents API for the fixed repository `blackmath88/wishlist`, file `data/wishlist.json`, and configured `wishlist-data` branch. Each owner form carries the SHA it opened. An intervening edit yields HTTP 409 and keeps the submitted draft visible. Reload the edit page, compare the latest content, and reapply the intended change. No automatic merge or retry can overwrite concurrent work. A network failure after a write may mean the commit succeeded; inspect the current list before retrying.

Public responses and GitHub reads are `no-store`; there is no cached data to invalidate after a successful save. Each production Contents request also checks repository privacy. GitHub errors/timeouts fail closed with HTTP 503; public error responses request a 60-second retry delay. Rate limits pause upstream requests in that Worker isolate for at least 60 seconds, honoring bounded Retry-After/reset headers (up to one hour). 5xx responses back off for five seconds. There is no stale-content fallback and no automatic write retry. Other isolates have independent backoff. At higher traffic this direct-read design can exhaust the GitHub quota; this personal-scale release deliberately favors freshness and simplicity.

GitHub credentials exist only in the Worker secret `GITHUB_TOKEN`, never browser HTML, URLs or configuration files. A dedicated fine-grained token limited to this repository with Contents read/write is the simplest commissioning option; set expiry and arrange rotation. A short-lived installation token is accepted too, but requires an external secure renewal process before its expiry. No new GitHub App/private-key signing service is added merely for this list. Repository rules apply normally; failures are surfaced rather than bypassing protections.

Old `/s/...` and owner sharing/rotation/revocation routes return 404. There are no database adapters, bindings, migrations, uploaded images or starter static deployment stack.
