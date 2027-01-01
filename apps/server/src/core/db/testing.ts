// Databases for the adapter suite and for tests of code built on the adapters.
import { randomBytes } from 'node:crypto';
import { type Feature, order } from '../app';
import { dbConfig } from './dsql';
import { type PostgresAdapter, type PostgresOptions, postgresAdapter } from './postgres';
import type { Scope } from './schema';
import { sqliteAdapter } from './sqlite';
import { type Adapter, createStore, retrying, type Store, type StoreOptions } from './store';

/** Every feature, in the order the server sets them up. */
export function allFeatures(): Feature[] {
  const found = import.meta.glob<{ default: Feature }>('../../*/index.ts', { eager: true });
  return order(Object.values(found).map((m) => m.default));
}

/** Every feature's migrations, in the order the server applies them. */
export async function featureScopes(): Promise<Scope[]> {
  return allFeatures()
    .filter((f) => f.migrations?.length)
    .map((f) => ({ scope: f.name, steps: f.migrations! }));
}

export interface Backend {
  name: 'sqlite' | 'postgres' | 'dsql';
  /** An adapter on the same, initially empty, database each time. */
  adapter(o?: Pick<PostgresOptions, 'migrations'>): Adapter;
  store(o?: StoreOptions): Store;
  /** Removes everything. */
  drop(): Promise<void>;
}

export const remote = () =>
  process.env.ZOLVERY_TEST_DB === 'dsql'
    ? 'dsql'
    : process.env.ZOLVERY_TEST_DB === 'postgres'
      ? 'postgres'
      : null;

/** Where tests of a remote database connect. `slot` picks one of a few spare schemas. */
export async function remoteOptions(slot = 0): Promise<PostgresOptions> {
  if (remote() === 'dsql') {
    const c = dbConfig({ ...process.env, ZOLVERY_DB: 'dsql' });
    if (c.kind !== 'dsql' || !/^test_[a-z0-9_]+$/.test(c.schema))
      throw new Error('ZOLVERY_DSQL_SCHEMA must begin with test_ for tests');
    if (slot > 3) throw new Error('Too few spare test schemas');
    const spare = ['test_1', 'test_2', 'test_3', 'test_4'].filter((s) => s !== c.schema);
    const schema = slot ? spare[slot - 1] : c.schema;
    return { flavor: 'dsql', schema, dsql: { ...c, schema } };
  }
  const url = process.env.ZOLVERY_TEST_POSTGRES;
  if (!url) throw new Error('Set ZOLVERY_TEST_POSTGRES to a postgres:// URL');
  const schema = `test_${randomBytes(6).toString('hex')}`;
  const admin = postgresAdapter({ flavor: 'postgres', schema: 'public', url, connections: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`, [], false);
  await admin.close();
  return { flavor: 'postgres', schema, url };
}

/** Drops every table in a test schema. */
export async function emptySchema(a: PostgresAdapter) {
  if (!a.schema.startsWith('test_')) throw new Error(`${a.schema} isn't a test schema`);
  const { rows } = await retrying(() =>
    a.query(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'",
      [a.schema],
      true,
    ),
  );
  for (const r of rows)
    await retrying(() => a.query(`DROP TABLE IF EXISTS ${r.name} CASCADE`, [], false));
}

export async function remoteBackend(slot = 0): Promise<Backend> {
  const o = await remoteOptions(slot);
  const open: Adapter[] = [];
  const adapter: Backend['adapter'] = (x) => {
    const a = postgresAdapter({ ...o, ...x });
    open.push(a);
    return a;
  };
  const clear = async () => {
    const a = postgresAdapter({ ...o, connections: 1 });
    try {
      await emptySchema(a);
      if (o.flavor === 'postgres') await a.query(`DROP SCHEMA ${o.schema} CASCADE`, [], false);
    } finally {
      await a.close();
    }
  };
  if (o.flavor === 'dsql') await clear();
  return {
    name: o.flavor,
    adapter,
    store: (x) => createStore(adapter(), x),
    async drop() {
      await Promise.all(open.map((a) => a.close()));
      await clear();
    },
  };
}

export function sqliteBackend(file: string): Backend {
  const open = new Set<Adapter>();
  const adapter = () => {
    const a = sqliteAdapter(file, { limits: true });
    const close = a.close;
    a.close = async () => {
      if (open.delete(a)) await close();
    };
    open.add(a);
    return a;
  };
  return {
    name: 'sqlite',
    adapter,
    store: (o) => createStore(adapter(), { portable: true, ...o }),
    drop: async () => {
      await Promise.all([...open].map((a) => a.close()));
    },
  };
}
