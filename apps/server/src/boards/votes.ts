import { createHash, randomUUID } from 'node:crypto';
import { dayOfPeriod, isJudged } from 'zolvery/platform';
import { isDay, type Json, periodEnd } from 'zolvery/runtime';
import { HttpError } from '../core/http';
import type { BoardRef, JudgedRanking } from '../core/ranking';
import { inBatches, insertRows, type Store, type Value } from '../core/store';
import { EXAMPLE, judged, marked, rules, SCORING, SPAN } from './judged';
import { REVIEWER, reactions } from './reactions';
import { goneOwn, HELD, PENDING, verdicts, WITHDRAWN } from './screened';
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

/** Each player's first entry in a period is voted on. One vote per voter per entry. */
export function votes(store: Store, now = () => Date.now()): JudgedRanking {
  const tally = '(SELECT count(*) FROM board_votes WHERE entry = board_entries.id)';
  const sum =
    '(SELECT coalesce(sum(value), 0) * 1.0 FROM board_votes WHERE entry = board_entries.id)';
  const score = `(CASE ${SCORING(tally, sum)} WHEN average = 1 AND ${tally} > 0 THEN ${sum} / ${tally} ELSE ${sum} END)`;
  const tie = `(CASE WHEN average >= 1 THEN ${tally} ELSE 0 END)`;
  const recount = async (ids: string[]) => {
    if (!ids.length) return;
    await store.run(
      `UPDATE board_entries SET votes = ${tally}, total = ${sum}, score = ${score}, tie = ${tie},
         rank_score = 0 - ${score}, rank_tie = 0 - ${tie}
       WHERE id IN (?)`,
      ids,
    );
  };
  const unvote = async (voter: string, limit?: number) => {
    const ids = (
      await store.all<{ entry: string }>(
        `DELETE FROM board_votes WHERE voter = ?${limit ? ' AND entry IN (SELECT entry FROM board_votes WHERE voter = ? LIMIT ?)' : ''} RETURNING entry`,
        voter,
        ...(limit ? [voter, limit] : []),
      )
    ).map((v) => v.entry);
    await recount(ids);
    return ids.length;
  };

  const cast = async (r: BoardRef, voter: string) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM board_votes v JOIN board_entries e ON e.id = v.entry
       WHERE v.voter = ? AND e.game = ? AND e.board = ? AND e.period = ?`,
      voter,
      ...key(r),
    ))!.n;

  const shape = (row: any, r: BoardRef) => ({
    player: row.player,
    name: row.name,
    value: row.score,
    entry: JSON.parse(row.entry),
    votes: row.votes,
    ...(isJudged(r.board) ? { id: row.id, sum: row.total } : {}),
    ...marked(row.player),
  });
  const { apply: enter, cast: judge, ...rounds } = judged(store, { now, recount, shape });
  const table = standings(store, {
    name: 'board_entries',
    votes: (r) => rules(r).minimum,
    unranked: 'house',
    columns: ['name', 'entry', 'votes', 'id', 'total'],
    shape,
  });

  return {
    ...table,
    ...rounds,

    async find(r, player) {
      const held = await table.find(r, player);
      if (!held || !isJudged(r.board)) return held;
      const row = await store.get<{ id: string; hidden: number }>(
        `SELECT id, hidden FROM board_entries WHERE ${WHERE} AND player = ?`,
        ...key(r),
        player,
      );
      // What its author withdrew is gone for moderators too.
      if (!row || row.hidden === WITHDRAWN) return null;
      return {
        ...held,
        id: row.id,
        ...(row.hidden === HELD || row.hidden === PENDING ? { held: true as const } : {}),
      };
    },

    async hide(r, player, hidden) {
      if (!isJudged(r.board)) return table.hide(r, player, hidden);
      return store.tx(async () => {
        const row = await store.get<{ id: string }>(
          `UPDATE board_entries SET hidden = ? WHERE ${WHERE} AND player = ? AND hidden != ${WITHDRAWN}
           RETURNING id`,
          hidden ? 1 : 0,
          ...key(r),
          player,
        );
        // Reports don't hold back what a moderator restored.
        if (row && !hidden) await reactions(store, now).put(row.id, REVIEWER, 'cleared');
        return !!row;
      });
    },

    async apply(r) {
      if (isJudged(r.board)) return enter(r);
      const v = rules(r);
      const rows: Record<string, Value>[] = [];
      const add = (player: string, name: string, entry: Json) =>
        rows.push({
          id: randomUUID(),
          game: r.game,
          board: r.board.id,
          period: r.period,
          player,
          name,
          entry: JSON.stringify(entry),
          average: v.tally === 'average' ? 1 : 0,
          mix: Math.floor(Math.random() * SPAN),
          at: now(),
        });
      const day = dayOfPeriod(r.period);
      const checked = verdicts(isDay(day) ? periodEnd(r.board.period, Date.parse(day)) : null);
      for (const e of r.entries) {
        if (e.kind !== 'votes' || e.entry === null) continue;
        add(e.player, e.name ?? 'Player', e.entry);
        checked.note(rows[rows.length - 1], e);
        for (const [i, x] of (e.examples ?? []).entries()) add(`${EXAMPLE}${i}`, 'Example', x);
      }
      checked.fill(rows);
      await insertRows(store, 'board_entries', rows, { ignore: true });
      await checked.store(store);
    },

    async ballot(r, voter, limit, review, skip) {
      const v = rules(r);
      const who = voter ?? '';
      const own = await store.get<{ id: string; entry: string; votes: number; hidden: number }>(
        `SELECT id, entry, votes, hidden FROM board_entries WHERE ${WHERE} AND player = ?`,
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
               AND e.${SHOWN} AND e.player NOT IN (?)
               AND ${rated ? 'v.value IS NOT NULL' : 'v.value IS NULL AND e.votes < ?'}
             ORDER BY CASE WHEN substr(e.player, 1, ${EXAMPLE.length}) = '${EXAMPLE}' THEN 1 ELSE 0 END,
               CASE WHEN e.votes >= ? THEN 1 ELSE 0 END, (e.mix + ?) % ${SPAN}, e.id LIMIT ?`,
            who,
            ...key(r),
            who,
            skipped,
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
        ...(own?.hidden ? await goneOwn(store, own) : {}),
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
      if (v.style) return judge(r, voter, id, value);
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
        // Two votes of one voter at once must not both pass the limit.
        await store.guard(`votes:${key(r).join(':')}:${voter}`);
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
        await recount([id]);
      });
    },

    async forget(player) {
      await store.tx(async () => {
        await store.run('DELETE FROM board_entries WHERE player = ?', player);
        await store.run('DELETE FROM board_ballots WHERE voter = ?', player);
        await reactions(store, now).forget(player);
        await unvote(player);
      });
    },

    async drain(player) {
      const theirs = 'SELECT id FROM board_entries WHERE player = ?';
      await reactions(store, now).drain(player);
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_votes WHERE (entry, voter) IN
               (SELECT entry, voter FROM board_votes WHERE entry IN (${theirs}) LIMIT ?)`,
              player,
              limit,
            )
          ).changes,
      );
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_entries WHERE id IN (${theirs} LIMIT ?)`,
              player,
              limit,
            )
          ).changes,
        { size: 100 },
      );
      // Each vote removed also changes its entry.
      await inBatches(store, (limit) => unvote(player, limit), { size: 200 });
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_ballots WHERE (game, board, period, voter) IN
               (SELECT game, board, period, voter FROM board_ballots WHERE voter = ? LIMIT ?)`,
              player,
              limit,
            )
          ).changes,
      );
    },
  };
}
