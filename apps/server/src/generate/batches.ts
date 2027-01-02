// Batches of generated days: past days with the one-time budget that pays for
// them, and upcoming days requested on demand.
import type {
  BackfillBatch,
  BackfillBatchStatus,
  GeneratorKind,
  RequestFailure,
} from 'zolvery/platform';
import { MICROS } from '../assist/provider';
import { BUDGET } from '../core/config';
import { createLedger, ledgerSql } from '../core/ledger';
import type { Store } from '../core/store';

export const BATCHES_SQL = `${ledgerSql('backfill')}
CREATE TABLE generate_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,
  series TEXT NOT NULL,
  count INTEGER NOT NULL,
  made INTEGER NOT NULL DEFAULT 0,
  ceiling INTEGER NOT NULL,
  spent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  replace_open INTEGER NOT NULL DEFAULT 0,
  fails INTEGER NOT NULL DEFAULT 0,
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  next INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE INDEX generate_batches_game ON generate_batches (game, series);
CREATE INDEX generate_batches_running ON generate_batches (id) WHERE status = 'running';
ALTER TABLE generate_days ADD COLUMN batch INTEGER;
ALTER TABLE generate_days ADD COLUMN hash TEXT;
CREATE INDEX generate_days_batch ON generate_days (batch, key) WHERE batch IS NOT NULL;
CREATE INDEX generate_days_hash ON generate_days (game, hash) WHERE hash IS NOT NULL;
`;

/** Batches of upcoming days requested on demand. `kind` is null for past days. */
export const REQUESTS_SQL = `ALTER TABLE generate_batches ADD COLUMN kind TEXT;
ALTER TABLE generate_batches ADD COLUMN requester TEXT;
ALTER TABLE generate_batches ADD COLUMN failed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE generate_batches ADD COLUMN failures TEXT;
`;

/** Requests by makers, paid with credits, and requests for one chosen day. */
export const MAKERS_SQL = `ALTER TABLE generate_batches ADD COLUMN asked TEXT;
ALTER TABLE generate_batches ADD COLUMN day TEXT;
ALTER TABLE generate_batches ADD COLUMN credits INTEGER NOT NULL DEFAULT 0;
`;

/** What a maker asked for. */
export interface Asked {
  prompt: string;
  /** Content to model new puzzles on. */
  example: unknown;
}
export const askedOf = (b: BatchRow): Asked | null => (b.asked ? JSON.parse(b.asked) : null);

const PAST = 'kind IS NULL';
const B = BUDGET.backfill;
const micros = (d: number) => Math.round(d * MICROS);
const dollars = (m: number) => m / MICROS;

export interface BatchRow {
  id: number;
  game: string;
  series: string;
  count: number;
  made: number;
  /** Micro-dollars, as is `spent`. */
  ceiling: number;
  spent: number;
  status: BackfillBatchStatus;
  replace_open: number;
  /** Failed days in a row. */
  fails: number;
  /** Tries at the current day. */
  tries: number;
  error: string | null;
  next: number;
  at: number;
  /** What makes a request's instances. Null for a batch of past days. */
  kind: GeneratorKind | null;
  /** The account that asked. */
  requester: string | null;
  failed: number;
  /** The latest `RequestFailure`s as JSON, newest first. */
  failures: string | null;
  /** `Asked` as JSON, for a request the game's owner pays for. */
  asked: string | null;
  /** The one day a request fills. */
  day: string | null;
  /** AI credits the owner paid. */
  credits: number;
}

export const failuresOf = (b: BatchRow): RequestFailure[] =>
  b.failures ? JSON.parse(b.failures) : [];

