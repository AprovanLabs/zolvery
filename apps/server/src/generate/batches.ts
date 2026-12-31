// Batches of generated past days and the one-time budget that pays for them.
import type { BackfillBatch, BackfillBatchStatus } from 'zolvery/platform';
import { createLedger, ledgerSql } from '../assist/ledger';
import { MICROS } from '../assist/provider';
import { BUDGET } from '../core/config';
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
}

export function createBatches(store: Store, budget: number) {
  const get = (id: number) =>
    store.get<BatchRow>('SELECT * FROM generate_batches WHERE id = ?', id);
  const sum = (column: 'spent' | 'made', game: string) =>
    store.get<{ n: number }>(
      `SELECT coalesce(sum(${column}), 0) AS n FROM generate_batches WHERE game = ?`,
      game,
    )!.n;

  const ledger = createLedger(store, Date.now, {
    name: 'backfill',
    cap: micros(budget),
    owner: 'account',
    ownerValue: '?',
    once: true,
    allows(owner, used, more) {
      const b = get(Number(owner));
      return (
        !!b &&
        b.status === 'running' &&
        used + more <= b.ceiling &&
        sum('spent', b.game) + more <= micros(B.gameDollars)
      );
    },
    changed: (owner, used) =>
      void store.run('UPDATE generate_batches SET spent = ? WHERE id = ?', used, Number(owner)),
  });

  const left = () => {
    const s = ledger.spend();
    return Math.max(0, s.cap - s.spent - s.reserved);
  };
  /** The most a new batch of `game` may spend, in micro-dollars. */
  const ceiling = (game: string) =>
    Math.max(
      0,
      Math.min(micros(B.batchDollars), micros(B.gameDollars) - sum('spent', game), left()),
    );

  const view = (b: BatchRow): BackfillBatch => ({
    id: b.id,
    count: b.count,
    made: b.made,
    ceiling: dollars(b.ceiling),
    spent: dollars(b.spent),
    status: b.status,
    error: b.error,
    held: store.get<{ n: number }>(
      "SELECT count(*) AS n FROM generate_days WHERE batch = ? AND status = 'held'",
      b.id,
    )!.n,
    ...(b.status === 'running' && b.next > Date.now() ? { resting: true as const } : {}),
  });

  const set = (id: number, change: Partial<BatchRow>) => {
    const keys = Object.keys(change) as (keyof BatchRow)[];
    store.run(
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
    made: (game: string) => sum('made', game),
    money: (game: string) => ({
      ceiling: dollars(ceiling(game)),
      spent: dollars(sum('spent', game)),
      budget: B.gameDollars,
      left: dollars(left()),
    }),
    list: (game: string, series: string) =>
      store.all<BatchRow>(
        'SELECT * FROM generate_batches WHERE game = ? AND series = ? ORDER BY id DESC LIMIT ?',
        game,
        series,
        B.batches,
      ),
    running: () =>
      store.all<BatchRow>("SELECT * FROM generate_batches WHERE status = 'running' ORDER BY id"),
    add(game: string, series: string, count: number, most: number, replace: boolean) {
      store.run(
        `INSERT INTO generate_batches (game, series, count, ceiling, status, replace_open, at)
         VALUES (?, ?, ?, ?, 'running', ?, ?)`,
        game,
        series,
        count,
        most,
        replace ? 1 : 0,
        Date.now(),
      );
      return get(store.get<{ id: number }>('SELECT last_insert_rowid() AS id')!.id)!;
    },
    stop(id: number, error: string) {
      store.run(
        "UPDATE generate_batches SET status = 'stopped', error = ?, next = 0 WHERE id = ? AND status = 'running'",
        error,
        id,
      );
    },
  };
}
