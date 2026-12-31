import { createHash, randomUUID } from 'node:crypto';
import type { Json } from 'zolvery/runtime';
import { HttpError } from '../core/http';
import type { BoardRef, VoteRanking } from '../core/ranking';
import type { Store } from '../core/store';
import { marks } from '../matches/db';
import { key, SHOWN, standings, WHERE } from './standings';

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
// Examples are held under ids no account can have.
const EXAMPLE = '~example-';
const marked = (player: string) => (player.startsWith(EXAMPLE) ? { example: true as const } : {});

const rules = ({ board }: BoardRef) => {
  if (board.kind !== 'votes') throw new HttpError(400, "This leaderboard doesn't take votes");
  return board.votes;
};

/** Each player's first entry in a period is voted on. One vote per voter per entry. */
export function votes(store: Store, now = () => Date.now()): VoteRanking {
  const recount = async (id: string) => {
    await store.run(
      `UPDATE board_entries SET
         (votes, total) = (SELECT count(*), coalesce(sum(value), 0) FROM board_votes WHERE entry = ?)
       WHERE id = ?`,
      id,
      id,
    );
    await store.run(
      `UPDATE board_entries SET
         score = CASE WHEN average = 1 AND votes > 0 THEN total / votes ELSE total END,
         tie = CASE WHEN average = 1 THEN votes ELSE 0 END
       WHERE id = ?`,
      id,
    );
  };

  const cast = async (r: BoardRef, voter: string) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM board_votes v JOIN board_entries e ON e.id = v.entry
       WHERE v.voter = ? AND e.game = ? AND e.board = ? AND e.period = ?`,
      voter,
      ...key(r),
    ))!.n;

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
        ...marked(row.player),
      }),
    }),

    async apply(r) {
      const v = rules(r);
      const add = async (player: string, name: string, entry: Json) =>
        store.run(
          `INSERT INTO board_entries (id, game, board, period, player, name, entry, average, mix, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
          randomUUID(),
          ...key(r),
          player,
          name,
          JSON.stringify(entry),
          v.tally === 'average' ? 1 : 0,
          Math.floor(Math.random() * SPAN),
          now(),
        );
      for (const e of r.entries) {
        if (e.kind !== 'votes') continue;
        await add(e.player, e.name ?? 'Player', e.entry);
        for (const [i, x] of (e.examples ?? []).entries())
          await add(`${EXAMPLE}${i}`, 'Example', x);
      }
    },

    async ballot(r, voter, limit, review, skip) {
      const v = rules(r);
      const who = voter ?? '';
      const own = await store.get<{ entry: string; votes: number; hidden: number }>(
        `SELECT entry, votes, hidden FROM board_entries WHERE ${WHERE} AND player = ?`,
        ...key(r),
        who,
      );
      const locked = !!v.entrantsOnly && !own;
      // Each voter sees entries in their own stable order.
      const from = createHash('sha1').update(who).digest().readUInt32BE() % SPAN;
      const skipped = [...(skip ?? [])];
      const pick = async (rated: boolean) =>
        (
          await store.all<any>(
            `SELECT e.id, e.player, e.entry, v.value AS mine FROM board_entries e
             LEFT JOIN board_votes v ON v.entry = e.id AND v.voter = ?
             WHERE e.game = ? AND e.board = ? AND e.period = ? AND e.player != ? AND e.hidden = 0
               AND e.${SHOWN}${skipped.length ? ` AND e.player NOT IN (${marks(skipped)})` : ''}
               AND ${rated ? 'v.value IS NOT NULL' : 'v.value IS NULL AND e.votes < ?'}
             ORDER BY CASE WHEN substr(e.player, 1, ${EXAMPLE.length}) = '${EXAMPLE}' THEN 1 ELSE 0 END,
               CASE WHEN e.votes >= ? THEN 1 ELSE 0 END, (e.mix + ?) % ${SPAN}, e.id LIMIT ?`,
            who,
            ...key(r),
            who,
            ...skipped,
            ...(rated ? [] : [v.perEntry ?? Number.MAX_SAFE_INTEGER]),
            v.minimum,
            from,
            limit,
          )
        ).map((row) => ({
          id: row.id,
          entry: JSON.parse(row.entry),
          mine: row.mine,
          ...marked(row.player),
        }));
      const shown = own && !own.hidden ? own : undefined;
      return {
        entries: locked && !review ? [] : [...(await pick(false)), ...(await pick(true))],
        left: voter && !locked ? Math.max(0, v.perPlayer - (await cast(r, voter))) : 0,
        own: shown ? JSON.parse(shown.entry) : null,
        ...(shown ? { ownVotes: shown.votes } : {}),
        ...(locked ? { locked: true as const } : {}),
      };
    },

    owner: async (r, id) =>
      (
        await store.get<{ player: string }>(
          `SELECT player FROM board_entries WHERE id = ? AND ${WHERE}`,
          id,
          ...key(r),
        )
      )?.player ?? null,

    async vote(r, voter, id, value) {
      const v = rules(r);
      const [min, max] = v.range;
      if (!Number.isInteger(value) || value < min || value > max)
        throw new HttpError(400, `Vote between ${min} and ${max}`);
      await store.tx(async () => {
        const e = await store.get<any>(
          `SELECT player, votes FROM board_entries WHERE id = ? AND ${WHERE} AND hidden = 0 AND ${SHOWN}`,
          id,
          ...key(r),
        );
        if (!e) throw new HttpError(404, 'That entry is gone');
        if (e.player === voter) throw new HttpError(403, "You can't vote for your own entry");
        if (
          v.entrantsOnly &&
          !(await store.get(
            `SELECT 1 FROM board_entries WHERE ${WHERE} AND player = ?`,
            ...key(r),
            voter,
          ))
        )
          throw new HttpError(403, 'Add your own entry before voting');
        const had = await store.get(
          'SELECT 1 FROM board_votes WHERE entry = ? AND voter = ?',
          id,
          voter,
        );
        if (!had) {
          if ((await cast(r, voter)) >= v.perPlayer)
            throw new HttpError(409, "You've used all your votes");
          if (v.perEntry !== undefined && e.votes >= v.perEntry)
            throw new HttpError(409, 'That entry has all the votes it needs');
        }
        await store.run(
          `INSERT INTO board_votes (entry, voter, value) VALUES (?, ?, ?)
           ON CONFLICT (entry, voter) DO UPDATE SET value = excluded.value`,
          id,
          voter,
          value,
        );
        await recount(id);
      });
    },

    async forget(player) {
      await store.tx(async () => {
        const touched = await store.all<{ entry: string }>(
          'SELECT entry FROM board_votes WHERE voter = ?',
          player,
        );
        await store.run('DELETE FROM board_votes WHERE voter = ?', player);
        await store.run('DELETE FROM board_entries WHERE player = ?', player);
        for (const t of touched) await recount(t.entry);
      });
    },
  };
}
