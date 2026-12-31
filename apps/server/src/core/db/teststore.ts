// Stores for feature tests. Tests in folders no longer in `PENDING` run under DSQL's
// rules, and on Postgres when `ZOLVERY_TEST_DB` asks for it.
import { afterAll, expect } from 'vitest';
import { PENDING } from './pending';
import { type PostgresOptions, postgresAdapter } from './postgres';
import { bare } from './sql';
import { openSqliteStore, sqliteAdapter } from './sqlite';
import { type Adapter, createStore, type Store, type StoreOptions, stepSql } from './store';
import { remote, remoteOptions } from './testing';

const CREATED = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)/gi;
const NAMED = /\b(?:FROM|JOIN|INTO|UPDATE(?:\s+OR\s+\w+)?)\s+"?(\w+)/gi;

/** Whether the test file now running belongs to a folder whose SQL is ported. */
function strict(): boolean {
  const folder = /apps\/server\/src\/([^/]+)\//.exec(expect.getState().testPath ?? '')?.[1];
  return !!folder && !PENDING.includes(folder);
}

/** Exempts statements on tables of scopes still pending, which a ported feature may load. */
function exemptions(pending: readonly string[]) {
  const tables = new Set<string>();
  return {
    exempt: (sql: string) =>
      tables.size > 0 && [...bare(sql).matchAll(NAMED)].some((m) => tables.has(m[1])),
    around(a: Adapter): Adapter {
      return {
        ...a,
        migrate(scope, steps) {
          if (pending.includes(scope))
            for (const s of steps) for (const m of stepSql(s).matchAll(CREATED)) tables.add(m[1]);
          return a.migrate(scope, steps);
        },
      };
    },
  };
}

const kept = new Map<string, PostgresOptions>();
const dropSchema = async (o: PostgresOptions) => {
  const admin = postgresAdapter({ ...o, schema: 'public', connections: 1 });
  try {
    await admin.query(`DROP SCHEMA IF EXISTS ${o.schema} CASCADE`, [], false);
  } finally {
    await admin.close();
  }
};
if (remote() === 'postgres')
  afterAll(async () => {
    for (const o of kept.values()) await dropSchema(o);
    kept.clear();
  });

/**
 * A store for one test. The same `file` reaches the same data again. `pending`
 * replaces the list of exempt scopes.
 */
export async function testStore(
  file = ':memory:',
  o: StoreOptions & { strict?: boolean; pending?: readonly string[] } = {},
): Promise<Store> {
  const { strict: on = strict(), pending = PENDING, ...more } = o;
  if (!on) return openSqliteStore(file, more);
  const { exempt, around } = exemptions(pending);
  const options = { portable: true, conflicts: true, exempt, ...more };
  if (remote() !== 'postgres')
    return createStore(around(sqliteAdapter(file, { limits: true, exempt })), options);
  const lasting = file !== ':memory:';
  const where = kept.get(file) ?? (await remoteOptions());
  if (lasting) kept.set(file, where);
  const a = around(postgresAdapter({ ...where, connections: 2 }));
  return createStore(
    {
      ...a,
      async close() {
        await a.close();
        if (!lasting) await dropSchema(where);
      },
    },
    options,
  );
}
