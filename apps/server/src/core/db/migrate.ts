import { BUDGET } from '../config';
import { isStoreError } from './errors';
import { Derivation, type Flavor, type Op, type Scope } from './schema';
import { bare, type Value } from './sql';
import { newer } from './sqlite';
import { type Adapter, chunks, type MigrateOptions, pause, type Step } from './store';

/** What the migration runner needs from a database. Each call stands alone and retries conflicts. */
export interface Runner {
  flavor: Flavor;
  schema: string;
  query(sql: string, params?: Value[]): Promise<{ rows: Record<string, any>[]; changes: number }>;
  /** Runs statements atomically. */
  atomic(work: (q: Runner['query']) => Promise<void>): Promise<void>;
}

/** Tables the store keeps for itself. Copiers skip them. */
export const INTERNAL_TABLES = ['migrations', 'store_guards'];

const INTERNAL = [
  // `target` is the step count a first build aims for. `done` counts finished statements.
  'CREATE TABLE IF NOT EXISTS migrations (scope text PRIMARY KEY, applied bigint NOT NULL, target bigint NOT NULL, done bigint NOT NULL)',
  'CREATE TABLE IF NOT EXISTS store_guards (slot bigint PRIMARY KEY, n bigint NOT NULL)',
];

interface Progress {
  scope: string;
  applied: number;
  target: number;
  done: number;
}

export interface Pending {
  scope: string;
  applied: number;
  wanted: number;
}

/** Recorded progress by scope, or null when the schema was never migrated. */
export async function progress(r: Runner): Promise<Map<string, Progress> | null> {
  const found = await r.query(
    'SELECT 1 AS x FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
    [r.schema, 'migrations'],
  );
  if (!found.rows.length) return null;
  const { rows } = await r.query('SELECT scope, applied, target, done FROM migrations');
  return new Map((rows as Progress[]).map((p) => [p.scope, p]));
}

const settled = (p: Progress | undefined, n: number) =>
  (p?.applied ?? 0) === n && !p?.done && (p?.target ?? 0) <= n;

/** Scopes whose recorded steps differ from `scopes`. */
export async function pending(r: Runner, scopes: readonly Scope[]): Promise<Pending[]> {
  const have = (await progress(r)) ?? new Map<string, Progress>();
  const out: Pending[] = [];
  for (const { scope, steps } of scopes) {
    const p = have.get(scope);
    if (!settled(p, steps.length))
      out.push({ scope, applied: p?.applied ?? 0, wanted: steps.length });
  }
  const known = new Set(scopes.map((s) => s.scope));
  for (const p of have.values())
    if (!known.has(p.scope)) out.push({ scope: p.scope, applied: p.applied, wanted: 0 });
  return out;
}

export function verify(scope: string, p: Progress | undefined, steps: readonly Step[]) {
  if (p && Math.max(p.applied, p.target) > steps.length) throw newer(scope);
  if (!settled(p, steps.length))
    throw new Error(
      `The database schema is behind this build (${scope}: ${p?.applied ?? 0} of ${steps.length} steps). Run zolvery-backup migrate --yes.`,
    );
}

