// Judged boards: vote boards with a style. Entries are dealt least judged first,
// votes are final and count only on dealt entries, and examples never rank.
import { randomUUID } from 'node:crypto';
import { dayOfPeriod, previewOf, roundOf, sealed } from 'zolvery/platform';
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
import { inBatches, insertRows, inTransaction, type Store, type Value } from '../core/store';
import { authorLink, shareKey, unprompted, unreported } from './reactions';
import { key, SHOWN, WHERE } from './standings';

/**
 * `average` also holds how a judged entry scores. `house` is 1 on examples, which
 * never rank, and 2 on the row that holds a round's prompt, so one statement
 * stores them all. `offered` counts how often an entry was dealt.
 */
export const JUDGED_SQL = `
ALTER TABLE board_entries ADD COLUMN mid REAL NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN house INTEGER NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN offered INTEGER NOT NULL DEFAULT 0;
ALTER TABLE board_entries ADD COLUMN grp TEXT NOT NULL DEFAULT '';
ALTER TABLE board_entries ADD COLUMN secret TEXT;
CREATE INDEX board_entries_owed ON board_entries (at) WHERE board = '~owed';
ALTER TABLE board_votes ADD COLUMN at INTEGER NOT NULL DEFAULT 0;
CREATE TABLE board_ballots (
  game TEXT NOT NULL, board TEXT NOT NULL, period TEXT NOT NULL, voter TEXT NOT NULL,
  dealt TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, closes INTEGER NOT NULL,
  PRIMARY KEY (game, board, period, voter)
);
CREATE INDEX board_ballots_voter ON board_ballots (voter);
CREATE INDEX board_ballots_closes ON board_ballots (closes);
`;

