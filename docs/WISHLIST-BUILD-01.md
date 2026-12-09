> Historical brief, superseded by issue #3 and docs/WISHLIST.md for storage, public access, naming and deployment. Do not execute its former provisioning or sharing plan.

# Wishlist — morning build brief

Date: 2026-12-03. Status: proposed product and implementation brief; no application implementation or deployment claimed by this document.

## The moment

"I wanted to send my wife a link to something I wanted. Then I thought: let's make a tiny app."

A personal collection of things, experiences and useful digital gifts. Add something when it comes to mind, explain why it appeals, then send one link. This is a small useful product and a practical evolution of Effect-TS throughout the stack.

## Product direction

Working name: **Wünschli** (repository stays wishlist). Header: **Was ich mir wünsche.** Supporting copy: **Kleine Sachen, gute Erlebnisse und ein bisschen Nerdkram.**

The owner sees a compact collection with **Wunsch hinzufügen** and **Liste teilen**. A recipient opens a clean, mobile-first collection without an account, sees the reason behind each wish and follows an explicit **Zum Anbieter** link. Interface language is German (CH), with CHF formatting and support for USD.

One owner, one collection, read-only recipients. No checkout, recommendation engine, social network, multi-tenant platform, AI runtime or gift-reservation workflow in v1.

### Required owner workflow

- Add a wish using a URL or a title; neither a URL nor a price is mandatory.
- Edit title, provider URL, short personal note, category, optional money amount/currency/cadence, optional practical buying note, and priority.
- Categories: Sachen / Erlebnisse / Digitales. Priority: normal / besonders gewünscht.
- Edit, archive and restore; permanent deletion has confirmation.
- Save persists on the server. Visible pending/success/error states; failed writes preserve the draft.
- Copy the recipient link only after it exists; report clipboard success only when the write resolves. Offer selectable text if clipboard fails.
- Category filters and priority ordering must be predictable. Preserve stable wish IDs and ordering through updates.

### Required recipient workflow

- Open the shared link on a different browser/device without signing in.
- Browse current active wishes; view details and buying notes; follow safe provider links.
- No owner controls, owner-only data or write authority in the recipient response.
- Keep the collection readable when no wishes exist, a link has expired/revoked, an image is absent or a provider is unreachable.
- Do not expose the collection at an unauthenticated public API or embed it in static assets as a shortcut.

## Five-line visual brief

1. Job: help a partner understand what would make a good gift, with very little effort.
2. Archetype: small editorial collection, intimate and useful, with a compact owner editor.
3. Hierarchy: wish title and personal reason first; illustration, price/cadence and provider support the choice.
4. Voice: true white, near-black typography, fine neutral rules, one violet accent, disciplined spacing, generous but useful type scale.
5. Behaviour: quick add/edit, stable identity from card to detail, clear saving feedback, restrained 150–200ms transitions and reduced-motion support.

### References actually inspected

Read-only source: blackmath88/foldkit-ui-agent, default branch, inspected 2026-12-03:
- DESIGN.md blob 8b0b702a497da1966f5f7826c5073283a5ac314d.
- docs/DESIGN-TASTE-01.md blob 4ee70cce841f9a1d8615f34d11377abf98f2ae15.
- docs/EFFECT-UI-ARCHITECTURE.md blob d7b862b6bc59d88e3777d2ff4bbac0e2b2af11ab.
- src/themes/identities.css blob 704e8b2134bb80e26193c961ae11828b3a6a32ba.
- README.md and package.json.

These are source/text observations, not a claim that the running studio was visually inspected.

Use Quiet Desktop's clarity and TAKT Everyday's gentle violet as the starting point, with the owner's Brass Hands-inspired preference for strong type, contrast and composition. Maintain recognisable wish identity between card, detail and editor. Do not reproduce the studio's workspace rails or inspector shell.

