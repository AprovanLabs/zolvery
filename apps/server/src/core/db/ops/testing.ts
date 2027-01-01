// Sample data and a stand-in remote database for tests of copying and backups.
import { DatabaseSync } from 'node:sqlite';
import { pending, progress, type Runner, verify } from '../migrate';
import { type PostgresAdapter, type PostgresOptions, postgresAdapter } from '../postgres';
import type { RemoteDb } from '../remote';
import { type Column, deriveSchema, type Scope, type Table } from '../schema';
import type { Value } from '../sql';
import { openSqlite, sqliteAdapter } from '../sqlite';
import type { Result } from '../store';

/** A value for column `c` of sample row `i`. */
function sample(t: Table, c: Column, i: number): Value {
  for (const check of t.checks) {
    const list = new RegExp(`\\b${c.name}\\s+IN\\s*\\(\\s*'([^']*)'`, 'i').exec(check);
    if (list) return list[1];
    const fixed = new RegExp(`\\b${c.name}\\s*=\\s*(\\d+)`).exec(check);
    if (fixed) return Number(fixed[1]);
  }
  if (c.default !== null) {
    const d = c.default;
    return d.startsWith("'") ? d.slice(1, -1).replaceAll("''", "'") : Number(d);
  }
  if (c.type === 'integer') return c.identity ? 100 + i * 3 : 1_798_000_000_000 + i;
  if (c.type === 'real') return i + 0.1;
  return `${c.name}-${i}-é"\\`;
}

/**
 * Adds up to `n` sample rows to every table of a migrated SQLite file. Rows a
 * table's rules refuse are left out. Returns how many tables hold rows.
 */
export function populate(file: string, scopes: readonly Scope[], n = 3): number {
  const { db } = openSqlite(file);
  let filled = 0;
  try {
    for (const t of deriveSchema(scopes).values()) {
      const cols = t.columns.map((c) => c.name);
      const put = db.prepare(
        `INSERT INTO ${t.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      );
      const parents = t.foreignKeys.map((f) => ({
        f,
        rows: db.prepare(`SELECT ${f.references.join(', ')} FROM ${f.table} LIMIT ${n}`).all(),
      }));
      for (let i = 0; i < n; i++) {
        const row: Record<string, Value> = {};
        for (const c of t.columns) row[c.name] = sample(t, c, i);
        for (const { f, rows } of parents) {
          const p = rows[i % Math.max(rows.length, 1)];
          f.columns.forEach((c, k) => {
            row[c] = p ? (p[f.references[k]] as Value) : null;
          });
        }
        try {
          put.run(...cols.map((c) => row[c]));
        } catch {}
      }
      if (db.prepare(`SELECT 1 FROM ${t.name} LIMIT 1`).get()) filled++;
    }
  } finally {
    db.close();
  }
  return filled;
}

/** Builds a SQLite file at `scopes`. */
export function build(file: string, scopes: readonly Scope[]) {
  const { db, migrate } = openSqlite(file);
  try {
    for (const s of scopes) migrate(s.scope, s.steps);
  } finally {
    db.close();
  }
}

/**
 * SQLite under DSQL's limits, dressed as a remote database so that copying and
 * backups run offline. `restarts` collects the sequence resets asked for.
 */
export function standIn(file: string) {
  const restarts = new Map<string, number>();
  const side = new DatabaseSync(`${file}.side`);
  side.exec(`
    CREATE TABLE migrations (scope TEXT PRIMARY KEY, applied INTEGER, target INTEGER, done INTEGER);
    CREATE TABLE store_guards (slot INTEGER PRIMARY KEY, n INTEGER);
  `);
  const onSide = (sql: string, params: Value[]): Result => {
    if (/information_schema/.test(sql)) {
      const made = side.prepare('SELECT 1 FROM migrations LIMIT 1').get();
      return { rows: made ? [{ x: 1 }] : [], changes: 0 };
    }
    const s = side.prepare(sql);
    return /^\s*select/i.test(sql)
      ? { rows: s.all(...params) as Result['rows'], changes: 0 }
      : { rows: [], changes: Number(s.run(...params).changes) };
  };
  const runner: Runner = {
    flavor: 'postgres',
    schema: 'test_side',
    query: async (sql, params = []) => onSide(sql, params),
    atomic: async () => {},
  };

  const open = (o: PostgresOptions): PostgresAdapter => {
    const a = sqliteAdapter(file, { limits: true });
    return {
      ...a,
      flavor: 'postgres',
      schema: 'test_side',
      async query(sql, params, rows) {
        const restart = /^ALTER TABLE (\w+) ALTER COLUMN \w+ RESTART WITH (\d+)$/.exec(sql);
        if (restart) {
          restarts.set(restart[1], Number(restart[2]));
          return { rows: [], changes: 0 };
        }
        if (/BASE TABLE/.test(sql))
          return a.query(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid DESC",
            [],
            true,
          );
        if (sql.startsWith('DROP TABLE')) return a.query(sql.replace(/ CASCADE$/, ''), [], false);
        if (sql.startsWith('UPDATE migrations')) await a.query('DELETE FROM migrations', [], false);
        if (/\b(migrations|store_guards)\b/.test(sql)) return onSide(sql, params);
        return a.query(sql, params, rows);
      },
      pending: (scopes) => pending(runner, scopes),
      initialized: async () => !!(await progress(runner))?.size,
      async migrate(scope, steps) {
        if (o.migrations === 'verify')
          return verify(scope, (await progress(runner))?.get(scope), steps);
        await a.migrate(scope, steps);
        onSide(
          'INSERT INTO migrations VALUES (?, ?, ?, 0) ON CONFLICT (scope) DO UPDATE SET applied = excluded.applied, target = excluded.target',
          [scope, steps.length, steps.length],
        );
      },
    };
  };
  const db: RemoteDb = { flavor: 'postgres', schema: 'test_side', open };
  return { db, restarts, close: () => side.close() };
}

/** `db`, failing the statements that match `what` after the first `n`. */
export function breaking(db: RemoteDb, what: RegExp, n: number): RemoteDb {
  let left = n;
  return {
    ...db,
    open(o: PostgresOptions) {
      const a = (db.open ?? postgresAdapter)(o);
      return {
        ...a,
        query: (sql: string, params: Value[], rows: boolean) =>
          what.test(sql) && left-- <= 0
            ? Promise.reject(new Error('cut off'))
            : a.query(sql, params, rows),
      };
    },
  };
}
