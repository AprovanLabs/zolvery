import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { bare, ident, statements, type Token, tokens, type Value } from './sql';
import { type DsqlStatement, type Step, stepSql } from './store';

export type ColumnType = 'integer' | 'real' | 'text';

export interface Column {
  name: string;
  type: ColumnType;
  notNull: boolean;
  /** SQL literal, or null. */
  default: string | null;
  /** Numbered by the database when left out. */
  identity: boolean;
}

export interface ForeignKey {
  columns: string[];
  table: string;
  references: string[];
  onDelete: string;
  onUpdate: string;
}

export interface Index {
  name: string;
  columns: string[];
  unique: boolean;
  where: string | null;
}

export interface Table {
  name: string;
  columns: Column[];
  /** Empty when the table has none. */
  key: string[];
  uniques: string[][];
  foreignKeys: ForeignKey[];
  checks: string[];
  indexes: Index[];
}

/** Tables, each after the tables it refers to. */
export type Schema = Map<string, Table>;

export type Flavor = 'postgres' | 'dsql';

const MAX_KEY_COLUMNS = 8;
const MAX_INDEXES = 24;

function columnType(declared: string, where: string): ColumnType {
  const t = declared.toUpperCase();
  if (t === 'INTEGER' || t === 'INT' || t === 'BIGINT') return 'integer';
  if (t === 'REAL' || t === 'DOUBLE' || t === 'FLOAT') return 'real';
  if (t === 'TEXT') return 'text';
  throw new Error(`${where}: column type "${declared}" must be INTEGER, REAL, or TEXT`);
}

/** Contents of the parentheses opening at token `i`, and the index after them. */
function group(ts: Token[], i: number): [string, number] {
  let depth = 0;
  let body = '';
  for (let k = i; k < ts.length; k++) {
    if (ts[k].text === '(' && depth++ === 0) continue;
    if (ts[k].text === ')' && --depth === 0) return [body.trim(), k + 1];
    body += ts[k].text;
  }
  throw new Error('Unbalanced parentheses');
}

function checksOf(sql: string): string[] {
  const ts = tokens(sql);
  const out: string[] = [];
  for (let i = 0; i < ts.length; i++) {
    if (ts[i].kind !== 'word' || ts[i].text.toLowerCase() !== 'check') continue;
    let k = i + 1;
    while (ts[k]?.kind === 'space') k++;
    if (ts[k]?.text === '(') out.push(group(ts, k)[0].replace(/\s+/g, ' '));
  }
  return out;
}

function whereOf(sql: string): string | null {
  const ts = tokens(sql);
  const open = ts.findIndex((t) => t.text === '(');
  const [, end] = group(ts, open);
  const rest = ts
    .slice(end)
    .map((t) => t.text)
    .join('')
    .trim();
  return rest ? rest.replace(/^where\s+/i, '').replace(/\s+/g, ' ') : null;
}

type Row = Record<string, any>;