const code = (e: unknown) =>
  (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;

const marks = (n: number) => Array(n).fill('?').join(', ');

/** Waits for background jobs together. With `lenient`, a failed job only ends the wait. */
async function waitForJobs(r: Pick<Runner, 'query'>, jobs: readonly string[], lenient = false) {
  const end = Date.now() + BUDGET.db.buildMs;
  let left = [...jobs];
  for (let wait = 200; left.length; wait = Math.min(wait * 2, 5000)) {
    const { rows } = await r.query(
      `SELECT job_id, status, details FROM sys.jobs WHERE job_id IN (${marks(left.length)})`,
      left,
    );
    const failed = rows.find((j) => j.status === 'failed');
    if (failed && !lenient) throw new Error(`DSQL job ${failed.job_id} failed: ${failed.details}`);
    left = rows
      .filter((j) => j.status !== 'completed' && j.status !== 'failed')
      .map((j) => String(j.job_id));
    if (!left.length) return;
    if (Date.now() > end) {
      if (lenient) return;
      throw new Error(`DSQL job ${left[0]} is still running. Try again later.`);
    }
    await pause(wait);
  }
}

/** Waits for whatever builds an interrupted run left going. */
export async function waitForLeftovers(r: Pick<Runner, 'flavor' | 'query'>) {
  if (r.flavor !== 'dsql') return;
  const { rows } = await r.query(
    "SELECT job_id FROM sys.jobs WHERE status IN ('submitted', 'processing')",
  );
  await waitForJobs(
    r,
    rows.map((j) => String(j.job_id)),
    true,
  );
}

/** Those of `names` that exist and aren't valid. */
async function invalid(r: Runner, names: readonly string[]): Promise<string[]> {
  if (!names.length) return [];
  const { rows } = await r.query(
    `SELECT c.relname AS name, i.indisvalid AS valid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relname IN (${marks(names.length)})`,
    [r.schema, ...names],
  );
  return rows.filter((x) => !x.valid).map((x) => String(x.name));
}

/** An index build or constraint check under way in the background. */
interface Build {
  scope: string;
  /** Position among the operations of its step. */
  at: number;
  /** Unknown for a statement written by hand in an unusual form. */
  table?: string;
  index?: string;
  unique: boolean;
  job?: string;
}

type Ddl = Extract<Op, { ddl: string }>;

const INDEX = /^create (unique )?index async (?:if not exists )?(\w+) on (\w+) ?\(/i;
const CHECK = /^alter table async (\w+) validate constraint (\w+)$/i;
const ON_TABLE =
  /^(?:CREATE TABLE IF NOT EXISTS (\w+) \(|DROP TABLE IF EXISTS (\w+)$|ALTER TABLE (\w+) (?:ADD COLUMN IF NOT EXISTS|DROP COLUMN IF EXISTS|ALTER COLUMN \w+ SET DEFAULT|ADD CONSTRAINT) )/i;
const DROP_INDEX = /^drop index(?: if exists)? (\w+)$/i;
const FILL = /^update (\w+) set (\w+) = (?:-?[\d.]+|'') where \2 is null$/i;

const tableOf = (sql: string) =>
  ON_TABLE.exec(sql)
    ?.slice(1)
    .find((t) => t)
    ?.toLowerCase();

/** Which builds must finish before `op` runs. Unfamiliar statements wait for all. */
function blockers(op: Op): (b: Build) => boolean {
  const on =
    (table: string, parents: string[] = []) =>
    (b: Build) =>
      !b.table || b.table === table || (b.unique && parents.includes(b.table));
  if ('seed' in op) return on(op.seed);
  if ('fill' in op) return on(op.fill);
  if ('run' in op) {
    const m = FILL.exec(bare(op.run));
    return m ? on(m[1].toLowerCase()) : () => true;
  }
  if ('batch' in op) return () => true;
  const sql = bare(op.ddl);
  const dropped = DROP_INDEX.exec(sql)?.[1].toLowerCase();
  if (dropped) return (b) => !b.table || b.index === dropped;
  const table = tableOf(sql);
  if (!table) return () => true;
  // A foreign key may rest on a unique index.
  return on(
    table,
    [...sql.matchAll(/\breferences (\w+)/gi)].map((m) => m[1].toLowerCase()),
  );
}

/**
 * Migrates `scopes` in order. Where the adapter can, index builds of all scopes
 * run together and are waited for once.
 */
export async function migrateAll(
  a: Adapter,
  scopes: readonly Scope[],
  o: MigrateOptions = {},
): Promise<void> {
  if (a.migrateAll) return a.migrateAll(scopes, o);
  for (const s of scopes) {
    o.starting?.(s.scope);
    await a.migrate(s.scope, s.steps);
  }
}

/** Brings a database up to date, resumably. */
export class Migrator {
  private d = new Derivation();
  private ready = false;
  private seen = new Map<string, number>();
  private broken = false;
  private builds: Build[] = [];
  /** Scopes whose steps ran and wait only for builds. */
  private held = new Set<string>();
  constructor(private r: Runner) {}

  migrate(scope: string, steps: readonly Step[]) {
    return this.migrateAll([{ scope, steps }]);
  }

  /** Applies every scope, starting index builds as it goes and waiting for them once. */
  async migrateAll(scopes: readonly Scope[], o: MigrateOptions = {}) {
    if (this.broken) throw new Error('An earlier migration failed. Open the store again.');
    const todo = scopes.filter(({ scope, steps }) => {
      const had = this.seen.get(scope);
      if (had !== undefined && had !== steps.length)
        throw new Error(`${scope} was migrated already`);
      return had === undefined;
    });
    if (!todo.length) return;
    try {
      if (!this.ready) {
        for (const sql of INTERNAL) await this.r.query(sql);
        this.ready = true;
      }
      const { rows } = await this.r.query('SELECT scope, applied, target, done FROM migrations');
      const have = new Map((rows as Progress[]).map((p) => [p.scope, p]));
      for (const { scope, steps } of todo) {
        this.seen.set(scope, steps.length);
        const p = have.get(scope) ?? { scope, applied: 0, target: 0, done: 0 };
        if (Math.max(p.applied, p.target) > steps.length) throw newer(scope);
        if (!settled(p, steps.length)) o.starting?.(scope);
        await this.run(p, steps);
      }
      if (this.builds.length) o.waiting?.(this.builds.length);
      await this.settle();
    } catch (e) {
      // The replay in memory is now in an unknown state.
      this.broken = true;
      throw e;
    }
  }

  private save(scope: string, applied: number, target: number, done: number) {
    return this.r.query(
      'INSERT INTO migrations (scope, applied, target, done) VALUES (?, ?, ?, ?) ON CONFLICT (scope) DO UPDATE SET applied = excluded.applied, target = excluded.target, done = excluded.done',
      [scope, applied, target, done],
    );
  }

  /** Waits for the builds `which` picks and records the scopes that waited for them. */
  private async settle(which: (b: Build) => boolean = () => true) {
    const { r } = this;
    const these = this.builds.filter(which);
    if (!these.length) return;
    await waitForJobs(
      r,
      these.flatMap((b) => (b.job ? [b.job] : [])),
    );
    const indexes = these.flatMap((b) => (b.index ? [b.index] : []));
    let bad = await invalid(r, indexes);
    if (these.some((b) => !b.job && b.index && bad.includes(b.index))) {
      // An earlier, interrupted run may have left these builds going.
      await waitForLeftovers(r);
      bad = await invalid(r, bad);
    }
    if (bad.length) throw new Error(`Index ${bad[0]} is invalid. Drop it and migrate again.`);
    this.builds = this.builds.filter((b) => !these.includes(b));
    const free = [...this.held].filter((s) => !this.builds.some((b) => b.scope === s));
    if (!free.length) return;
    await r.query(
      `UPDATE migrations SET applied = target, done = 0 WHERE scope IN (${marks(free.length)})`,
      free,
    );
    for (const s of free) this.held.delete(s);
  }

  private async ddl(op: Ddl, scope: string, at: number) {
    const { r } = this;
    if (op.constraint) {
      const { rows } = await r.query(
        'SELECT 1 AS x FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relname = ? AND k.conname = ?',
        [r.schema, ...op.constraint],
      );
      if (rows.length) return;
    }
    const sql = bare(op.ddl);
    const check = CHECK.exec(sql);
    const background = r.flavor === 'dsql' && (!!op.index || !!check);
    if (!background) await this.settle(blockers(op));
    else if (op.index) await this.settle((b) => b.index === op.index);
    let rows: Record<string, any>[];
    try {
      try {
        ({ rows } = await r.query(op.ddl));
      } catch (e) {
        // Should DSQL turn away one build too many, let the others finish first.
        const crowded =
          isStoreError(e, 'limit', 'conflict', 'unavailable') ||
          /too many|concurren|throttl|quota/i.test(String((e as Error).message));
        if (!background || !this.builds.length || !crowded) throw e;
        await this.settle();
        ({ rows } = await r.query(op.ddl));
      }
    } catch (e) {
      if (op.constraint && code(e) === '42710') return;
      throw e;
    }
    if (r.flavor !== 'dsql') return;
    const job: string | undefined = rows[0]?.job_id;
    if (op.index) {
      const m = INDEX.exec(sql);
      this.builds.push({
        scope,
        at,
        table: m?.[3].toLowerCase(),
        index: op.index,
        unique: !!m?.[1],
        job,
      });
    } else if (job && check)
      this.builds.push({ scope, at, table: check[1].toLowerCase(), unique: false, job });
    else if (job) await waitForJobs(r, [job]);
  }

  private async apply(op: Op, scope: string, at: number) {
    const { r } = this;
    if ('ddl' in op) return this.ddl(op, scope, at);
    await this.settle(blockers(op));
    if ('run' in op) {
      await r.query(op.run);
      return;
    }
    if ('batch' in op) {
      let n: number;
      do n = (await r.query(op.batch, [BUDGET.db.batchRows])).changes;
      while (n > 0);
      return;
    }
    if ('fill' in op) {
      const { fill, key, column, value } = op;
      const one = `(${key.map((k) => `${k} = ?`).join(' AND ')})`;
      for (;;) {
        const { rows } = await r.query(
          `SELECT ${key.join(', ')} FROM ${fill} WHERE ${column} IS NULL LIMIT ?`,
          [Math.min(BUDGET.db.batchRows, 200)],
        );
        if (!rows.length) return;
        await r.query(
          `UPDATE ${fill} SET ${column} = ${value} WHERE ${column} IS NULL AND (${rows.map(() => one).join(' OR ')})`,
          rows.flatMap((row) => key.map((k) => row[k] as Value)),
        );
      }
    }
    const cols = Object.keys(op.rows[0]);
    for (const part of chunks(op.rows, cols.length)) {
      const sql = `INSERT INTO ${op.seed} (${cols.join(', ')}) VALUES ${part.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')}`;
      const params = part.flatMap((row) => cols.map((c) => row[c]));
      if (op.key) await r.query(`${sql} ON CONFLICT DO NOTHING`, params);
      else
        await r.atomic(async (q) => {
          if (!(await q(`SELECT 1 AS x FROM ${op.seed} LIMIT 1`)).rows.length) await q(sql, params);
        });
    }
  }

  /** Runs one unit of work. With `hold`, its builds may finish after it returns. */
  private async work(
    scope: string,
    ops: Op[],
    from: number,
    to: number,
    done: number,
    hold: boolean,
  ) {
    const first = () => this.builds.find((b) => b.scope === scope)?.at;
    let saved = done;
    for (let i = done; i < ops.length; i++) {
      await this.apply(ops[i], scope, i);
      // Progress stops short of unfinished builds, so a rerun checks them.
      const upTo = first() ?? i + 1;
      if (i < ops.length - 1 && upTo > saved) {
        await this.save(scope, from, to, upTo);
        saved = upTo;
      }
    }
    if (first() !== undefined) {
      this.held.add(scope);
      if (!hold) await this.settle((b) => b.scope === scope);
    } else await this.save(scope, to, to, 0);
  }

  private async run(p: Progress, steps: readonly Step[]) {
    const { r, d } = this;
    const { scope } = p;
    let { applied, done } = p;
    if (applied === 0 && steps.length) {
      const target = p.target || steps.length;
      const ops = d.baseline(steps.slice(0, target), r.flavor);
      if (!p.target) await this.save(scope, 0, target, 0);
      await this.work(scope, ops, 0, target, done, target === steps.length);
      applied = target;
      done = 0;
    } else d.skip(steps.slice(0, applied));
    for (; applied < steps.length; applied++, done = 0) {
      const ops = d.step(steps[applied], r.flavor, `${scope}[${applied}]`);
      // Mark the step as begun before its first statement, so that an older build
      // sees a step cut short and finishing it can set `applied` from `target`.
      if (ops.length && !done && p.target <= applied)
        await this.save(scope, applied, applied + 1, 0);
      await this.work(scope, ops, applied, applied + 1, done, applied === steps.length - 1);
    }
  }

  close() {
    this.d.close();
  }
}
