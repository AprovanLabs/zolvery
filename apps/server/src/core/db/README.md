# Database

The async store behind `app.store` and the adapters under it. Features import it from `core/store.ts`. See [decision 0088](../../../../../docs/decisions/0088-async-store.md) and [the rules every feature follows](../../../../../docs/decisions/2026-12-31-remote-storage-enforced.md).

| File                      | Holds                                                                   |
| ------------------------- | ----------------------------------------------------------------------- |
| `store.ts`                | `Store`, the engine over any `Adapter`, `insertRows`, `inBatches`       |
| `sqlite.ts`               | The SQLite adapter                                                      |
| `postgres.ts`             | The Postgres adapter, in a `dsql` flavor and a plain one for tests      |
| `schema.ts`, `migrate.ts` | Deriving the Postgres schema from SQLite migrations and applying it     |
| `sql.ts`                  | Placeholders, list parameters, and the portability check                |
| `dsql.ts`                 | Settings and connection tokens for Aurora DSQL, signed in `core/aws.ts` |
| `baseline.ts`             | Migration steps from before DSQL, frozen                                |
| `suite.ts`, `testing.ts`  | Tests every adapter passes                                              |
| `teststore.ts`            | The store under `testServer()`                                          |

## Using the store

- `tx` joins the transaction of the async call chain it runs in. One transaction runs at a time in a process. Don't await work inside a transaction that was started outside it and needs the database.
- A transaction body can run more than once. Put changes to memory, timers, and listeners in `afterCommit`.
- Don't catch database errors inside a transaction.
- Call `guard(key)` in transactions that read a total and then insert, so overlapping ones conflict.
- `IN (?)` and `NOT IN (?)` take an array.
- `insertRows` writes many rows in few statements. `inBatches` repeats a bounded write, each batch in its own transaction, until the callback reports fewer rows than its limit. Return the number of rows handled.
- `StoreError.kind` is `conflict`, `limit`, `unavailable`, `unknown`, or `constraint`. Limits are in `BUDGET.db`. A route that fails with `conflict` or `unavailable` answers 503.
- Other requests run between two awaited calls. Read and write together inside one `tx`, or use `serializer()` from `core/shared.ts`.
- `core/shared.ts` also has `listeners()` for telling other features and `cache()` for bounded memory. `lookups()` builds on that cache for values read from the store: call `drop(key)` in the transaction that changes one. `core/seq.ts` has async forms of the array methods, which run one callback at a time.
- `Players.onDelete` takes a `drain` for rows too many for one transaction.

## Portable SQL

Write SQL that SQLite and Postgres both accept.

| Avoid                                        | Write                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| `INSERT OR IGNORE`                           | `ON CONFLICT DO NOTHING`                                                        |
| `INSERT OR REPLACE`, `ON CONFLICT DO UPDATE` | `ON CONFLICT (key) DO UPDATE SET c = excluded.c`, with `table.c` for old values |
| `UPDATE OR IGNORE`                           | `UPDATE ... WHERE NOT EXISTS (...)`                                             |
| `rowid`                                      | The primary key or a sequence column                                            |
| `last_insert_rowid()`                        | `RETURNING id`                                                                  |
| `json_each(?)`                               | `IN (?)` with an array                                                          |
| `json_extract`, `json_set`                   | A column, or edit JSON in code                                                  |
| `LIMIT -1`                                   | A large limit or `row_number()`                                                 |
| `?1`                                         | Repeated parameters                                                             |
| `max(a, b)`                                  | `CASE WHEN`                                                                     |
| `a IS NOT ?`                                 | `a IS DISTINCT FROM ?`                                                          |
| `? IS NULL OR ...`, `OR ?`, `CASE WHEN ?`    | Build the clause in code                                                        |
| Comparisons as values                        | `CASE WHEN ... THEN 1 ELSE 0 END`                                               |
| `GLOB 'x*'`                                  | `substr(c, 1, n) = 'x'`                                                         |
| `AS lastAt`                                  | A lowercase alias                                                               |
| `INSERT INTO t VALUES`                       | Name the columns                                                                |
| `ORDER BY nullable`                          | Add `NULLS FIRST` or `NULLS LAST`                                               |