/** Reads the schema of a SQLite database. */
export function readSchema(db: DatabaseSync): Schema {
  const q = (sql: string, ...p: string[]) => db.prepare(sql).all(...p) as Row[];
  const objects = q(
    "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name != 'migrations' ORDER BY rowid",
  );
  const tables = new Map<string, Table>();
  for (const o of objects) {
    if (o.type === 'index') continue;
    if (o.type !== 'table') throw new Error(`${o.name}: ${o.type}s aren't supported`);
    const name = ident(o.name);
    const info = q('SELECT * FROM pragma_table_xinfo(?)', name);
    const key = info
      .filter((c) => c.pk)
      .sort((a, b) => a.pk - b.pk)
      .map((c) => c.name as string);
    const list = q('SELECT * FROM pragma_index_list(?) ORDER BY name', name);
    const colsOf = (index: string) =>
      q('SELECT cid, name FROM pragma_index_info(?) ORDER BY seqno', index).map((c) => {
        if (c.cid < 0) throw new Error(`${index}: index columns, not expressions`);
        return c.name as string;
      });
    // An INTEGER PRIMARY KEY is the rowid and has no index of its own.
    const rowid = key.length === 1 && !list.some((i) => i.origin === 'pk');
    const columns = info.map((c): Column => {
      if (c.hidden) throw new Error(`${name}.${c.name}: generated columns aren't supported`);
      const d: string | null = c.dflt_value;
      if (d !== null && !/^(-?\d+(\.\d+)?|'(?:[^']|'')*'|null)$/i.test(d))
        throw new Error(`${name}.${c.name}: the default must be a literal`);
      return {
        name: ident(c.name),
        type: columnType(c.type, `${name}.${c.name}`),
        notNull: !!c.notnull || !!c.pk,
        default: d === null || /^null$/i.test(d) ? null : d,
        identity: rowid && !!c.pk,
      };
    });
    const fks = new Map<number, ForeignKey>();
    for (const f of q('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq', name)) {
      let fk = fks.get(f.id);
      if (!fk) {
        fk = {
          columns: [],
          table: f.table,
          references: [],
          onDelete: f.on_delete,
          onUpdate: f.on_update,
        };
        fks.set(f.id, fk);
      }
      fk.columns.push(f.from);
      if (f.to) fk.references.push(f.to);
    }
    const t: Table = {
      name,
      columns,
      key,
      uniques: list.filter((i) => i.origin === 'u').map((i) => colsOf(i.name)),
      foreignKeys: [...fks.values()],
      checks: checksOf(o.sql),
      indexes: list
        .filter((i) => i.origin === 'c')
        .map((i) => ({
          name: ident(i.name),
          columns: colsOf(i.name),
          unique: !!i.unique,
          where: i.partial ? whereOf(objects.find((x) => x.name === i.name)!.sql) : null,
        })),
    };
    for (const k of [key, ...t.uniques, ...t.indexes.map((i) => i.columns)])
      if (k.length > MAX_KEY_COLUMNS)
        throw new Error(`${name}: a key has more than ${MAX_KEY_COLUMNS} columns`);
    if (t.uniques.length + t.indexes.length > MAX_INDEXES)
      throw new Error(`${name}: more than ${MAX_INDEXES} indexes`);
    tables.set(name, t);
  }
  const sorted: Schema = new Map();
  const visiting = new Set<string>();
  const visit = (t: Table) => {
    if (sorted.has(t.name)) return;
    if (visiting.has(t.name)) throw new Error(`${t.name}: foreign keys form a cycle`);
    visiting.add(t.name);
    for (const f of t.foreignKeys) {
      const parent = tables.get(f.table);
      if (!parent) throw new Error(`${t.name} refers to ${f.table}, which isn't migrated yet`);
      if (!f.references.length) f.references = parent.key;
      if (parent !== t) visit(parent);
    }
    sorted.set(t.name, t);
  };
  for (const t of tables.values()) visit(t);
  return sorted;
}

const TYPES: Record<ColumnType, string> = {
  integer: 'bigint',
  real: 'double precision',
  text: 'text',
};

const typeOf = (c: Column, flavor: Flavor) =>
  // DSQL compares text bytewise, as SQLite does.
  c.type === 'text' && flavor === 'postgres' ? 'text COLLATE "C"' : TYPES[c.type];

const fkSql = (f: ForeignKey) =>
  `FOREIGN KEY (${f.columns.join(', ')}) REFERENCES ${f.table} (${f.references.join(', ')})` +
  (f.onDelete === 'NO ACTION' ? '' : ` ON DELETE ${f.onDelete}`) +
  (f.onUpdate === 'NO ACTION' ? '' : ` ON UPDATE ${f.onUpdate}`);

export function createTable(t: Table, flavor: Flavor): string {
  const parts = t.columns.map(
    (c) =>
      `${c.name} ${typeOf(c, flavor)}` +
      (c.identity ? ' GENERATED BY DEFAULT AS IDENTITY (CACHE 1)' : '') +
      (c.notNull ? ' NOT NULL' : '') +
      (c.default === null ? '' : ` DEFAULT ${c.default}`),
  );
  if (t.key.length) parts.push(`PRIMARY KEY (${t.key.join(', ')})`);
  for (const u of t.uniques) parts.push(`UNIQUE (${u.join(', ')})`);
  for (const f of t.foreignKeys) parts.push(fkSql(f));
  for (const c of t.checks) parts.push(`CHECK (${c})`);
  return `CREATE TABLE IF NOT EXISTS ${t.name} (${parts.join(', ')})`;
}

export const createIndex = (t: Table, i: Index, flavor: Flavor) =>
  `CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${flavor === 'dsql' ? 'ASYNC ' : ''}IF NOT EXISTS ${i.name} ON ${t.name} (${i.columns.join(', ')})${i.where ? ` WHERE ${i.where}` : ''}`;

/** One unit of migration work. Every generated unit tolerates having run before. */
export type Op =
  | { ddl: string; index?: string; constraint?: [table: string, name: string] }
  | { batch: string }
  | { fill: string; key: string[]; column: string; value: string }
  | { run: string }
  | { seed: string; rows: Record<string, Value>[]; key: boolean };

