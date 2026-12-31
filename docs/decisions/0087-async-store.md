# 0087. An async store over SQLite and Aurora DSQL

- **Status**: accepted
- **Date**: 2026-12-31

## Context

The server reaches SQLite through a synchronous store. Hosting the live database on Aurora DSQL needs async calls, retries after conflicts, and transactions of at most 3,000 rows. Self-hosted servers keep SQLite.

## Decision

`app.store` remains the one way into the database. Its calls become async and run over an adapter for SQLite or for Postgres, of which DSQL is one flavor. Features write one subset of SQL with `?` placeholders.

Transactions follow the async call chain, so a call into another feature joins the caller's transaction. One transaction runs at a time in each process. Effects outside the database wait for the commit.

The SQLite migrations stay the only schema. The DSQL schema is derived from them, and only steps that rewrite rows need a second form. Backups keep holding a SQLite file whichever database is live.

DSQL takes tens of seconds to build each index in the background. Migrating all features at once starts their index builds together and waits once. The schema can also be built in an empty cluster before the server stops for cutover, since a restore reuses it.

The code lands beside the synchronous store first. Callers move in one change, and features then port their SQL one by one.

## Alternatives

- A repository interface per feature over a key-value store: a rewrite of every query.
- A hand-written second schema: two definitions of every table to keep equal.
- Converting features one at a time on a long-lived branch: features call each other, so none could be tested alone.

## Consequences

- SQL is limited to what both databases accept, and bulk writes run in batches.
- Transaction bodies must be safe to run again.
- One server at a time still owns the data.
