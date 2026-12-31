import { BUDGET } from '../config';
import { Derivation, type Flavor, type Op, type Scope } from './schema';
import type { Value } from './sql';
import { newer } from './sqlite';
import { chunks, pause, type Step } from './store';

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

async function waitForJob(r: Runner, job: string) {
  const end = Date.now() + BUDGET.db.buildMs;
  for (let wait = 200; ; wait = Math.min(wait * 2, 5000)) {
    const { rows } = await r.query('SELECT status, details FROM sys.jobs WHERE job_id = ?', [job]);
    const job0 = rows[0];
    if (!job0 || job0.status === 'completed') return;
    if (job0.status === 'failed') throw new Error(`DSQL job ${job} failed: ${job0.details}`);
    if (Date.now() > end) throw new Error(`DSQL job ${job} is still running. Try again later.`);
    await pause(wait);
  }
}

async function indexValid(r: Runner, name: string): Promise<boolean | null> {
  const { rows } = await r.query(
    'SELECT i.indisvalid AS valid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relname = ?',
    [r.schema, name],
  );
  return rows.length ? !!rows[0].valid : null;
}

/** Index builds started and not yet waited for. */
type Builds = Map<string, string | undefined>;

async function settle(r: Runner, builds: Builds) {
  for (const job of builds.values()) if (job) await waitForJob(r, job);
  for (const [name, job] of builds) {
    if ((await indexValid(r, name)) !== false) continue;
    if (!job) {
      // An earlier, interrupted run may have left this build going.
      const { rows } = await r.query(
        "SELECT job_id FROM sys.jobs WHERE status IN ('submitted', 'processing')",
      );
      for (const j of rows) await waitForJob(r, j.job_id).catch(() => {});
      if (await indexValid(r, name)) continue;
    }
    throw new Error(`Index ${name} is invalid. Drop it and migrate again.`);
  }
  builds.clear();
}

async function ddl(r: Runner, op: Extract<Op, { ddl: string }>, builds: Builds) {
  if (op.constraint) {
    const { rows } = await r.query(
      'SELECT 1 AS x FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relname = ? AND k.conname = ?',
      [r.schema, ...op.constraint],
    );
    if (rows.length) return;
  }
  if (!op.index) await settle(r, builds);
  let rows: Record<string, any>[];
  try {
    ({ rows } = await r.query(op.ddl));
  } catch (e) {
    if (op.constraint && code(e) === '42710') return;
    throw e;
  }
  if (r.flavor !== 'dsql') return;
  const job: string | undefined = rows[0]?.job_id;
  if (op.index) builds.set(op.index, job);
  else if (job) await waitForJob(r, job);
}

async function apply(r: Runner, op: Op, builds: Builds) {
  if ('ddl' in op) return ddl(r, op, builds);
  await settle(r, builds);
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

/** Brings a database up to date, one scope at a time and resumably. */
export class Migrator {
  private d = new Derivation();
  private ready = false;
  private seen = new Map<string, number>();
  private broken = false;
  constructor(private r: Runner) {}

  async migrate(scope: string, steps: readonly Step[]) {
    if (this.broken) throw new Error('An earlier migration failed. Open the store again.');
    const had = this.seen.get(scope);
    if (had === steps.length) return;
    if (had !== undefined) throw new Error(`${scope} was migrated already`);
    this.seen.set(scope, steps.length);
    try {
      await this.run(scope, steps);
    } catch (e) {
      // The replay in memory is now in an unknown state.
      this.broken = true;
      throw e;
    }
  }

  private async run(scope: string, steps: readonly Step[]) {
    const { r, d } = this;
    if (!this.ready) {
      for (const sql of INTERNAL) await r.query(sql);
      this.ready = true;
    }
    const p = ((
      await r.query('SELECT scope, applied, target, done FROM migrations WHERE scope = ?', [scope])
    ).rows[0] as Progress | undefined) ?? { scope, applied: 0, target: 0, done: 0 };
    if (Math.max(p.applied, p.target) > steps.length) throw newer(scope);
    const save = (applied: number, target: number, done: number) =>
      r.query(
        'INSERT INTO migrations (scope, applied, target, done) VALUES (?, ?, ?, ?) ON CONFLICT (scope) DO UPDATE SET applied = excluded.applied, target = excluded.target, done = excluded.done',
        [scope, applied, target, done],
      );
    const work = async (ops: Op[], from: number, to: number, done: number) => {
      const builds: Builds = new Map();
      for (let i = done; i < ops.length; i++) {
        await apply(r, ops[i], builds);
        // Progress stops short of unfinished builds, so a rerun checks them.
        if (i < ops.length - 1 && !builds.size) await save(from, to, i + 1);
      }
      await settle(r, builds);
      await save(to, to, 0);
    };

    let { applied, done } = p;
    if (applied === 0 && steps.length) {
      const target = p.target || steps.length;
      const ops = d.baseline(steps.slice(0, target), r.flavor);
      if (!p.target) await save(0, target, 0);
      await work(ops, 0, target, done);
      applied = target;
      done = 0;
    } else d.skip(steps.slice(0, applied));
    for (; applied < steps.length; applied++, done = 0) {
      const ops = d.step(steps[applied], r.flavor, `${scope}[${applied}]`);
      await work(ops, applied, applied + 1, done);
    }
  }

  close() {
    this.d.close();
  }
}
