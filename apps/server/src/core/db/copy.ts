// Copies every table between a SQLite file and a remote database.
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { BUDGET } from '../config';
import { isStoreError } from './errors';
import { INTERNAL_TABLES, migrateAll, waitForLeftovers } from './migrate';
import type { PostgresAdapter } from './postgres';
import {
  type Column,
  deriveSchema,
  readSchema,
  type Schema,
  type Scope,
  type Table,
} from './schema';
import { bytes, clean, ident, type Value } from './sql';
import { newer, openSqlite } from './sqlite';
import { chunks, retrying, type Session, type Transaction } from './store';

type Row = Record<string, Value>;

/** How many rows a table holds and a checksum of them that ignores their order. */
export interface Sum {
  rows: number;
  sum: string;
}
export type Sums = Record<string, Sum>;

/** The row of `store_guards` that marks an unfinished copy. Guards use slots from 0. */
const MARK = -1;
/** The row that marks tables being dropped for a rebuild. */
const DROPPING = -2;
/** Rows in the first page read from a table. Later pages aim for `BUDGET.db.batchBytes`. */
const FIRST_PAGE = 8;

const ask = async (s: Session, sql: string, params: Value[] = []) =>
  (await s.query(sql, params, true)).rows as Row[];
const read = (a: PostgresAdapter, sql: string, params: Value[] = []) =>
  retrying(() => ask(a, sql, params));
const write = (a: PostgresAdapter, sql: string, params: Value[] = []) =>
  retrying(async () => (await a.query(sql, params, false)).changes);

const names = (t: Table) => t.columns.map((c) => c.name);
const sizeOf = (t: Table, r: Row) => {
  let n = 0;
  for (const c of t.columns) n += bytes(r[c.name]);
  return n;
};

class Tally {
  rows = 0;
  private acc = new Uint32Array(8);
  add(t: Table, r: Row) {
    const h = createHash('sha256')
      .update(JSON.stringify(t.columns.map((c) => r[c.name])))
      .digest();
    for (let i = 0; i < 8; i++) this.acc[i] += h.readUInt32BE(i * 4);
    this.rows++;
  }
  done(): Sum {
    return { rows: this.rows, sum: Buffer.from(this.acc.buffer).toString('hex') };
  }
}

/** `key > values`, or `key <= values` with `upTo`, spelled out column by column. */
function beyond(key: string[], values: Value[], upTo = false) {
  const params: Value[] = [];
  const terms = key.map((k, i) => {
    const last = i === key.length - 1;
    const op = upTo ? (last ? '<=' : '<') : '>';
    params.push(...values.slice(0, i + 1));
    return `(${[...key.slice(0, i).map((p) => `${p} = ?`), `${k} ${op} ?`].join(' AND ')})`;
  });
  return { sql: `(${terms.join(' OR ')})`, params };
}

const nextPage = (t: Table, page: Row[]) => {
  let size = 0;
  for (const r of page) size += sizeOf(t, r) + 16;
  const fit = Math.floor((BUDGET.db.batchBytes * page.length) / Math.max(size, 1));
  return Math.max(1, Math.min(BUDGET.db.batchRows, page.length * 2, fit));
};

/** The rows of a remote table, a page at a time. */
async function* pages(s: Session, t: Table, tick = () => {}): AsyncGenerator<Row[]> {
  const cols = names(t).join(', ');
  const order = (t.key.length ? t.key : names(t)).join(', ');
  let limit = FIRST_PAGE;
  let seen = 0;
  let last: Row | null = null;
  for (;;) {
    tick();
    let page: Row[];
    if (!last)
      page = await ask(s, `SELECT ${cols} FROM ${t.name} ORDER BY ${order} LIMIT ?`, [limit]);
    else if (t.key.length) {
      const w = beyond(
        t.key,
        t.key.map((k) => last![k]),
      );
      page = await ask(
        s,
        `SELECT ${cols} FROM ${t.name} WHERE ${w.sql} ORDER BY ${order} LIMIT ?`,
        [...w.params, limit],
      );
    } else
      page = await ask(s, `SELECT ${cols} FROM ${t.name} ORDER BY ${order} LIMIT ? OFFSET ?`, [
        limit,
        seen,
      ]);
    if (page.length) yield page;
    if (page.length < limit) return;
    seen += page.length;
    last = page.at(-1)!;
    limit = nextPage(t, page);
  }
}

