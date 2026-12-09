# Decisions

## D-001 — Minimal Effect/Foldkit/Alchemy experiment

- Status: **chosen for the starter experiment**, not an endorsement for every web project.
- Context: We want a real starting point to evaluate an Effect-native UI and Infrastructure-as-Effects without adopting a large application architecture.
- Choice: Foldkit's official SPA counter scaffold; Effect as its runtime; only a `Cloudflare.Website.Foldkit` resource in Alchemy; no API/database/auth/cloud deployment by default.
- Alternatives considered: conventional TanStack Start app; NolanGC's starter; RAT Stack; directly adapting Hazel Chat. Those remain reference options rather than imported dependencies.
- Consequences: small runnable code and straightforward tests; still subject to Effect/Foldkit/Alchemy version compatibility, and not a demonstration of persistence or IAM.
- Revisit when: an accepted Blackboard vertical slice needs persistence, collaboration or a real backend.

## D-002 — Public wishlist with repository JSON (issue #3, 2026-12-09)

Accepted product scope: public root and authenticated owner, wishlist naming, preserve Effect/Foldkit and visual design. Implemented on the integration branch: atomic local JSON and SHA-conditional GitHub Contents storage, explicit versioned schema and public fields. Removed the unused starter app, Alchemy deployment and database stack. Native forms and original CSS remain. Uploads omitted until metadata-safe handling is justified.

Release choice: separate data-only `wishlist-data` branch, no automatic deployment pipeline, fresh reads with bounded upstream backoff. Dedicated repository-scoped fine-grained token is proposed for initial commissioning; owner/account/credential approval and live deployment remain pending. Empty bootstrap avoids publishing unapproved personal seeds.