export async function createBatches(store: Store, budget: number) {
  const get = async (id: number) =>
    store.get<BatchRow>('SELECT * FROM generate_batches WHERE id = ?', id);
  const sum = async (column: 'spent' | 'made', game: string) =>
    (await store.get<{ n: number }>(
      `SELECT coalesce(sum(${column}), 0) AS n FROM generate_batches WHERE game = ? AND ${PAST}`,
      game,
    ))!.n;

  const ledger = await createLedger(store, Date.now, {
    name: 'backfill',
    cap: micros(budget),
    owner: 'account',
    ownerValue: '?',
    once: true,
    async allows(owner, used, more) {
      const b = await get(Number(owner));
      return (
        !!b &&
        b.status === 'running' &&
        used + more <= b.ceiling &&
        (await sum('spent', b.game)) + more <= micros(B.gameDollars)
      );
    },
    changed: async (owner, used) => {
      await store.run('UPDATE generate_batches SET spent = ? WHERE id = ?', used, Number(owner));
    },
  });

  const left = async () => {
    const s = await ledger.spend();
    return Math.max(0, s.cap - s.spent - s.reserved);
  };
  /** The most a new batch of `game` may spend, in micro-dollars. */
  const ceiling = async (game: string) =>
    Math.max(
      0,
      Math.min(
        micros(B.batchDollars),
        micros(B.gameDollars) - (await sum('spent', game)),
        await left(),
      ),
    );

  const view = async (b: BatchRow): Promise<BackfillBatch> => ({
    id: b.id,
    count: b.count,
    made: b.made,
    ceiling: dollars(b.ceiling),
    spent: dollars(b.spent),
    status: b.status,
    error: b.error,
    held: (await store.get<{ n: number }>(
      "SELECT count(*) AS n FROM generate_days WHERE batch = ? AND status = 'held'",
      b.id,
    ))!.n,
    ...(b.status === 'running' && b.next > Date.now() ? { resting: true as const } : {}),
  });

  const set = async (id: number, change: Partial<BatchRow>) => {
    const keys = Object.keys(change) as (keyof BatchRow)[];
    await store.run(
      `UPDATE generate_batches SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      ...keys.map((k) => change[k]!),
      id,
    );
  };

  return {
    ledger,
    get,
    set,
    view,
    ceiling,
    made: async (game: string) => sum('made', game),
    money: async (game: string) => ({
      ceiling: dollars(await ceiling(game)),
      spent: dollars(await sum('spent', game)),
      budget: B.gameDollars,
      left: dollars(await left()),
    }),
    list: async (game: string, series: string) =>
      store.all<BatchRow>(
        `SELECT * FROM generate_batches WHERE game = ? AND series = ? AND ${PAST} ORDER BY id DESC LIMIT ?`,
        game,
        series,
        B.batches,
      ),
    /** Running batches of past days, or running requests. */
    running: async (requests = false) =>
      store.all<BatchRow>(
        `SELECT * FROM generate_batches WHERE status = 'running' AND ${requests ? 'kind IS NOT NULL' : PAST} ORDER BY id`,
      ),
    requests: async () =>
      store.all<BatchRow>(
        'SELECT * FROM generate_batches WHERE kind IS NOT NULL AND asked IS NULL ORDER BY id DESC LIMIT ?',
        BUDGET.requests.shown,
      ),
    /** Requests the owner of `game` paid for, newest first. */
    requestsOf: async (game: string) =>
      store.all<BatchRow>(
        'SELECT * FROM generate_batches WHERE game = ? AND asked IS NOT NULL ORDER BY id DESC LIMIT ?',
        game,
        BUDGET.requests.makerKept,
      ),
    /** Forgets ended requests of a maker's game beyond those kept. */
    async trim(game: string) {
      const old = await store.all<{ id: number }>(
        `SELECT id FROM generate_batches WHERE game = ? AND asked IS NOT NULL AND status <> 'running'
         ORDER BY id DESC LIMIT 100 OFFSET ?`,
        game,
        BUDGET.requests.makerKept,
      );
      if (old.length)
        await store.run(
          'DELETE FROM generate_batches WHERE id IN (?)',
          old.map((r) => r.id),
        );
    },
    async dropAsked(game: string) {
      await store.run('DELETE FROM generate_batches WHERE game = ? AND asked IS NOT NULL', game);
    },
    async credit(id: number, n: number) {
      if (n > 0)
        await store.run('UPDATE generate_batches SET credits = credits + ? WHERE id = ?', n, id);
    },
    async add(
      game: string,
      series: string,
      count: number,
      most: number,
      replace: boolean,
      asked?: { kind: GeneratorKind; requester: string | null; asked?: Asked; day?: string },
    ) {
      return (await store.get<BatchRow>(
        `INSERT INTO generate_batches (game, series, count, ceiling, status, replace_open, at, kind, requester, asked, day)
         VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?) RETURNING *`,
        game,
        series,
        count,
        most,
        replace ? 1 : 0,
        Date.now(),
        asked?.kind ?? null,
        asked?.requester ?? null,
        asked?.asked ? JSON.stringify(asked.asked) : null,
        asked?.day ?? null,
      ))!;
    },
    /** Counts one instance given up on. */
    failure(b: BatchRow, f: RequestFailure): Partial<BatchRow> {
      if (!b.kind) return {};
      return {
        failed: b.failed + 1,
        failures: JSON.stringify([f, ...failuresOf(b)].slice(0, BUDGET.requests.kept)),
      };
    },
    /** Adds what a request cost. */
    async charge(id: number, cost: number) {
      await store.run('UPDATE generate_batches SET spent = spent + ? WHERE id = ?', cost, id);
    },
    async forget(requester: string) {
      await store.run(
        'DELETE FROM generate_batches WHERE requester = ? AND asked IS NOT NULL',
        requester,
      );
      await store.run(
        'UPDATE generate_batches SET requester = NULL WHERE requester = ?',
        requester,
      );
    },
    /** False when the batch had already ended. */
    async stop(id: number, error: string) {
      const { changes } = await store.run(
        "UPDATE generate_batches SET status = 'stopped', error = ?, next = 0 WHERE id = ? AND status = 'running'",
        error,
        id,
      );
      return changes > 0;
    },
  };
}
