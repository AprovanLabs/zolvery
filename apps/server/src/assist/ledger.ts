// The daily AI budget, kept in SQLite in micro-dollars.
import { AI_DAILY_CAP, AI_MAKER_SHARE } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import type { Store } from '../core/store';
import { MICROS } from './provider';

export const LEDGER_SQL = `
CREATE TABLE assist_spend (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  player TEXT REFERENCES players (id) ON DELETE SET NULL,
  reserved INTEGER NOT NULL,
  cost INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX assist_spend_day ON assist_spend (day);
CREATE INDEX assist_spend_player ON assist_spend (player);
CREATE TABLE assist_cap (id INTEGER PRIMARY KEY CHECK (id = 1), cap INTEGER NOT NULL);
`;

export const HARD_CAP = AI_DAILY_CAP * MICROS;
const KEEP_MS = 90 * 86_400_000;

export interface Spend {
  cap: number;
  spent: number;
  reserved: number;
  calls: number;
}

/** Which limit a call would pass: everyone's or the maker's own. */
export type Shortfall = 'all' | 'share';

export function createLedger(store: Store, now = () => Date.now()) {
  const cap = () =>
    Math.min(HARD_CAP, store.get<{ cap: number }>('SELECT cap FROM assist_cap')?.cap ?? HARD_CAP);

  const spend = (day = platformDay(now())): Spend => ({
    cap: cap(),
    ...store.get<Omit<Spend, 'cap'>>(
      `SELECT coalesce(sum(cost), 0) AS spent,
         coalesce(sum(CASE WHEN cost IS NULL THEN reserved END), 0) AS reserved,
         count(*) AS calls
       FROM assist_spend WHERE day = ?`,
      day,
    )!,
  });

  /** What stops `player` from holding `micros` on `day`, if anything. */
  function short(player: string, micros: number, day = platformDay(now())): Shortfall | null {
    const s = spend(day);
    if (s.cap === 0 || s.spent + s.reserved + micros > s.cap) return 'all';
    const { used } = store.get<{ used: number }>(
      'SELECT coalesce(sum(coalesce(cost, reserved)), 0) AS used FROM assist_spend WHERE day = ? AND player = ?',
      day,
      player,
    )!;
    // A maker's first call of the day may pass the share, so a low cap or a
    // costly model still allows one.
    return used > 0 && used + micros > s.cap * AI_MAKER_SHARE ? 'share' : null;
  }

  // Calls cut off by a restart may have been billed.
  store.run('UPDATE assist_spend SET cost = reserved WHERE cost IS NULL');

  return {
    spend,
    short: (player: string, micros: number) => short(player, micros),
    setCap(micros: number) {
      if (!Number.isInteger(micros) || micros < 0 || micros > HARD_CAP)
        throw new RangeError('Cap out of range');
      store.run('INSERT OR REPLACE INTO assist_cap VALUES (1, ?)', micros);
    },
    /** Holds `micros` for one call. Null when that would pass today's cap or the maker's share. */
    reserve(player: string, micros: number): number | null {
      if (!Number.isSafeInteger(micros) || micros < 0) throw new RangeError('Bad reservation');
      return store.tx(() => {
        const t = now();
        const day = platformDay(t);
        if (short(player, micros, day)) return null;
        store.run('DELETE FROM assist_spend WHERE at < ?', t - KEEP_MS);
        store.run(
          `INSERT INTO assist_spend (day, player, reserved, at)
           VALUES (?, (SELECT id FROM players WHERE id = ?), ?, ?)`,
          day,
          player,
          micros,
          t,
        );
        return store.get<{ id: number }>('SELECT last_insert_rowid() AS id')!.id;
      });
    },
    /** Records what a call cost. Null charges the whole reservation. */
    settle(id: number, cost: number | null) {
      const known = cost !== null && Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost) : null;
      store.run(
        'UPDATE assist_spend SET cost = coalesce(?, reserved) WHERE id = ? AND cost IS NULL',
        known,
        id,
      );
    },
  };
}
export type Ledger = ReturnType<typeof createLedger>;
