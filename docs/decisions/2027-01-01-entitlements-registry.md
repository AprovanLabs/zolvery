# One registry of entitlements, served by one endpoint

- **Status**: accepted. Supersedes the shape of the config and how clients get it in [What paid plans include is remote config](2027-01-01-configurable-plans.md). The rest of that record stands.
- **Date**: 2027-01-01

## Context

More of Zolvery may come to differ by plan: voice commands, matched games, saved games, AI credits. Each gate had its own list in code, its own copy on the plans page, and its own offer in the place it applied. Clients pieced together what a player had from the session, `/api/billing`, and a route for the daily count.

## Decision

Everything a plan gives is an entry in `ENTITLEMENTS` in `packages/kit/src/platform/entitlements.ts`: a boolean feature or a numeric allowance, with its defaults, bounds, and wording. [Billing](../../apps/server/src/billing/README.md#entitlements) describes it.

- `zolvery-plans` bundles entries per tier under `tiers.<plan>.grants`. The server still reads it from PostHog.
- `GET /api/entitlements` is the single source for clients. It resolves the caller's grants, usage, and upgrades and lists every tier. The session carries only `plan`.
- A refusal names its entitlement, so shared error UI can offer more without help from each feature.
- One `upgrade` slot draws every offer and meter, in words derived from the registry and the settings in force. Settings can quiet or reword each offer.
- New entries keep today's behavior by default and apply only in `where`.

## Alternatives

- Clients reading PostHog directly: the server must enforce limits anyway, and two readers can disagree. Usage and purchase state live on the server.
- Keeping separate lists of features and limits: the archive and AI credits each needed one of both.
- Sending all of it in the session: usage costs queries that most session reads don't need.

## Consequences

- A client with billing on makes one more request when it loads the session.
- A new gate is a registry entry, an enforcement check, and at most a slot in the UI.
- Renaming an entry resets that day's count for it.
