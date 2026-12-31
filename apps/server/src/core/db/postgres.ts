import { createHash } from 'node:crypto';
import type { Client, ClientConfig, QueryResult } from 'pg';
import { BUDGET } from '../config';
import { type DsqlConfig, dsqlToken } from './dsql';
import { StoreError } from './errors';
import { Migrator, type Pending, pending, progress, type Runner, verify } from './migrate';
import type { Flavor, Scope } from './schema';
import { bind, clean, ident, isRead, type Value } from './sql';
import { type Adapter, createStore, type Result, retrying, type StoreOptions } from './store';

/** Guard keys share this many rows, so the table stays small. */
const GUARD_SLOTS = 1024;

/** Where an error struck: `commit` means the statement may have taken effect. */
export type Phase = 'connect' | 'statement' | 'commit';

export function classify(e: unknown, phase: Phase): unknown {
  if (e instanceof StoreError) return e;
  const { code, message = String(e), severity } = e as Error & { code?: string; severity?: string };
  const lost = () => new StoreError(phase === 'commit' ? 'unknown' : 'unavailable', message, e);
  // Only the server sends a severity. Anything else is a broken connection.
  if (!severity || !code) return lost();
  if (code === '40001' || code === '40P01') return new StoreError('conflict', message, e);
  if (code === 'XX000' && /unavailable/i.test(message)) return lost();
  if (code.startsWith('08') || code === '53300' || code === '53400' || code.startsWith('57P'))
    return lost();
  if (code.startsWith('54') || code === '53200') return new StoreError('limit', message, e);
  if (code.startsWith('23')) return new StoreError('constraint', message, e);
  return e;
}

const toNumber = (v: string) => Number(v);
const toFlag = (v: string) => (v === 't' ? 1 : 0);

interface Conn {
  client: Client;
  born: number;
  dead: boolean;
  idle?: NodeJS.Timeout;
}

/** A small pool. Connections are replaced before DSQL would end them. */
class Pool {
  private idle: Conn[] = [];
  private waiting: { go: (c: Conn | null) => void }[] = [];
  private count = 0;
  private closed = false;
  constructor(
    private config: () => ClientConfig,
    private schema: string,
    private max: number,
  ) {}

