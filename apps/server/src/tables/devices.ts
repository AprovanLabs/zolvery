// What the server keeps for matches players' devices run alone, and the
// limits on what it forwards between them.
import { BUDGET } from '../core/config';
import type { Store } from '../core/store';

/**
 * Who runs each device-run match, so a restart keeps it, and the latest copy
 * its host left. `disputed` stays after a match stops over a disagreement.
 */
export const DEVICES_SQL = `
CREATE TABLE table_leases (
  match TEXT PRIMARY KEY,
  tbl TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
  term INTEGER NOT NULL,
  host TEXT,
  floor INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0,
  saved_at INTEGER NOT NULL DEFAULT 0,
  save TEXT,
  disputed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX table_leases_tbl ON table_leases (tbl);
`;

export interface KeptLease {
  match: string;
  tbl: string;
  term: number;
  host: string | null;
  floor: number;
  saved: number;
  saved_at: number;
}

export function keptLeases(store: Store) {
  const cols = 'match, tbl, term, host, floor, saved, saved_at';
  return {
    add: async (match: string, table: string, term: number) => {
      await store.run(
        'INSERT INTO table_leases (match, tbl, term) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        match,
        table,
        term,
      );
    },
    get: async (match: string) =>
      (await store.get<KeptLease>(`SELECT ${cols} FROM table_leases WHERE match = ?`, match)) ??
      null,
    all: async () => store.all<KeptLease>(`SELECT ${cols} FROM table_leases WHERE disputed = 0`),
    hold: async (match: string, term: number, host: string | null, floor: number) => {
      await store.run(
        'UPDATE table_leases SET term = ?, host = ?, floor = ? WHERE match = ?',
        term,
        host,
        floor,
        match,
      );
    },
    save: async (match: string) =>
      (
        await store.get<{ save: string | null }>(
          'SELECT save FROM table_leases WHERE match = ?',
          match,
        )
      )?.save ?? null,
    async keep(match: string, seq: number, save: string, at: number) {
      await store.run(
        'UPDATE table_leases SET save = ?, saved = ?, saved_at = ? WHERE match = ?',
        save,
        seq,
        at,
        match,
      );
      let { n } = (await store.get<{ n: number }>(
        'SELECT coalesce(sum(octet_length(save)), 0) AS n FROM table_leases',
      ))!;
      if (n <= BUDGET.devices.savedBytes) return;
      const old = await store.all<{ match: string; n: number }>(
        `SELECT match, octet_length(save) AS n FROM table_leases
         WHERE save IS NOT NULL AND match != ? ORDER BY saved_at`,
        match,
      );
      for (const o of old) {
        if (n <= BUDGET.devices.savedBytes) break;
        await store.run('UPDATE table_leases SET save = NULL, saved = 0 WHERE match = ?', o.match);
        n -= o.n;
      }
    },
    drop: async (match: string) => {
      await store.run('DELETE FROM table_leases WHERE match = ?', match);
    },
    dispute: async (match: string) => {
      await store.run('UPDATE table_leases SET disputed = 1, save = NULL WHERE match = ?', match);
    },
    disputed: async (match: string) =>
      !!(await store.get('SELECT 1 FROM table_leases WHERE match = ? AND disputed = 1', match)),
    /** Forgets disputes of matches their tables moved past. */
    tidy: async () => {
      await store.run(
        `DELETE FROM table_leases WHERE disputed = 1 AND NOT EXISTS
         (SELECT 1 FROM tables t WHERE t.id = table_leases.tbl AND t.match = table_leases.match)`,
      );
    },
  };
}

/** A fixed window of pieces and characters. */
export function meter(pieces: number, chars: number, windowMs = 10_000) {
  let until = 0;
  let n = 0;
  let c = 0;
  return (size: number) => {
    const t = Date.now();
    if (t >= until) {
      until = t + windowMs;
      n = c = 0;
    }
    n++;
    c += size;
    return n <= pieces && c <= chars;
  };
}