export const SPAN = 1_000_000;
/** Values of `hidden` beside 1, which a moderator sets. Every query for shown entries skips them. */
export const HELD = 2;
export const WITHDRAWN = 3;
// Examples are held under ids no account can have.
export const EXAMPLE = '~example-';
const PROMPT = '~prompt';
/** Holds judgments a match left until `settle` counts them. No board id starts with `~`. */
const OWED = '~owed';
export const marked = (player: string) =>
  player.startsWith(EXAMPLE) || player === PROMPT ? { example: true as const } : {};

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
  // Whether judgments may be waiting. A restart can't know, so it looks once.
  let owed = true;
  let marks = 0;

  const own = async (r: BoardRef, voter: string | null) => {
    const row = voter
      ? await store.get<{
          id: string;
          entry: string;
          votes: number;
          hidden: number;
          share_key: string | null;
        }>(
          `SELECT id, entry, votes, hidden, share_key FROM board_entries
           WHERE ${WHERE} AND player = ?`,
          ...key(r),
          voter,
        )
      : undefined;
    const shown: Pick<Ballot, 'own' | 'ownVotes' | 'ownLink' | 'ownHidden' | 'ownGone'> = !row
      ? { own: null }
      : row.hidden
        ? {
            own: null,
            ownHidden: true,
            ...(row.hidden === HELD ? { ownGone: 'held' as const, ownLink: authorLink(row) } : {}),
            ...(row.hidden === WITHDRAWN ? { ownGone: 'withdrawn' as const } : {}),
          }
        : { own: JSON.parse(row.entry), ownVotes: row.votes, ownLink: authorLink(row) };
    return { entered: !!row, shown };
  };

  const card = (r: BoardRef, row: Row): BallotEntry => {
    const mine = row.mine ?? null;
    return {
      id: row.id,
      // Before judging, only the preview shows.
      entry: (mine === null ? previewOf : sealed)(JSON.parse(row.entry)),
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
    {
      house = 0,
      limit,
      under,
      cols = 'e.id, e.player, e.entry, e.votes, e.total',
    }: {
      house?: number;
      limit: number;
      under?: number;
      cols?: string;
    },
  ) => {
    const most = Math.min(under ?? Number.MAX_SAFE_INTEGER, rules(r).perEntry ?? Infinity);
    const apart = house ? unreported(voter) : unprompted(r, voter);
    return store.all<Row>(
      `SELECT ${cols} FROM board_entries e
       WHERE ${E} AND ${OPEN} AND e.house = ? AND e.player != ? AND e.player NOT IN (?)${apart.sql}
         AND e.votes < ?
         AND NOT EXISTS (SELECT 1 FROM board_votes v WHERE v.entry = e.id AND v.voter = ?)
       ORDER BY e.votes, e.offered, (e.mix + ?) % ${SPAN}, e.id LIMIT ?`,
      ...key(r),
      house,
      voter,
      [...skip],
      ...apart.args,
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

  const rowsOf = async (
    r: BoardRef,
    ids: string[],
    skip: ReadonlySet<string> = new Set(),
    voter?: string,
  ) => {
    if (!ids.length) return [];
    const apart = voter ? unprompted(r, voter) : { sql: '', args: [] };
    const rows = await store.all<Row>(
      `SELECT e.id, e.player, e.entry, e.votes, e.total FROM board_entries e
       WHERE e.id IN (?) AND ${E} AND ${OPEN} AND e.player NOT IN (?)${apart.sql}`,
      ids,
      ...key(r),
      [...skip],
      ...apart.args,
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
          house: player === PROMPT ? 2 : player.startsWith(EXAMPLE) ? 1 : 0,
          grp: more.group ?? '',
          secret: more.secret == null ? null : JSON.stringify(more.secret),
          mix: Math.floor(Math.random() * SPAN),
          at: now(),
          share_key: player.startsWith('~') ? null : shareKey(),
        });
      let prompt: Json | undefined;
      let owes = false;
      for (const e of r.entries) {
        if (e.kind !== 'votes') continue;
        const votes = (r.dealtFrom === undefined ? [] : (e.dealing ?? [])).flatMap((id, i) => {
          const value = e.judged?.[i];
          return value != null &&
            Number.isInteger(value) &&
            value >= v.range[0] &&
            value <= v.range[1]
            ? [[id, value]]
            : [];
        });
        if (votes.length) {
          add(e.player, r.board.id, votes as Json);
          Object.assign(rows[rows.length - 1], {
            board: OWED,
            period: `${r.match}:${r.dealtFrom}`,
            house: 3,
          });
          owes = true;
        }
        // The engine refuses such entries. This covers matches that end another way.
        if (e.entry === null || entryProblem(e.entry)) continue;
        add(e.player, e.name ?? 'Player', e.entry, e);
        prompt ??= e.prompt;
        for (const [i, x] of (e.examples ?? []).entries()) add(`${EXAMPLE}${i}`, 'Example', x);
      }
      if (prompt !== undefined) add(PROMPT, 'Prompt', prompt);
      await insertRows(store, 'board_entries', rows, { ignore: true });
      if (owes) {
        const mark = () => {
          owed = true;
          marks++;
        };
        mark();
        store.afterCommit(mark);
      }
    },

    async prompt(r) {
      const row = await store.get<{ entry: string }>(
        `SELECT entry FROM board_entries WHERE ${WHERE} AND player = ?`,
        ...key(r),
        PROMPT,
      );
      return row ? JSON.parse(row.entry) : null;
    },

    async periodOf(game, board, id) {
      const row = await store.get<{ period: string }>(
        'SELECT period FROM board_entries WHERE id = ? AND game = ? AND board = ? AND house < 2',
        id,
        game,
        board,
      );
      return row?.period ?? null;
    },

    async answered(r, voter, id) {
      const row = await store.get<Row>(
        `SELECT e.id, e.player, e.entry, e.votes, e.total, v.value AS mine
         FROM board_votes v JOIN board_entries e ON e.id = v.entry
         WHERE v.entry = ? AND v.voter = ? AND ${E}`,
        id,
        voter,
        ...key(r),
      );
      return row ? card(r, row) : null;
    },

    async mine(r, voter, skip) {
      const { shown } = await own(r, voter);
      const apart = unreported(voter ?? '');
      const rows =
        voter && rules(r).style === 'play'
          ? await store.all<Row>(
              `SELECT e.id, e.player, e.entry, e.votes, e.total, v.value AS mine
               FROM board_votes v JOIN board_entries e ON e.id = v.entry
               WHERE v.voter = ? AND ${E} AND ${OPEN} AND e.player NOT IN (?)${apart.sql}
               ORDER BY v.at DESC, e.id LIMIT ?`,
              voter,
              ...key(r),
              [...(skip ?? [])],
              ...apart.args,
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
        const waiting = had ? await rowsOf(r, JSON.parse(had.dealt), skip, voter) : [];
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
        const rows = await rowsOf(r, ids, undefined, voter);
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

    async rest(r, limit, first = '', examples = false) {
      const rows = await store.all<any>(
        `SELECT e.id, e.player, e.name, e.entry, e.votes, e.total, e.score FROM board_entries e
         WHERE ${E} AND ${OPEN} AND e.house = ? AND e.votes < ?
         ORDER BY CASE WHEN e.player = ? THEN 0 ELSE 1 END, e.votes DESC, e.at, e.id LIMIT ?`,
        ...key(r),
        examples ? 1 : 0,
        examples ? Number.MAX_SAFE_INTEGER : rules(r).minimum,
        first,
        limit,
      );
      return rows.map((row) => ({ rank: 0, ...shape(row, r) }));
    },

    entered: async (r, player) => (await own(r, player)).entered,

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

    async settle() {
      if (!owed) return;
      const seen = marks;
      const each = BUDGET.judging.settle;
      for (;;) {
        const n = await store.tx(async () => {
          const rows = await store.all<any>(
            `SELECT id, game, name, period, player, entry, at FROM board_entries
             WHERE board = '${OWED}' ORDER BY at LIMIT ?`,
            each,
          );
          if (!rows.length) return 0;
          const values: Value[] = [];
          const picks: string[] = [];
          const touched = new Set<string>();
          for (const row of rows) {
            const period = row.period.slice(row.period.indexOf(':') + 1);
            for (const [id, value] of JSON.parse(row.entry) as [string, number][]) {
              picks.push(
                `SELECT e.id, CAST(? AS TEXT), ${Math.trunc(value)}, CAST(? AS BIGINT)
                 FROM board_entries e WHERE e.id = ? AND ${E} AND ${OPEN} AND e.player != ?`,
              );
              values.push(row.player, row.at, id, row.game, row.name, period, row.player);
              touched.add(id);
            }
          }
          await store.run(
            `INSERT INTO board_votes (entry, voter, value, at) ${picks.join(' UNION ALL ')}
             ON CONFLICT DO NOTHING`,
            ...values,
          );
          await recount([...touched]);
          await store.run(
            'DELETE FROM board_entries WHERE id IN (?)',
            rows.map((x) => x.id),
          );
          return rows.length;
        });
        if (n < each) break;
      }
      if (seen === marks && !inTransaction(store)) owed = false;
    },

    async retract(voter, since, limit, open) {
      await store.run(`DELETE FROM board_entries WHERE player = ? AND board = '${OWED}'`, voter);
      const rounds = (
        await store.all<{ game: string; board: string; period: string }>(
          `SELECT DISTINCT e.game, e.board, e.period FROM board_votes v
           JOIN board_entries e ON e.id = v.entry
           WHERE v.voter = ? AND v.at >= ? AND e.average >= ${SMOOTH}`,
          voter,
          since,
        )
      ).filter((x) => open(x.game, x.board, x.period));
      if (!rounds.length) return 0;
      const ids = (
        await store.all<{ entry: string }>(
          `DELETE FROM board_votes WHERE voter = ? AND entry IN (
             SELECT v.entry FROM board_votes v JOIN board_entries e ON e.id = v.entry
             WHERE v.voter = ? AND v.at >= ? AND (${rounds.map(() => `(${E})`).join(' OR ')})
             LIMIT ?) RETURNING entry`,
          voter,
          voter,
          since,
          ...rounds.flatMap((x) => [x.game, x.board, x.period]),
          limit,
        )
      ).map((x) => x.entry);
      await recount(ids);
      return ids.length;
    },

    async sweep(t) {
      owed = true;
      await this.settle();
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM board_ballots WHERE (game, board, period, voter) IN
               (SELECT game, board, period, voter FROM board_ballots WHERE closes <= ? LIMIT ?)`,
              t,
              limit,
            )
          ).changes,
      );
    },
  };
}
