# Remembered sessions and plans

- **Status**: accepted. Extends [0088](0088-async-store.md).
- **Date**: 2026-12-31

## Context

Every request identifies its player and that player's plan. On a remote database each of those reads is a round trip. One server process owns the data, so memory can answer them.

## Decision

`lookups()` in `apps/server/src/core/shared.ts` remembers a bounded number of values read from the store. Accounts use it for sessions and players, and billing for grants and live subscriptions.

The code that changes a value calls `drop(key)` inside its transaction. The key then stays out of memory until the commit, so neither a read under way nor the moment between the commit and its callbacks can leave an old value behind. When a commit's outcome is unknown, the hold ends by itself after twice the query timeout. Reads inside a transaction go to the database. Expiry is checked on each read.

## Alternatives

- Forgetting only after the commit: a request could still see a revoked session, and forever after a commit with an unknown outcome.
- Writing new values into memory after the commit: needs every write path to produce the full row.

## Consequences

- Each remembered table has one writer. Tests that write rows directly use `rewrite()` from `auth/testing.ts`.
- A second server process would need another way to invalidate.