  private async open(): Promise<Conn> {
    const { default: pg } = await import('pg');
    const client = new pg.Client({
      ...this.config(),
      connectionTimeoutMillis: BUDGET.db.connectMs,
      query_timeout: BUDGET.db.queryMs,
      keepAlive: true,
      types: {
        getTypeParser: ((oid: number, format?: 'text') =>
          oid === 20 || oid === 1700
            ? toNumber
            : oid === 16
              ? toFlag
              : pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser,
      },
    });
    const c: Conn = { client, born: Date.now(), dead: false };
    client.on('error', () => {
      c.dead = true;
    });
    client.on('end', () => {
      c.dead = true;
    });
    try {
      await client.connect();
      await client.query(`SET search_path TO ${this.schema}`);
    } catch (e) {
      client.end().catch(() => {});
      throw classify(e, 'connect');
    }
    return c;
  }

  async take(): Promise<Conn> {
    for (;;) {
      if (this.closed) throw new Error('The store is closed');
      const c = this.idle.pop();
      if (c) {
        clearTimeout(c.idle);
        if (!c.dead && Date.now() - c.born < BUDGET.db.connectionLifeMs) return c;
        this.drop(c);
        continue;
      }
      if (this.count < this.max) {
        this.count++;
        try {
          return await this.open();
        } catch (e) {
          this.count--;
          this.waiting.shift()?.go(null);
          throw e;
        }
      }
      if (this.waiting.length >= BUDGET.db.waiting)
        throw new StoreError('unavailable', 'Too many callers wait for the database');
      const got = await new Promise<Conn | null>((go, reject) => {
        const w = {
          go: (c: Conn | null) => {
            clearTimeout(timer);
            go(c);
          },
        };
        const timer = setTimeout(() => {
          this.waiting.splice(this.waiting.indexOf(w), 1);
          reject(new StoreError('unavailable', 'No database connection came free'));
        }, BUDGET.db.queueMs);
        this.waiting.push(w);
      });
      if (got) return got;
    }
  }

  private drop(c: Conn) {
    c.dead = true;
    this.count--;
    c.client.end().catch(() => {});
    this.waiting.shift()?.go(null);
  }

  give(c: Conn) {
    if (c.dead || this.closed || Date.now() - c.born >= BUDGET.db.connectionLifeMs)
      return this.drop(c);
    const w = this.waiting.shift();
    if (w) return w.go(c);
    c.idle = setTimeout(() => {
      this.idle.splice(this.idle.indexOf(c), 1);
      this.drop(c);
    }, BUDGET.db.idleMs).unref();
    this.idle.push(c);
  }

  async close() {
    this.closed = true;
    for (const w of this.waiting.splice(0)) w.go(null);
    await Promise.all(
      this.idle.splice(0).map((c) => {
        clearTimeout(c.idle);
        return c.client.end().catch(() => {});
      }),
    );
  }
}

export interface PostgresOptions {
  flavor: Flavor;
  schema: string;
  /** `postgres://...` for the plain flavor. */
  url?: string;
  dsql?: DsqlConfig;
  /** `verify` only checks that every step is applied. */
  migrations?: 'apply' | 'verify';
  connections?: number;
}

export interface PostgresAdapter extends Adapter {
  readonly flavor: Flavor;
  readonly schema: string;
  /** Scopes not at the given steps. Changes nothing. */
  pending(scopes: readonly Scope[]): Promise<Pending[]>;
  /** False when nothing was ever migrated here. */
  initialized(): Promise<boolean>;
}

export function postgresAdapter(o: PostgresOptions): PostgresAdapter {
  const schema = ident(o.schema);
  const dsql = o.dsql;
  const pool = new Pool(
    () =>
      dsql
        ? {
            host: dsql.endpoint,
            port: 5432,
            database: 'postgres',
            user: dsql.user,
            password: dsqlToken(dsql),
            ssl: { rejectUnauthorized: true, servername: dsql.endpoint },
          }
        : { connectionString: o.url },
    schema,
    o.connections ?? BUDGET.db.connections,
  );

  const numbered = new Map<string, string>();
  const send = async (c: Conn, sql: string, params: Value[], phase: Phase) => {
    let text = numbered.get(sql);
    if (text === undefined) {
      text = bind(sql, params, true).sql;
      if (numbered.size >= BUDGET.db.statements) numbered.clear();
      numbered.set(sql, text);
    }
    const values = params.map((v) => (typeof v === 'string' ? clean(v) : v));
    try {
      return (await c.client.query(text, values.length ? values : undefined)) as QueryResult;
    } catch (e) {
      if (
        !(e as { severity?: string }).severity ||
        (e as { severity?: string }).severity === 'FATAL'
      )
        c.dead = true;
      throw classify(e, phase);
    }
  };
  const result = (r: QueryResult): Result => ({
    rows: r.rows ?? [],
    changes: r.command === 'SELECT' ? 0 : (r.rowCount ?? 0),
  });

  const query = async (sql: string, params: Value[]) => {
    const c = await pool.take();
    try {
      return result(await send(c, sql, params, isRead(sql) ? 'statement' : 'commit'));
    } finally {
      pool.give(c);
    }
  };

  const begin: Adapter['begin'] = async (b = {}) => {
    const c = await pool.take();
    try {
      const begin = b.readOnly
        ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
        : o.flavor === 'dsql'
          ? 'BEGIN'
          : 'BEGIN ISOLATION LEVEL REPEATABLE READ';
      await send(c, begin, [], 'statement');
    } catch (e) {
      pool.give(c);
      throw e;
    }
    let failed: unknown;
    const run = async (sql: string, params: Value[]) => {
      try {
        return result(await send(c, sql, params, 'statement'));
      } catch (e) {
        failed ??= e;
        throw e;
      }
    };
    const rollback = async () => {
      try {
        if (!c.dead) await send(c, 'ROLLBACK', [], 'statement');
      } catch {
        c.dead = true;
      } finally {
        pool.give(c);
      }
    };
    return {
      query: run,
      rollback,
      async commit() {
        // Postgres answers COMMIT in a failed transaction by rolling back.
        if (failed) {
          await rollback();
          throw failed;
        }
        try {
          await send(c, 'COMMIT', [], 'commit');
        } finally {
          pool.give(c);
        }
      },
      async guard(key) {
        const slot = createHash('sha256').update(key).digest().readUInt32BE(0) % GUARD_SLOTS;
        await run(
          'INSERT INTO store_guards (slot, n) VALUES (?, 1) ON CONFLICT (slot) DO UPDATE SET n = store_guards.n + 1',
          [slot],
        );
      },
    };
  };

  const runner: Runner = {
    flavor: o.flavor,
    schema,
    query: (sql, params = []) => retrying(() => query(sql, params), BUDGET.db.migrateRetryMs),
    atomic: (work) =>
      retrying(async () => {
        const t = await begin();
        try {
          await work((sql, params = []) => t.query(sql, params, true));
        } catch (e) {
          await t.rollback();
          throw e;
        }
        await t.commit();
      }, BUDGET.db.migrateRetryMs),
  };
  const migrator = new Migrator(runner);
  let recorded: Awaited<ReturnType<typeof progress>> | undefined;

  return {
    concurrent: true,
    flavor: o.flavor,
    schema,
    query,
    begin,
    pending: (scopes) => pending(runner, scopes),
    initialized: async () => !!(await progress(runner))?.size,
    async migrate(scope, steps) {
      if (o.migrations !== 'verify') return migrator.migrate(scope, steps);
      if (recorded === undefined) recorded = await progress(runner);
      verify(scope, recorded?.get(scope), steps);
    },
    async migrateAll(scopes, m) {
      if (o.migrations !== 'verify') return migrator.migrateAll(scopes, m);
      if (recorded === undefined) recorded = await progress(runner);
      for (const s of scopes) verify(s.scope, recorded?.get(s.scope), s.steps);
    },
    async close() {
      migrator.close();
      await pool.close();
    },
  };
}

export const dsqlAdapter = (
  c: DsqlConfig,
  o: Pick<PostgresOptions, 'migrations' | 'connections'> = {},
) => postgresAdapter({ flavor: 'dsql', schema: c.schema, dsql: c, ...o });

export const openPostgresStore = (o: PostgresOptions & StoreOptions) =>
  createStore(postgresAdapter(o), o);
