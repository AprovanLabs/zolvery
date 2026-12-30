import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from '../core/http';
import type { BoardRef, VoteRanking } from '../core/ranking';
import type { Store } from '../core/store';
import { key, standings, WHERE } from './standings';

export const VOTES_SQL = `
CREATE TABLE board_entries (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL, board TEXT NOT NULL, period TEXT NOT NULL, player TEXT NOT NULL,
  name TEXT NOT NULL, entry TEXT NOT NULL, average INTEGER NOT NULL,
  votes INTEGER NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0, tie REAL NOT NULL DEFAULT 0,
  mix INTEGER NOT NULL, at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game, board, period, player)
);
CREATE INDEX board_entries_rank ON board_entries (game, board, period, hidden, score DESC, tie DESC, at, player);
CREATE INDEX board_entries_player ON board_entries (player);
CREATE TABLE board_votes (
  entry TEXT NOT NULL REFERENCES board_entries (id) ON DELETE CASCADE,
  voter TEXT NOT NULL, value INTEGER NOT NULL,
  PRIMARY KEY (entry, voter)
);
CREATE INDEX board_votes_voter ON board_votes (voter);
`;

const SPAN = 1_000_000;

const rules = ({ board }: BoardRef) => {
  if (board.kind !== 'votes') throw new HttpError(400, 'This board has no voting');
  return board.votes;
};

/** Each player's first entry in a period is voted on. One vote per voter per entry. */
export function votes(store: Store, now = () => Date.now()): VoteRanking {
  const recount = (id: string) => {
    store.run(
      `UPDATE board_entries SET
         (votes, total) = (SELECT count(*), coalesce(sum(value), 0) FROM board_votes WHERE entry = ?1)
       WHERE id = ?1`,
      id,
    );
    store.run(
      `UPDATE board_entries SET
         score = CASE WHEN average AND votes > 0 THEN total / votes ELSE total END,
         tie = CASE WHEN average THEN votes ELSE 0 END
       WHERE id = ?`,
      id,
    );
  };

  const cast = (r: BoardRef, voter: string) =>
    store.get<{ n: number }>(
      `SELECT count(*) AS n FROM board_votes v JOIN board_entries e ON e.id = v.entry
       WHERE v.voter = ? AND e.game = ? AND e.board = ? AND e.period = ?`,
      voter,
      ...key(r),
    )!.n;

  return {
    ...standings(store, {
      name: 'board_entries',
      filter: (r) => `votes >= ${Math.trunc(rules(r).minimum)}`,
      columns: 'name, entry, votes',
      shape: (row) => ({
        player: row.player,
        name: row.name,
        value: row.score,
        entry: JSON.parse(row.entry),
        votes: row.votes,
      }),
    }),

    apply(r) {
      const v = rules(r);
      for (const e of r.entries) {
        if (e.kind !== 'votes') continue;
        store.run(
          `INSERT OR IGNORE INTO board_entries (id, game, board, period, player, name, entry, average, mix, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          randomUUID(),
          ...key(r),
          e.player,
          e.name ?? 'Player',
          JSON.stringify(e.entry),
          v.tally === 'average' ? 1 : 0,
          Math.floor(Math.random() * SPAN),
          now(),
        );
      }
    },

    ballot(r, voter, limit) {
      const v = rules(r);
      const who = voter ?? '';
      const own = store.get<{ entry: string }>(
        `SELECT entry FROM board_entries WHERE ${WHERE} AND player = ? AND hidden = 0`,
        ...key(r),
        who,
      );
      // Each voter sees entries in their own stable order.
      const from = createHash('sha1').update(who).digest().readUInt32BE() % SPAN;
      const entries = store
        .all<any>(
          `SELECT e.id, e.entry, v.value AS mine FROM board_entries e
           LEFT JOIN board_votes v ON v.entry = e.id AND v.voter = ?
           WHERE e.game = ? AND e.board = ? AND e.period = ? AND e.player != ? AND e.hidden = 0
             AND (v.value IS NOT NULL OR e.votes < ?)
           ORDER BY (e.mix + ?) % ${SPAN}, e.id LIMIT ?`,
          who,
          ...key(r),
          who,
          v.perEntry ?? Number.MAX_SAFE_INTEGER,
          from,
          limit,
        )
        .map((row) => ({ id: row.id, entry: JSON.parse(row.entry), mine: row.mine }));
      return {
        entries,
        left: voter ? Math.max(0, v.perPlayer - cast(r, voter)) : 0,
        own: own ? JSON.parse(own.entry) : null,
      };
    },

    vote(r, voter, id, value) {
      const v = rules(r);
      const [min, max] = v.range;
      if (!Number.isInteger(value) || value < min || value > max)
        throw new HttpError(400, `Vote between ${min} and ${max}`);
      store.tx(() => {
        const e = store.get<any>(
          `SELECT player, votes FROM board_entries WHERE id = ? AND ${WHERE} AND hidden = 0`,
          id,
          ...key(r),
        );
        if (!e) throw new HttpError(404, 'That entry is gone');
        if (e.player === voter) throw new HttpError(403, "You can't vote for your own entry");
        const had = store.get('SELECT 1 FROM board_votes WHERE entry = ? AND voter = ?', id, voter);
        if (!had) {
          if (cast(r, voter) >= v.perPlayer) throw new HttpError(409, "You've used all your votes");
          if (v.perEntry !== undefined && e.votes >= v.perEntry)
            throw new HttpError(409, 'That entry has all the votes it needs');
        }
        store.run(
          `INSERT INTO board_votes VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value`,
          id,
          voter,
          value,
        );
        recount(id);
      });
    },

    forget(player) {
      store.tx(() => {
        const touched = store.all<{ entry: string }>(
          'SELECT entry FROM board_votes WHERE voter = ?',
          player,
        );
        store.run('DELETE FROM board_votes WHERE voter = ?', player);
        store.run('DELETE FROM board_entries WHERE player = ?', player);
        for (const t of touched) recount(t.entry);
      });
    },
  };
}