Suggested starting tokens: canvas #ffffff, surface #f7f7fa, ink #252832, muted #545b68, line #dddee8, accent #5146bf, accent-ink #483caa, active #e8e6fc. Check rendered contrast, including disabled and focus states. One theme is sufficient.

No NASA styling, mission control, telemetry, faux technical labels, green terminal, generic beige texture, giant marketing hero, animated buttons or decorative dashboards. A small original line illustration for each category can supply personality. Prefer local original SVG placeholders to scraped or remotely tracked merchant imagery. Do not copy private-repository source into this public repository without establishing its licence/reuse permission; independently implement the visual principles.

## Seed wishes

These are owner-provided examples, not independently verified current offers. Make records editable and retain that distinction.

| Wish | Category | Price | Provider and buying note |
| --- | --- | --- | --- |
| GDS.FM Espressotässli | Sachen | Unknown; leave blank | https://gds.fm/news/die-espressotassli-sind-da — supplied product-news URL; price and availability unverified. |
| Cloudflare-Abo | Digitales | USD 5 / Monat, owner estimate | Exact product/plan and current price unverified. Do not label it Pro or imply it is a transferable gift product. Buying note: Beitrag zu meinen Hosting-Kosten; Plan und Dauer noch klären. No invented checkout URL. |
| B.YOGA Basel Gutschein | Erlebnisse | CHF 270, reference amount from owner cart | Reference product: B YOGA, INDIGO 10-Class Pack. The class pack is not verified as a gift card. Buying note: Am liebsten ein Gutschein für das 10er-Abo; Einlösbarkeit bitte mit B.YOGA klären. |

Draft personal notes (editable suggestions, not quotations): espresso: Für einen guten Espresso und ein bisschen GDS im Alltag. Digital: Für meine kleinen Apps und Experimente im Netz. Yoga: Zeit für Bewegung, Ruhe und einen freien Kopf.

The owner supplied B.YOGA's Mindbody site ID 6743. The pasted cart URLs lack a reliable studio selector and may depend on session state. Store no cart/session/account URL, shopping-cart contents, staff sign-in link or checkout agreement. Find a verified public studio/gift-card destination before showing a buying CTA; if unavailable, show provider name and practical instructions instead. Do not purchase anything or accept merchant terms. Merchant images have not been licensed or fetched for reuse. GDS source lookup was inaccessible during briefing.

## Effect and Foldkit architecture

The existing wishlist repository is already scaffolded from effect-foldkit-alchemy-template. Do not regenerate it or overwrite its history.

Observed package pins: effect and @effect/platform-browser 4.1.4; foldkit and @foldkit/ui 0.170.0; @foldkit/vite-plugin 0.29.0; alchemy and @alchemy.run/cloudflare 2.0.0-beta.87. Existing lockfile and installed types are authoritative. Verify compatibility before adding platform packages; no speculative upgrades.

- Foldkit is the only UI runtime. Schema-backed Model, factual Messages, pure update/view, Commands/Subscriptions/Resources for effects. Use headless controls for dialog/focus/keyboard behaviour.
- Effect Schema at HTTP, configuration and persistence boundaries. Domain types for Wish, category, priority, money and cadence. Money stored in integer minor units with explicit currency; unknown price remains unknown.
- Typed Effect services and Layers for WishRepository, authorization, sharing and browser clipboard/network adapters. Wrap platform APIs at actual I/O boundaries; keep pure transformations simple.
- Thin Cloudflare Worker + D1 persistence is the proposed deployable shape. Use version-compatible Effect HTTP facilities where supported, with a small Worker adapter. Do not start a separate Node backend.
- Keep adapters swappable for local memory/SQLite tests. No fake cloud calls in local mode. Local mode must still demonstrate persistence across reload and two independent clients.
- Optional Alchemy declares only resources actually used. Review D1 local support before running infra:dev, because it may contact cloud services.
- Disable public Foldkit DevTools/MCP relays. No runtime LLM, paid inference, URL extraction or package sprawl.

