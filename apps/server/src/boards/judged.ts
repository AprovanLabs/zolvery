// Judged boards: vote boards with a style. Entries are dealt least judged first,
// votes are final and count only on dealt entries, and examples never rank.
import { randomUUID } from 'node:crypto';
import { dayOfPeriod, roundOf, sealed } from 'zolvery/platform';
import { entryProblem, type Json, type VoteManifest } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type {
  Ballot,
  BallotEntry,
  BoardRef,
  Finished,
  JudgedRanking,
  Ranked,
  VoteRanking,
} from '../core/ranking';
import { inBatches, insertRows, type Store, type Value } from '../core/store';
import { key, SHOWN, WHERE } from './standings';

/**
 * `average` also holds how a judged entry scores. `house` marks examples that
 * never rank. `offered` counts how often an entry was dealt.
 */
export const JUDGED_SQL = `
ALTER TABLE board_entries ADD COLUMN mid REAL NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN house INTEGER NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN offered INTEGER NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN closes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN grp TEXT NOT NULL DEFAULT '';
ALTER TABLE board_entries ADD COLUMN secret TEXT;
ALTER TABLE board_votes ADD COLUMN at INTEGER NOT NULL DEFAULT 0;
CREATE TABLE board_rounds (
  game TEXT NOT NULL, board TEXT NOT NULL, period TEXT NOT NULL, prompt TEXT NOT NULL,
  PRIMARY KEY (game, board, period)
);
CREATE TABLE board_ballots (
  game TEXT NOT NULL, board TEXT NOT NULL, period TEXT NOT NULL, voter TEXT NOT NULL,
  dealt TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, closes INTEGER NOT NULL,
  PRIMARY KEY (game, board, period, voter)
);
CREATE INDEX board_ballots_voter ON board_ballots (voter);
CREATE INDEX board_ballots_closes ON board_ballots (closes);
`;

export const SPAN = 1_000_000;
// Examples are held under ids no account can have.
export const EXAMPLE = '~example-';
export const marked = (player: string) =>
  player.startsWith(EXAMPLE) ? { example: true as const } : {};

export const rules = ({ board }: BoardRef) => {
  if (board.kind !== 'votes') throw new HttpError(400, "This leaderboard doesn't take votes");
  return board.votes;
};

const SMOOTH = 2;
const EVEN = 3;
/** Imaginary middling votes every entry starts with. */
const PRIOR = 3;

/** Cases for the score of a judged entry. */
export const SCORING = (n: string, sum: string) => {
  const lean = `(CASE WHEN 2 * ${sum} > ${n} THEN 2 * ${sum} - ${n} ELSE ${n} - 2 * ${sum} END)`;
  return `WHEN average = ${SMOOTH} THEN (${sum} + ${PRIOR} * mid) / (${n} + ${PRIOR})
    WHEN average = ${EVEN} THEN 1.0 - ${lean} / (${n} + ${PRIOR})`;
};

const E = `e.game = ? AND e.board = ? AND e.period = ?`;
const OPEN = `e.hidden = 0 AND e.${SHOWN}`;
const closesOf = (r: BoardRef) => roundOf(r.board as VoteManifest, dayOfPeriod(r.period))!.closes;
const shuffle = <T>(list: T[]) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

interface Row {
  id: string;
  player: string;
  entry: string;
  votes: number;
  total: number;
  grp: string;
  secret: string | null;
  mine?: number | null;
}

type Judging = Omit<JudgedRanking, keyof VoteRanking> & {
  apply(r: Finished): Promise<void>;
  cast(r: BoardRef, voter: string, id: string, value: number): Promise<void>;
};