const local = (db: DatabaseSync, t: Table) =>
  db
    .prepare(
      `SELECT ${names(t).join(', ')} FROM ${t.name}${t.key.length ? ` ORDER BY ${t.key.join(', ')}` : ''}`,
    )
    .iterate() as Iterable<Record<string, SQLOutputValue>>;

/** Rows of a local table in groups that fit one statement. */
function* groups(db: DatabaseSync, t: Table): Generator<Row[]> {
  const most = Math.max(
    1,
    Math.min(BUDGET.db.batchRows, Math.floor(BUDGET.db.params / t.columns.length)),
  );
  let cur: Row[] = [];
  let size = 0;
  for (const r of local(db, t) as Iterable<Row>) {
    cur.push(r);
    size += sizeOf(t, r);
    if (cur.length >= most || size >= BUDGET.db.batchBytes) {
      yield* chunks(cur, t.columns.length);
      cur = [];
      size = 0;
    }
  }
  yield* chunks(cur, t.columns.length);
}

function applied(db: DatabaseSync) {
  const rows = db.prepare('SELECT scope, applied FROM migrations').all() as {
    scope: string;
    applied: number;
  }[];
  return new Map(rows.map((r) => [r.scope, r.applied]));
}

function sameTables(have: Schema, want: Schema) {
  for (const [name, t] of have) {
    const w = want.get(name);
    if (!w) throw new Error(`The database holds table ${name}, which this build doesn't know`);
    const a = names(t).sort().join();
    if (a !== names(w).sort().join())
      throw new Error(`The columns of ${name} differ from what this build expects`);
  }
  for (const name of want.keys())
    if (!have.has(name)) throw new Error(`The database lacks table ${name}`);
}

