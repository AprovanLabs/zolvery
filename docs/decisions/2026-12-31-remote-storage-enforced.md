# Remote storage is on and its rules bind every feature

- **Status**: accepted. Completes [0088](0088-async-store.md) and [0100](0100-one-archive-for-every-storage.md).
- **Date**: 2026-12-31

## Context

Features moved to portable SQL one group at a time. Until all had moved, tests exempted the rest and a switch kept remote storage off in the server and in `zolvery-backup`. Hosts read a working `zolvery-backup migrate` as a sign that a release can move its data to Aurora DSQL and S3.

## Decision

- Every server test enforces portable SQL and DSQL's transaction limits and runs each transaction twice. No feature is exempt. The switch and the list of exemptions are gone.
- `pnpm test:pg` runs every server test on Postgres, and CI runs it unconditionally on every pull request and on `main`.
- The migration steps that predate DSQL are frozen in `BASELINE`, and a test pins them. A later step that rewrites rows or rebuilds a table gives its `dsql` form.
- A test loads every feature and counts statements. A move takes at most 5, a finish at most 12, and `/api/games` and `/api/today` at most 10 each, the same however many games there are. `pnpm test:dsql` runs the same test on the schema it builds.
- `ZOLVERY_DB` and `ZOLVERY_STORAGE` choose where data lives. SQLite and local files stay the default.

## Alternatives

- Leaving the switch in place, turned on: a second path that nothing uses.
- Checking portability in the running server: tests already catch it, and a miss would fail a request on a working SQLite server.

## Consequences

- A change that works only on SQLite fails before it merges.
- `zolvery-backup migrate` must never exit 2, which hosts read as a release without remote storage.
- A new listener on finished matches or a new read behind the catalog has to fit the statement limits.
