// Stores for feature tests. They run under DSQL's rules, and on Postgres when
// `ZOLVERY_TEST_DB` asks for it.
import { afterAll } from 'vitest';
import { type PostgresOptions, postgresAdapter } from './postgres';
import { sqliteAdapter } from './sqlite';
import { createStore, type Store, type StoreOptions } from './store';
import { remote, remoteOptions } from './testing';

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

/** A store for one test. The same `file` reaches the same data again. */
export async function testStore(file = ':memory:', o: StoreOptions = {}): Promise<Store> {
  const options = { portable: true, conflicts: true, ...o };
  if (remote() !== 'postgres') return createStore(sqliteAdapter(file, { limits: true }), options);
  const lasting = file !== ':memory:';
  const where = kept.get(file) ?? (await remoteOptions());
  if (lasting) kept.set(file, where);
  const a = postgresAdapter({ ...where, connections: 2 });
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