Suggested modules, adapt to existing conventions: domain, services, server, app, ui. These are useful seams, not instructions to create a framework.

### Sharing and identity

Default proposal: one authenticated owner; revocable unlisted read-only sharing. A share link is a bearer capability: anyone receiving it can read the collection. Say so briefly in the share panel.

Use the existing trusted owner authentication if a suitable deployment setup exists; inspect it rather than inventing an integration. Proposed Cloudflare option: Access protects all owner routes and write APIs; Worker validates the Access assertion signature, issuer, audience, expiry and configured owner identity, not a bare email header. Cover default workers.dev/origin paths as well as the custom domain. Missing auth configuration fails closed in remote mode. Local synthetic auth must be visibly local and impossible to enable remotely by accident.

Share tokens are high-entropy random values, hashed at rest, generated/rotated/revoked by the authenticated owner. Separate read DTOs and owner DTOs. Never commit tokens or log them in application logs. Configure infrastructure log redaction where possible; document remaining provider URL-log exposure. Use no-referrer and no-store on share responses, no third-party scripts/assets and no indexing. These controls supplement token authorization; robots/noindex is not access control. Rotation invalidates the old link.

Writes enforce authorization server-side. Use same-origin protections for cookie-backed auth, validate Origin/CSRF as appropriate, and avoid permissive CORS. Validate outgoing URLs as http/https and reject credentials/session URLs. Render notes as text. No server-side URL fetching in v1, avoiding an unnecessary SSRF surface. External links use safe new-tab relations and no referrer.

If auth cannot be configured locally, finish the UI, storage, synthetic auth tests and deployment files; report the exact missing configuration. Do not publish a writeable demo or replace security with hidden buttons.

## A morning's build

These are suggested time budgets, not a reason to stop unfinished authorised work.

1. 0–25 minutes: inspect repo/rules/types; write five-line visual intent and short architecture decision; run starter checks; render three realistic wishes.
2. 25–90: complete one owner add -> schema validation -> durable save -> independent recipient view slice.
3. 90–155: editing/archive/restore, sharing lifecycle, all three content types, mobile layout and error states.
4. 155–210: browser and boundary checks, one focused visual correction pass, evidence, branch/PR and deployment-ready handoff.

Finish with something useful to open, not only a concept. No wishlist feature factory. Defer multi-user accounts, reservations/spoiler logic, scraping, AI enrichments, notifications, payments, PWA/offline sync, analytics and generic reusable packages.

## Acceptance evidence

- Add a synthetic wish as owner, reload, then see it in an independent recipient browser context against the same backing service.
- Edit price/note; archive/restore; exercise failure without losing the form.
- Recipient/direct unauthenticated write calls fail. Invalid/revoked share links fail; share responses omit owner-only fields. Test forged email headers and missing/invalid Access JWTs if Access is selected.
- Reject javascript/data/credential URLs. Render markup-like notes as text. No metadata fetch occurs.
- Existing typecheck, lint, test, build and infra-guard checks pass. Add focused tests for domain validation, authorization, persistence and the actual shared workflow.
- Inspect actual UI at 390px and 1440px, plus 320px for clipping; keyboard, focus restoration, reduced motion and clipboard failure.
- Record commands, results and real screenshots in the established handoff. Label unavailable checks as unverified.
- Open a feature PR with problem, resulting workflow, validation and remaining deployment configuration. Do not merge automatically.

## Deployment handoff

A live recipient link is the product goal, but this brief does not select a Cloudflare account/domain, authorize a new paid plan or provision resources. Existing AGENTS.md and deployment guards require explicit deployment scope. Complete implementation and verification first, then present the exact target, resources, estimated incremental cost and commands for the final deployment decision. Do not invent a live URL or send messages to the owner's partner. USD 5/month above is wishlist content, not infrastructure spending permission.