function constraintName(table: string, what: string) {
  const name = `${table}_${what}`;
  if (name.length <= 60) return name;
  return `${name.slice(0, 48)}_${createHash('sha256').update(name).digest('hex').slice(0, 10)}`;
}

function addConstraint(table: string, name: string, body: string, flavor: Flavor): Op[] {
  return [
    {
      ddl: `ALTER TABLE ${table} ADD CONSTRAINT ${name} ${body} NOT VALID`,
      constraint: [table, name],
    },
    {
      ddl: `ALTER TABLE ${flavor === 'dsql' ? 'ASYNC ' : ''}${table} VALIDATE CONSTRAINT ${name}`,
    },
  ];
}

const indexOp = (t: Table, i: Index, flavor: Flavor): Op => ({
  ddl: createIndex(t, i, flavor),
  index: i.name,
});

function seeds(db: DatabaseSync, t: Table): Op[] {
  const rows = db.prepare(`SELECT * FROM ${t.name}`).all() as Record<string, Value>[];
  return rows.length ? [{ seed: t.name, rows, key: t.key.length > 0 }] : [];
}

function build(db: DatabaseSync, t: Table, flavor: Flavor): Op[] {
  return [
    { ddl: createTable(t, flavor) },
    ...seeds(db, t),
    ...t.indexes.map((i) => indexOp(t, i, flavor)),
  ];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

class Underivable extends Error {}

/** True for `INSERT INTO t [(...)] VALUES (...)` with literals only. */
function literalInsert(sql: string): string | null {
  const m = /^insert into (\w+)\s*(\([\w\s,]*\)\s*)?values\s*(\(.*\))$/i.exec(bare(sql));
  if (!m) return null;
  const ok = tokens(m[3]).every((t) => t.kind !== 'word' || t.text.toLowerCase() === 'null');
  return ok ? m[1].toLowerCase() : null;
}

function diff(
  db: DatabaseSync,
  before: Schema,
  after: Schema,
  sql: string,
  flavor: Flavor,
  given: boolean,
): Op[] {
  const seeded = new Set<string>();
  for (const st of statements(sql)) {
    const b = bare(st);
    if (/^alter table \S+ rename\b/i.test(b)) throw new Underivable('it renames a table or column');
    if (/^(insert|update|delete|replace|with)\b/i.test(b)) {
      if (given) continue;
      const t = literalInsert(st);
      if (!t) throw new Underivable(`it changes rows: ${b.slice(0, 60)}`);
      seeded.add(t);
    } else if (!/^(create|drop|alter)\b/i.test(b)) throw new Underivable(`unknown statement: ${b}`);
  }
  const drops: Op[] = [];
  const changes: Op[] = [];
  const indexes: Op[] = [];
  const later: Op[] = [];
  const checks: Op[] = [];
  const constrain = (table: string, name: string, body: string) => {
    const [add, validate] = addConstraint(table, name, body, flavor);
    changes.push(add);
    checks.push(validate);
  };

  for (const [name, old] of [...before].reverse()) {
    const now = after.get(name);
    if (!now) {
      drops.push({ ddl: `DROP TABLE IF EXISTS ${name}` });
      continue;
    }
    for (const i of old.indexes)
      if (
        !same(
          i,
          now.indexes.find((n) => n.name === i.name),
        )
      )
        drops.push({ ddl: `DROP INDEX IF EXISTS ${i.name}` });
  }

  for (const [name, t] of after) {
    const old = before.get(name);
    if (!old) {
      const [create, ...rest] = build(db, t, flavor);
      changes.push(create);
      for (const op of rest) ('ddl' in op ? indexes : later).push(op);
      continue;
    }
    const fail = (what: string) => new Underivable(`it changes ${what} of ${name}`);
    if (!same(old.key, t.key)) throw fail('the primary key');
    if (!same(old.uniques, t.uniques)) throw fail('the unique keys');
    for (const f of old.foreignKeys)
      if (!t.foreignKeys.some((n) => same(n, f))) throw fail('the foreign keys');
    for (const c of old.checks) if (!t.checks.includes(c)) throw fail('the checks');
    for (const c of old.columns) {
      const n = t.columns.find((x) => x.name === c.name);
      if (!n) changes.push({ ddl: `ALTER TABLE ${name} DROP COLUMN IF EXISTS ${c.name}` });
      else if (!same(c, n)) throw fail(`column ${c.name}`);
    }
    for (const c of t.columns) {
      if (old.columns.some((x) => x.name === c.name)) continue;
      changes.push({
        ddl: `ALTER TABLE ${name} ADD COLUMN IF NOT EXISTS ${c.name} ${typeOf(c, flavor)}`,
      });
      if (c.default !== null) {
        changes.push({
          ddl: `ALTER TABLE ${name} ALTER COLUMN ${c.name} SET DEFAULT ${c.default}`,
        });
        changes.push(
          t.key.length
            ? { fill: name, key: t.key, column: c.name, value: c.default }
            : { run: `UPDATE ${name} SET ${c.name} = ${c.default} WHERE ${c.name} IS NULL` },
        );
      }
      if (c.notNull)
        constrain(name, constraintName(name, `${c.name}_set`), `CHECK (${c.name} IS NOT NULL)`);
    }
    for (const f of t.foreignKeys)
      if (!old.foreignKeys.some((x) => same(x, f)))
        constrain(name, constraintName(name, `${f.columns.join('_')}_fk`), fkSql(f));
    for (const c of t.checks)
      if (!old.checks.includes(c)) {
        const h = createHash('sha256').update(c).digest('hex').slice(0, 8);
        constrain(name, constraintName(name, `check_${h}`), `CHECK (${c})`);
      }
    if (seeded.has(name)) {
      if (!t.key.length) throw new Underivable(`it adds rows to ${name}, which has no key`);
      later.push(...seeds(db, t));
    }
    for (const i of t.indexes)
      if (
        !same(
          i,
          old.indexes.find((x) => x.name === i.name),
        )
      )
        indexes.push(indexOp(t, i, flavor));
  }
  // Background jobs last, so that they overlap.
  return [...drops, ...changes, ...later, ...checks, ...indexes];
}

/** A hand-written statement in the form `flavor` takes. */
function written(d: DsqlStatement, flavor: Flavor): Op {
  if (typeof d !== 'string') return { batch: d.batch };
  const sql = d.trim();
  if (!/^(create|alter|drop)\b/i.test(bare(sql))) return { run: sql };
  const async = flavor === 'dsql' ? ' ASYNC' : '';
  const index = /^create( unique)? index( async)?( if not exists)? (\w+)/i.exec(sql);
  if (index)
    return {
      ddl: sql.replace(/^(create( unique)? index)( async)?/i, `$1${async}`),
      index: index[4].toLowerCase(),
    };
  return {
    ddl: sql.replace(/^alter table( async)? (\w+ validate constraint)/i, `ALTER TABLE${async} $2`),
  };
}

/**
 * Replays SQLite migration steps in memory to derive the same schema elsewhere.
 * Scopes must come in the order the server migrates them.
 */
export class Derivation {
  readonly db = new DatabaseSync(':memory:');

  /** Applies `steps` and returns what builds the result from nothing. */
  baseline(steps: readonly Step[], flavor: Flavor): Op[] {
    const before = new Set(this.tables());
    for (const s of steps) this.db.exec(stepSql(s));
    const ops = [...readSchema(this.db).values()]
      .filter((t) => !before.has(t.name))
      .flatMap((t) => build(this.db, t, flavor));
    // Indexes last, so their builds overlap.
    const isIndex = (o: Op) => 'index' in o;
    return [...ops.filter((o) => !isIndex(o)), ...ops.filter(isIndex)];
  }

  skip(steps: readonly Step[]) {
    for (const s of steps) this.db.exec(stepSql(s));
  }

  /** Applies one later step and returns what makes the same change. */
  step(step: Step, flavor: Flavor, label: string): Op[] {
    const sql = stepSql(step);
    const given: Op[] = typeof step === 'string' ? [] : step.dsql.map((d) => written(d, flavor));
    if (typeof step !== 'string' && step.whole) {
      this.db.exec(sql);
      readSchema(this.db);
      return given;
    }
    const before = readSchema(this.db);
    this.db.exec(sql);
    try {
      return [
        ...diff(this.db, before, readSchema(this.db), sql, flavor, typeof step !== 'string'),
        ...given,
      ];
    } catch (e) {
      if (e instanceof Underivable)
        throw new Error(
          `Migration ${label} can't be derived for DSQL because ${e.message}. Give it a dsql form${typeof step === 'string' ? '' : ' with whole: true'}.`,
        );
      throw e;
    }
  }

  schema() {
    return readSchema(this.db);
  }

  private tables(): string[] {
    return (
      this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Row[]
    ).map((r) => r.name);
  }

  close() {
    if (this.db.isOpen) this.db.close();
  }
}

export interface Scope {
  scope: string;
  steps: readonly Step[];
}

/** The schema that `scopes` build, in order. */
export function deriveSchema(scopes: readonly Scope[]): Schema {
  const d = new Derivation();
  try {
    for (const s of scopes) d.skip(s.steps);
    return d.schema();
  } finally {
    d.close();
  }
}