`LIKE` is case-sensitive in Postgres, integer columns refuse fractions, and columns beside `GROUP BY` must be grouped or aggregated. `testServer()` enforces this check and DSQL's limits in every test, runs every transaction twice, and moves to Postgres under `pnpm test:pg`. Tests that open their own store call `testStore()` from `teststore.ts` to get the same. Only tests of upgrading an old SQLite file call `openStore()`. `testServer(features, { db: { onQuery } })` counts statements.

## Migrations

Append SQLite steps as before. A new Postgres database gets the final schema in one go. Later steps are derived one at a time when they add or drop tables, indexes, or columns, or insert literal rows.

DSQL builds each index in the background, which takes tens of seconds. Code that migrates every feature calls `migrateAll(adapter, scopes)` from `migrate.ts`. It starts the index builds and constraint checks of all features as it goes and waits for them once at the end. A statement waits early only when it touches a table with a build under way, or when it is a hand-written statement of another form. A feature stays recorded as unfinished until its builds end, so a rerun checks them.

A step that changes rows gives its DSQL form, which runs after the derived changes:

```ts
{
  sql: "UPDATE t SET v = '' WHERE v IS NULL",
  dsql: [{ batch: "UPDATE t SET v = '' WHERE id IN (SELECT id FROM t WHERE v IS NULL LIMIT ?)" }],
}
```

A `batch` statement takes one limit and repeats until it changes nothing. Statements may run twice after an interruption. To rebuild or rename a table, set `whole: true` and list every statement in `dsql`. Write `CREATE INDEX` without `ASYNC`. Steps counted in `BASELINE` in `baseline.ts` predate DSQL and are exempt. Those counts are frozen, because a live database applies later steps one at a time.

Give every table a primary key, use at most 8 columns in a key, and keep indexed text under 1 KiB. Columns that readers of backups rely on are pinned in `db.test.ts`.

## Tests

- `pnpm test` runs the suite on SQLite. `statements.test.ts` loads every feature and counts statements: at most 5 for a move, 12 for a finish, and 10 for `/api/games` and `/api/today` however many games there are.
- `ZOLVERY_TEST_POSTGRES=postgres://user:pass@localhost:5432/postgres pnpm test:pg` runs it and every server test on Postgres 16. `pnpm ci:local` and the nightly CI run include it.
- `pnpm test:dsql` runs it on Aurora DSQL with `ZOLVERY_DSQL_ENDPOINT`, `ZOLVERY_DSQL_USER`, `ZOLVERY_DSQL_SCHEMA`, and AWS credentials. The schema must exist and begin with `test_`. Its tables are dropped before and after. The server with every feature then runs on the schema built there.

## Operations

- `copy.ts` copies every table between a SQLite file and a remote database. `stageSqlite()` migrates a file and checks it against DSQL's limits, `copyInto()` replaces the remote rows in batches and compares checksums, and `copyOut()` writes a new file from one read-only transaction. An unfinished copy leaves slot `-1` in `store_guards`. With `rebuild`, a schema ahead of this build is dropped first, and slot `-2` marks a drop under way.
- `remote.ts` reads where data lives (`placementOf()`), enforces the `storage.json` guards, and opens the store and journal for the server with `openData()`. `scopesOf()` takes features in `order()`.
- With S3, `openData()` attaches a mirror to every journal opened in that folder. Record changes with `await journal.record(...)` before committing. `set()` refuses to write to a mirrored journal.
- `deploy/backup.ts` builds remote backup, restore, and migration on these. `main.ts` reads `placementOf()` and `createApp()` opens it unless given a `store`.
- `ops/` tests all of this. `pnpm test` uses a stand-in, `pnpm test:pg` and `pnpm test:dsql` a real database, and `pnpm test:storage` runs only these tests on DSQL and S3.
