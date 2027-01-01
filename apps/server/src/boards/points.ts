import { type ManifestBoard, rankBy } from 'zolvery/runtime';
import type { Ranking } from '../core/ranking';
import { inBatches, type Store, type Value } from '../core/store';
import { key, standings, WHERE } from './standings';

export const POINTS_SQL = `
CREATE TABLE board_points (
  game TEXT NOT NULL, board TEXT NOT NULL, period TEXT NOT NULL, player TEXT NOT NULL,
  name TEXT NOT NULL, value REAL NOT NULL, tiebreak REAL NOT NULL,
  score REAL NOT NULL, tie REAL NOT NULL, at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game, board, period, player)
);
CREATE INDEX board_points_rank ON board_points (game, board, period, hidden, score DESC, tie DESC, at, player);
CREATE INDEX board_points_player ON board_points (player);
`;

type Score = Extract<ManifestBoard, { kind: 'score' }>;
interface Pair {
  value: number;
  tiebreak: number;
}

const sign = (b: Score) => (b.order === 'asc' ? -1 : 1);

/** Combines a player's earlier result with a new one. Null keeps the earlier one. */
export function combine(b: Score, old: Pair | undefined, next: Pair): Pair | null {
  if (!old) return next;
  switch (b.keep) {
    case 'first':
      return null;
    case 'latest':
      return next;
    case 'sum':
      return { value: old.value + next.value, tiebreak: old.tiebreak + next.tiebreak };
    case 'best': {
      const d = (next.value - old.value || next.tiebreak - old.tiebreak) * sign(b);
      return d > 0 ? next : null;
    }
  }
}

export function points(store: Store, now = () => Date.now()): Ranking {
  return {
    ...standings(store, {
      name: 'board_points',
      columns: ['name', 'value', 'tiebreak'],
      shape: ({ player, name, value, tiebreak }, { board }) => ({
        player,
        name,
        value,
        // `rankBy` signs the time by the board's order.
        ...(board.kind === 'score' && board.tiebreak === 'time'
          ? { time: Math.abs(tiebreak) }
          : {}),
      }),
    }),
    async apply(r) {
      const b = r.board;
      if (b.kind !== 'score') return;
      const entries = r.entries.filter((e) => e.kind !== 'votes');
      if (!entries.length) return;
      const held = new Map<string, Pair>(
        (
          await store.all<Pair & { player: string }>(
            `SELECT player, value, tiebreak FROM board_points WHERE ${WHERE} AND player IN (?)`,
            ...key(r),
            entries.map((e) => e.player),
          )
        ).map((p) => [p.player, p]),
      );
      const next = new Map<string, Value[]>();
      const s = sign(b);
      const t = now();
      for (const e of entries) {
        const out = combine(b, held.get(e.player), rankBy(b, e, r.durationMs));
        if (!out) continue;
        held.set(e.player, out);
        const score = out.value * s + 0;
        const tie = out.tiebreak * s + 0;
        next.set(e.player, [
          ...key(r),
          e.player,
          e.name ?? 'Player',
          out.value,
          out.tiebreak,
          score,
          tie,
          0 - score,
          0 - tie,
          t,
        ]);
      }
      if (!next.size) return;
      await store.run(
        `INSERT INTO board_points (game, board, period, player, name, value, tiebreak, score, tie, rank_score, rank_tie, at)
         VALUES ${[...next].map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}
         ON CONFLICT (game, board, period, player) DO UPDATE SET name = excluded.name, value = excluded.value,
         tiebreak = excluded.tiebreak, score = excluded.score, tie = excluded.tie,
         rank_score = excluded.rank_score, rank_tie = excluded.rank_tie, at = excluded.at`,
        ...[...next.values()].flat(),
      );
    },
    forget: async (player) => {
      await store.run('DELETE FROM board_points WHERE player = ?', player);
    },
    drain: async (player) => {
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_points WHERE (game, board, period, player) IN
               (SELECT game, board, period, player FROM board_points WHERE player = ? LIMIT ?)`,
              player,
              limit,
            )
          ).changes,
      );
    },
  };
}