export function judged(
  store: Store,
  {
    now,
    recount,
    shape,
  }: {
    now: () => number;
    recount: (ids: string[]) => Promise<void>;
    shape: (row: any, r: BoardRef) => Omit<Ranked, 'rank'>;
  },
): Judging {
  const own = async (r: BoardRef, voter: string | null) => {
    const row = voter
      ? await store.get<{ id: string; entry: string; votes: number; hidden: number }>(
          `SELECT id, entry, votes, hidden FROM board_entries WHERE ${WHERE} AND player = ?`,
          ...key(r),
          voter,
        )
      : undefined;
    const shown: Pick<Ballot, 'own' | 'ownVotes' | 'ownId' | 'ownHidden'> = !row
      ? { own: null }
      : row.hidden
        ? { own: null, ownHidden: true }
        : { own: JSON.parse(row.entry), ownVotes: row.votes, ownId: row.id };
    return { entered: !!row, shown };
  };

  const card = (r: BoardRef, row: Row): BallotEntry => {
    const mine = row.mine ?? null;
    return {
      id: row.id,
      entry: sealed(JSON.parse(row.entry)),
      mine,
      ...(mine !== null && rules(r).style === 'split' ? { votes: row.votes, sum: row.total } : {}),
      ...marked(row.player),
    };
  };

  /** The least judged entries `voter` hasn't judged. */
  const candidates = (
    r: BoardRef,
    voter: string,
    skip: ReadonlySet<string>,
    { house = 0, limit, under, cols = 'e.id, e.player, e.entry, e.votes, e.total' }: {
      house?: number;
      limit: number;
      under?: number;
      cols?: string;
    },
  ) => {
    const most = Math.min(under ?? Number.MAX_SAFE_INTEGER, rules(r).perEntry ?? Infinity);
    return store.all<Row>(
      `SELECT ${cols} FROM board_entries e
       WHERE ${E} AND ${OPEN} AND e.house = ? AND e.player != ? AND e.player NOT IN (?)
         AND e.votes < ?
         AND NOT EXISTS (SELECT 1 FROM board_votes v WHERE v.entry = e.id AND v.voter = ?)
       ORDER BY e.votes, e.offered, (e.mix + ?) % ${SPAN}, e.id LIMIT ?`,
      ...key(r),
      house,
      voter,
      [...skip],
      most,
      voter,
      Math.floor(Math.random() * SPAN),
      limit,
    );
  };

  const offer = (rows: { id: string }[]) =>
    rows.length
      ? store.run(
          'UPDATE board_entries SET offered = offered + 1 WHERE id IN (?)',
          rows.map((x) => x.id),
        )
      : null;

  const held = (r: BoardRef, voter: string) =>
    store.get<{ dealt: string; used: number }>(
      `SELECT dealt, used FROM board_ballots WHERE ${WHERE} AND voter = ?`,
      ...key(r),
      voter,
    );

  const rowsOf = async (r: BoardRef, ids: string[], skip: ReadonlySet<string> = new Set()) => {
    if (!ids.length) return [];
    const rows = await store.all<Row>(
      `SELECT e.id, e.player, e.entry, e.votes, e.total FROM board_entries e
       WHERE e.id IN (?) AND ${E} AND ${OPEN} AND e.player NOT IN (?)`,
      ids,
      ...key(r),
      [...skip],
    );
    return ids.flatMap((id) => rows.find((x) => x.id === id) ?? []);
  };

  const record = async (voter: string, votes: readonly { id: string; value: number }[]) => {
    if (!votes.length) return;
    const at = now();
    await insertRows(
      store,
      'board_votes',
      votes.map((v) => ({ entry: v.id, voter, value: v.value, at })),
      { ignore: true },
    );
    await recount(votes.map((v) => v.id));
  };

  return {
    async apply(r) {
      const v = rules(r);
      const even = v.style === 'split';
      const mid = (v.range[0] + v.range[1]) / 2;
      const score = even ? 1 : mid;
      const closes = closesOf(r);
      const rows: Record<string, Value>[] = [];
      const add = (
        player: string,
        name: string,
        entry: Json,
        more: { secret?: Json; group?: string } = {},
      ) =>
        rows.push({
          id: randomUUID(),
          game: r.game,
          board: r.board.id,
          period: r.period,
          player,
          name,
          entry: JSON.stringify(entry),
          average: even ? EVEN : SMOOTH,
          mid,
          score,
          rank_score: 0 - score,
          house: player.startsWith(EXAMPLE) ? 1 : 0,
          closes,
          grp: more.group ?? '',
          secret: more.secret == null ? null : JSON.stringify(more.secret),
          mix: Math.floor(Math.random() * SPAN),
          at: now(),
        });
      let prompt: Json | undefined;
      for (const e of r.entries) {
        // The engine refuses such entries. This covers matches that end another way.
        if (e.kind !== 'votes' || e.entry === null || entryProblem(e.entry)) continue;
        add(e.player, e.name ?? 'Player', e.entry, e);
        prompt ??= e.prompt;
        for (const [i, x] of (e.examples ?? []).entries()) add(`${EXAMPLE}${i}`, 'Example', x);
      }
      await insertRows(store, 'board_entries', rows, { ignore: true });
      if (prompt !== undefined)
        await store.run(
          'INSERT INTO board_rounds (game, board, period, prompt) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
          ...key(r),
          JSON.stringify(prompt),
        );
    },

    async prompt(r) {
      const row = await store.get<{ prompt: string }>(
        `SELECT prompt FROM board_rounds WHERE ${WHERE}`,
        ...key(r),
      );
      return row ? JSON.parse(row.prompt) : null;
    },

    async periodOf(game, board, id) {
      const row = await store.get<{ period: string }>(
        'SELECT period FROM board_entries WHERE id = ? AND game = ? AND board = ?',
        id,
        game,
        board,
      );
      return row?.period ?? null;
    },

    async mine(r, voter) {
      const { shown } = await own(r, voter);
      const rows =
        voter && rules(r).style === 'play'
          ? await store.all<Row>(
              `SELECT e.id, e.player, e.entry, e.votes, e.total, v.value AS mine
               FROM board_votes v JOIN board_entries e ON e.id = v.entry
               WHERE v.voter = ? AND ${E} AND ${OPEN} ORDER BY v.at DESC, e.id LIMIT ?`,
              voter,
              ...key(r),
              BUDGET.judging.judged,
            )
          : [];
      return { entries: rows.map((x) => card(r, x)), left: 0, ...shown };
    },

    async deal(r, voter, { anyone, skip, needy }) {
      const v = rules(r);
      const size = v.batch ?? 1;
      const least = v.style === 'pick' ? 2 : 1;
      return store.tx(async () => {
        const { entered, shown } = await own(r, voter);
        if (v.entrantsOnly && !anyone && !entered)
          return needy ? null : { entries: [], left: 0, own: null, locked: true as const };
        await store.guard(`votes:${key(r).join(':')}:${voter}`);
        const had = await held(r, voter);
        const left = Math.max(0, v.perPlayer - (had?.used ?? 0));
        const waiting = had ? await rowsOf(r, JSON.parse(had.dealt), skip) : [];
        if (left && waiting.length >= least)
          return { entries: waiting.map((x) => card(r, x)), left, ...shown };
        if (needy) {
          if (!left) return null;
          const need = await candidates(r, voter, skip, { limit: 1, under: v.minimum });
          if (!need.length) return null;
        }
        if (!left) return { entries: [], left, ...shown };
        const batch = await candidates(r, voter, skip, { limit: size });
        if (batch.length < size)
          batch.push(
            ...(await candidates(r, voter, skip, { house: 1, limit: size - batch.length })),
          );
        if (batch.length < least) return needy ? null : { entries: [], left, ...shown };
        shuffle(batch);
        await offer(batch);
        await store.run(
          `INSERT INTO board_ballots (game, board, period, voter, dealt, used, closes)
           VALUES (?, ?, ?, ?, ?, 0, ?)
           ON CONFLICT (game, board, period, voter) DO UPDATE SET dealt = excluded.dealt`,
          ...key(r),
          voter,
          JSON.stringify(batch.map((x) => x.id)),
          closesOf(r),
        );
        return { entries: batch.map((x) => card(r, x)), left, ...shown };
      });
    },

    async cast(r, voter, id, value) {
      const v = rules(r);
      const pick = v.style === 'pick';
      if (pick && value !== 1) throw new HttpError(400, 'Pick one entry');
      await store.tx(async () => {
        await store.guard(`votes:${key(r).join(':')}:${voter}`);
        const had = await held(r, voter);
        const ids: string[] = had ? JSON.parse(had.dealt) : [];
        if (!had || !ids.includes(id)) {
          const before = await store.get(
            'SELECT 1 FROM board_votes WHERE entry = ? AND voter = ?',
            id,
            voter,
          );
          throw before
            ? new HttpError(409, "You've already voted on that")
            : new HttpError(409, 'That entry is no longer on your ballot');
        }
        if (had.used >= v.perPlayer) throw new HttpError(409, "You've used all your votes");
        const rows = await rowsOf(r, ids);
        if (!rows.some((x) => x.id === id) || (pick && rows.length < 2))
          throw new HttpError(404, 'That entry is gone');
        await record(
          voter,
          rows.map((x) => ({ id: x.id, value: x.id === id ? value : 0 })),
        );
        await store.run(
          `UPDATE board_ballots SET dealt = '[]', used = used + 1 WHERE ${WHERE} AND voter = ?`,
          ...key(r),
          voter,
        );
      });
    },

    async rest(r, limit, first = '') {
      const rows = await store.all<any>(
        `SELECT e.id, e.player, e.name, e.entry, e.votes, e.total, e.score FROM board_entries e
         WHERE ${E} AND ${OPEN} AND e.house = 0 AND e.votes < ?
         ORDER BY CASE WHEN e.player = ? THEN 0 ELSE 1 END, e.votes DESC, e.at, e.id LIMIT ?`,
        ...key(r),
        rules(r).minimum,
        first,
        limit,
      );
      return rows.map((row) => ({ rank: 0, ...shape(row, r) }));
    },

    async choose(r, voter, skip) {
      const { count, each } = (r.board as VoteManifest).deal!;
      const rows = await candidates(r, voter, skip, {
        limit: each ? BUDGET.judging.pool : count,
        cols: 'e.id, e.grp',
      });
      const taken = new Map<string, number>();
      const ids: string[] = [];
      for (const x of rows) {
        if (ids.length >= count) break;
        const n = taken.get(x.grp) ?? 0;
        if (each && x.grp && n >= each) continue;
        taken.set(x.grp, n + 1);
        ids.push(x.id);
      }
      if (!ids.length) return [];
      const full = await store.all<Row>(
        'SELECT id, entry, grp, secret FROM board_entries WHERE id IN (?)',
        ids,
      );
      await offer(full);
      return shuffle(full).map((x) => ({
        id: x.id,
        entry: JSON.parse(x.entry),
        secret: x.secret === null ? null : JSON.parse(x.secret),
        group: x.grp,
      }));
    },

    async judge(r, voter, votes) {
      const [min, max] = rules(r).range;
      const fit = votes.filter((x) => Number.isInteger(x.value) && x.value >= min && x.value <= max);
      if (!fit.length) return;
      const rows = await rowsOf(
        r,
        fit.map((x) => x.id),
        new Set([voter]),
      );
      const there = new Set(rows.map((x) => x.id));
      await record(
        voter,
        fit.filter((x) => there.has(x.id)),
      );
    },

    async sweep(t) {
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_ballots WHERE (game, board, period, voter) IN
               (SELECT game, board, period, voter FROM board_ballots WHERE closes < ? LIMIT ?)`,
              t,
              limit,
            )
          ).changes,
      );
    },
  };
}