function problem(c: Column, v: SQLOutputValue): string | null {
  if (v === null) return c.notNull ? 'is empty' : null;
  if (c.type === 'text') {
    if (typeof v !== 'string') return "isn't text";
    const b = bytes(v);
    if (b > BUDGET.db.valueBytes) return `holds ${b} bytes, over ${BUDGET.db.valueBytes}`;
    return clean(v) === v ? null : 'holds a NUL character';
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return "isn't a number";
  if (c.type === 'integer' && !Number.isSafeInteger(v)) return "isn't a whole number";
  return null;
}

/** What in a SQLite database DSQL would refuse or change. */
function problems(db: DatabaseSync, schema: Schema): string[] {
  const found: string[] = [];
  let more = 0;
  const note = (s: string) => {
    if (found.length < BUDGET.db.problems) found.push(s);
    else more++;
  };
  for (const f of db.prepare('PRAGMA foreign_key_check').iterate())
    note(`${f.table} refers to a missing row of ${f.parent}`);
  for (const t of schema.values()) {
    const keys = [t.key, ...t.uniques, ...t.indexes.map((i) => i.columns)].filter((k) => k.length);
    let n = 0;
    try {
      for (const r of local(db, t)) {
        n++;
        const where = `${t.name} row ${n}`;
        let size = 0;
        let sound = true;
        for (const c of t.columns) {
          const p = problem(c, r[c.name]);
          if (p) {
            sound = false;
            note(`${where}: ${c.name} ${p}`);
          } else size += bytes(r[c.name] as Value);
        }
        if (!sound) continue;
        if (size > BUDGET.db.rowBytes)
          note(`${where} holds ${size} bytes, over ${BUDGET.db.rowBytes}`);
        for (const k of keys) {
          const b = k.reduce((sum, c) => sum + bytes(r[c] as Value), 0);
          if (b > BUDGET.db.keyBytes)
            note(`${where}: key (${k.join(', ')}) holds ${b} bytes, over ${BUDGET.db.keyBytes}`);
        }
      }
    } catch (e) {
      note(`${t.name} row ${n + 1}: ${(e as Error).message}`);
    }
  }
  if (more) found.push(`and ${more} more`);
  return found;
}

/**
 * Migrates a SQLite file in place to `scopes` and checks that DSQL can take every
 * row. Give it a copy. Changes nothing elsewhere.
 */
export function stageSqlite(file: string, scopes: readonly Scope[]) {
  const schema = deriveSchema(scopes);
  const { db, migrate } = openSqlite(file);
  try {
    const known = new Set(scopes.map((s) => s.scope));
    for (const [scope, n] of applied(db))
      if (n && !known.has(scope))
        throw new Error(`The database holds migrations of ${scope}, which this build doesn't know`);
    db.exec('BEGIN');
    for (const s of scopes) migrate(s.scope, s.steps);
    db.exec('COMMIT');
    sameTables(readSchema(db), schema);
    const found = problems(db, schema);
    if (found.length)
      throw new Error(`This data doesn't fit the remote database:\n- ${found.join('\n- ')}`);
  } finally {
    db.close();
  }
}

/** The first scope the remote database has taken, or begun to take, past `scopes`. */
async function ahead(a: PostgresAdapter, scopes: readonly Scope[]) {
  if (!(await a.initialized())) return null;
  const known = new Map(scopes.map((s) => [s.scope, s.steps.length]));
  for (const r of await read(a, 'SELECT scope, applied, target FROM migrations ORDER BY scope')) {
    const scope = String(r.scope);
    const wanted = known.get(scope);
    if (Math.max(Number(r.applied), Number(r.target)) > (wanted ?? 0))
      return { scope, known: wanted !== undefined };
  }
  return null;
}

const refusal = (x: { scope: string; known: boolean }) =>
  x.known
    ? newer(x.scope)
    : new Error(
        `The remote database holds migrations of ${x.scope}, which this build doesn't know`,
      );

/** Refuses a remote database that is ahead of `scopes` or holds scopes they lack. */
export async function checkRemote(a: PostgresAdapter, scopes: readonly Scope[]) {
  const x = await ahead(a, scopes);
  if (x) throw refusal(x);
}

const marked = async (a: PostgresAdapter, slot: number) =>
  (await a.initialized()) &&
  (await read(a, 'SELECT n FROM store_guards WHERE slot = ?', [slot])).length > 0;

const mark = async (a: PostgresAdapter, slot: number, on: boolean) => {
  if (on)
    await write(a, 'INSERT INTO store_guards (slot, n) VALUES (?, ?) ON CONFLICT DO NOTHING', [
      slot,
      Date.now(),
    ]);
  else await write(a, 'DELETE FROM store_guards WHERE slot = ?', [slot]);
};

/** True while a copy into the remote database is unfinished. */
export const interrupted = (a: PostgresAdapter) => marked(a, MARK);

/** Records in the remote database that a copy is under way, or that it finished. */
export const markInterrupted = (a: PostgresAdapter, on: boolean) => mark(a, MARK, on);

/**
 * Whether a copy into the remote database must drop its tables first. Throws when
 * the schema is ahead of `scopes` and `rebuild` isn't allowed. A drop already begun
 * is always finished, since its tables are lost either way. Changes nothing.
 */
export async function needsRebuild(
  a: PostgresAdapter,
  scopes: readonly Scope[],
  rebuild = false,
): Promise<boolean> {
  if (await marked(a, DROPPING)) return true;
  const x = await ahead(a, scopes);
  if (!x) return false;
  if (rebuild) return true;
  const e = refusal(x);
  throw new Error(
    `${e.message}. To drop its tables and rebuild them from this backup, restore with --rebuild-schema.`,
  );
}

/**
 * Drops every table but the store's own and forgets the applied steps, leaving the
 * database marked as interrupted. Call it on an adapter that hasn't migrated yet.
 */
export async function dropTables(a: PostgresAdapter) {
  const tables = (await remoteTables(a)).filter((t) => !INTERNAL_TABLES.includes(t)).map(ident);
  await mark(a, MARK, true);
  await mark(a, DROPPING, true);
  await waitForLeftovers({
    flavor: a.flavor,
    query: (sql, params = []) => retrying(() => a.query(sql, params, true)),
  });
  for (const t of tables)
    await retrying(
      () => a.query(`DROP TABLE IF EXISTS ${t} CASCADE`, [], false),
      BUDGET.db.migrateRetryMs,
    );
  // Rows stay, so that the database still counts as set up and its marks hold.
  await write(a, 'UPDATE migrations SET applied = 0, target = 0, done = 0');
  await mark(a, DROPPING, false);
}

async function clear(a: PostgresAdapter, t: Table) {
  let limit = BUDGET.db.batchRows;
  const smaller = async (fn: () => Promise<number>) => {
    try {
      return await fn();
    } catch (e) {
      if (!isStoreError(e, 'limit') || limit === 1) throw e;
      limit = Math.max(1, Math.floor(limit / 4));
      return -1;
    }
  };
  if (!t.key.length) {
    const [{ n }] = await read(a, `SELECT count(*) AS n FROM ${t.name}`);
    if (!n) return;
    if (Number(n) <= limit) {
      await write(a, `DELETE FROM ${t.name}`);
      return;
    }
    const col = t.columns[0].name;
    for (;;) {
      const rows = await read(a, `SELECT ${col} FROM ${t.name} LIMIT ?`, [limit]);
      if (!rows.length) return;
      const values = [...new Set(rows.map((r) => r[col]))];
      const some = values.filter((v) => v !== null);
      const terms = [
        ...(some.length ? [`${col} IN (${some.map(() => '?').join(', ')})`] : []),
        ...(some.length < values.length ? [`${col} IS NULL`] : []),
      ];
      await smaller(() => write(a, `DELETE FROM ${t.name} WHERE ${terms.join(' OR ')}`, some));
    }
  }
  const key = t.key.join(', ');
  for (;;) {
    const rows = await read(a, `SELECT ${key} FROM ${t.name} ORDER BY ${key} LIMIT ?`, [limit]);
    if (!rows.length) return;
    if (rows.length < limit) {
      if ((await smaller(() => write(a, `DELETE FROM ${t.name}`))) >= 0) return;
      continue;
    }
    const w = beyond(
      t.key,
      t.key.map((k) => rows.at(-1)![k]),
      true,
    );
    await smaller(() => write(a, `DELETE FROM ${t.name} WHERE ${w.sql}`, w.params));
  }
}

/** The highest number an AUTOINCREMENT table has handed out, by table. */
function handedOut(db: DatabaseSync): Map<string, number> {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").get())
    return new Map();
  const rows = db.prepare('SELECT name, seq FROM sqlite_sequence').all();
  return new Map(rows.map((r) => [String(r.name), Number(r.seq)]));
}

/** Checksums of every table in a SQLite file. */
export function localSums(file: string, scopes: readonly Scope[]): Sums {
  const { db } = openSqlite(file);
  try {
    const out: Sums = {};
    for (const t of deriveSchema(scopes).values()) {
      const tally = new Tally();
      for (const r of local(db, t)) tally.add(t, r as Row);
      out[t.name] = tally.done();
    }
    return out;
  } finally {
    db.close();
  }
}

/**
 * Replaces every row of the remote database with those of a SQLite file. Migrates
 * both to `scopes` and checks the file before changing the remote side. The copy
 * isn't atomic: after a failure `interrupted()` stays true until a rerun finishes.
 * With `hold`, the caller clears that mark itself. With `rebuild`, a remote schema
 * ahead of `scopes` is dropped and built again.
 */
export async function copyInto(
  file: string,
  a: PostgresAdapter,
  scopes: readonly Scope[],
  o: { hold?: boolean; rebuild?: boolean } = {},
): Promise<Sums> {
  stageSqlite(file, scopes);
  const rebuild = await needsRebuild(a, scopes, o.rebuild);
  const schema = deriveSchema(scopes);
  if (rebuild) await dropTables(a);
  await migrateAll(a, scopes);
  await knownTables(a, schema);
  // Left over from a rebuild.
  if (scopes.length) await write(a, 'DELETE FROM migrations WHERE applied = 0 AND target = 0');
  await markInterrupted(a, true);

  const tables = [...schema.values()];
  const sums: Sums = {};
  const { db } = openSqlite(file);
  try {
    for (const t of [...tables].reverse()) await clear(a, t);
    const seqs = handedOut(db);
    for (const t of tables) {
      const cols = names(t);
      const one = `(${cols.map(() => '?').join(', ')})`;
      const id = t.columns.find((c) => c.identity)?.name;
      let top = Math.max(0, seqs.get(t.name) ?? 0);
      const tally = new Tally();
      for (const group of groups(db, t)) {
        const params: Value[] = [];
        for (const r of group) {
          tally.add(t, r);
          for (const c of cols) params.push(r[c]);
          if (id) top = Math.max(top, Number(r[id]));
        }
        await write(
          a,
          `INSERT INTO ${t.name} (${cols.join(', ')}) VALUES ${group.map(() => one).join(', ')}`,
          params,
        ).catch((e) => {
          throw new Error(`Copying ${t.name} failed: ${(e as Error).message}`, { cause: e });
        });
      }
      sums[t.name] = tally.done();
      if (id) await write(a, `ALTER TABLE ${t.name} ALTER COLUMN ${id} RESTART WITH ${top + 1}`);
    }
  } finally {
    db.close();
  }

  for (const t of tables) {
    const tally = new Tally();
    for await (const page of pages(a, t)) for (const r of page) tally.add(t, r);
    const got = tally.done();
    const want = sums[t.name];
    if (got.rows !== want.rows || got.sum !== want.sum)
      throw new Error(
        `${t.name} differs after copying: ${got.rows} rows arrived of ${want.rows}${got.rows === want.rows ? ', with other contents' : ''}`,
      );
  }
  if (!o.hold) await markInterrupted(a, false);
  return sums;
}

const remoteTables = async (a: PostgresAdapter) =>
  (
    await read(
      a,
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'",
      [a.schema],
    )
  ).map((r) => String(r.name));

async function knownTables(a: PostgresAdapter, schema: Schema) {
  for (const name of await remoteTables(a))
    if (!schema.has(name) && !INTERNAL_TABLES.includes(name))
      throw new Error(`The remote database holds table ${name}, which this build doesn't know`);
}

/** `scopes` cut back to the steps the remote database has applied. */
async function recorded(a: PostgresAdapter, scopes: readonly Scope[]): Promise<Scope[]> {
  if (!(await a.initialized())) throw new Error('The remote database has no schema');
  const rows = await read(a, 'SELECT scope, applied, target, done FROM migrations');
  const have = new Map(rows.map((r) => [String(r.scope), r]));
  for (const [scope, r] of have) {
    if (r.done || Number(r.target) > Number(r.applied))
      throw new Error(
        `A migration of ${scope} is unfinished. Run zolvery-backup migrate --yes first.`,
      );
    if (r.applied && !scopes.some((s) => s.scope === scope)) throw newer(scope);
  }
  return scopes.flatMap(({ scope, steps }) => {
    const n = Number(have.get(scope)?.applied ?? 0);
    if (n > steps.length) throw newer(scope);
    return n ? [{ scope, steps: steps.slice(0, n) }] : [];
  });
}

const drop = (file: string) => {
  for (const s of ['', '-wal', '-shm', '-journal']) rmSync(file + s, { force: true });
};

/**
 * Writes a consistent copy of the remote database to a new SQLite file at the same
 * schema version, reading everything in one transaction.
 */
export async function copyOut(
  a: PostgresAdapter,
  file: string,
  scopes: readonly Scope[],
  o: { ms?: number } = {},
): Promise<Sums> {
  const at = await recorded(a, scopes);
  if (await interrupted(a)) throw new Error('A restore was interrupted. Run the restore again.');
  const schema = deriveSchema(at);
  await knownTables(a, schema);

  const ms = o.ms ?? BUDGET.db.snapshotMs;
  const work = `${file}.work`;
  drop(work);
  drop(file);
  const { db, migrate } = openSqlite(work);
  try {
    db.exec('BEGIN');
    for (const s of at) migrate(s.scope, s.steps);
    const tables = [...schema.values()];
    for (const t of [...tables].reverse()) db.exec(`DELETE FROM ${t.name}`);
    db.exec('COMMIT; PRAGMA synchronous = OFF; BEGIN; PRAGMA defer_foreign_keys = ON;');

    const end = Date.now() + ms;
    const late = `Reading the remote database took longer than ${Math.round(ms / 1000)} seconds`;
    const tick = () => {
      if (Date.now() > end) throw new Error(late);
    };
    const sums: Sums = {};
    try {
      const open: Transaction = await retrying(() => a.begin({ readOnly: true }));
      try {
        for (const t of tables) {
          const cols = names(t);
          const put = db.prepare(
            `INSERT INTO ${t.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          );
          const tally = new Tally();
          for await (const page of pages(open, t, tick))
            for (const r of page) {
              tally.add(t, r);
              put.run(...cols.map((c) => r[c]));
            }
          sums[t.name] = tally.done();
        }
      } catch (e) {
        await open.rollback().catch(() => {});
        throw e;
      }
      await open.commit();
    } catch (e) {
      throw new Error(`Couldn't copy the remote database: ${(e as Error).message}`, { cause: e });
    }
    db.exec('COMMIT');
    // The same compact form a local backup has.
    db.prepare('VACUUM INTO ?').run(file);
    return sums;
  } catch (e) {
    drop(file);
    throw e;
  } finally {
    db.close();
    drop(work);
  }
}
