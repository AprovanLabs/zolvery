// Keeping judged entries in check: reports, holds, withdrawal, and review.
import { dayOfPeriod, type EntrySheet, type ReviewedEntry } from 'zolvery/platform';
import type { VoteManifest } from 'zolvery/runtime';
import { type App, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { BoardRef } from '../core/ranking';
import { namer } from '../core/shared';
import { REVIEWER, reactions } from './reactions';
import { HELD, PENDING, WITHDRAWN } from './screened';
import { key, SHOWN } from './standings';

const L = BUDGET.judging;

/** Whether reports of this weight hold back an entry that `seen` people saw. */
export const holds = (weight: number, seen: number) =>
  weight >= Math.max(L.hold, seen * L.holdShare);

export interface Oversight {
  /**
   * Keeps an entry from `who`, who reported it. True when enough people have
   * reported it that it is now held for review.
   */
  report(id: string, who: string): Promise<boolean>;
  /**
   * Keeps an example from `who`, as blocking its author would. It is listed
   * until `until`, when its round's results come out.
   */
  block(id: string, who: string, until: number): Promise<void>;
  /** Examples `who` blocked in rounds still open. */
  blocked(who: string, limit: number): Promise<{ id: string; at: number }[]>;
  unblock(id: string, who: string): Promise<void>;
  /** Lets a reported entry stand. Later reports don't hold it. */
  clear(id: string): Promise<void>;
  /** Takes `author`'s entry down for good. Their place in the round stays used. */
  withdraw(id: string, author: string): Promise<void>;
  /** Decides whether showcases may show these entries. */
  review(ids: readonly string[], show: boolean): Promise<void>;
  /** One round's entries for moderators, reported ones first. */
  sheet(r: BoardRef): Promise<Pick<EntrySheet, 'entries' | 'more'>>;
}

export const REVIEW_COLS = 'e.id, e.game, e.board, e.period, e.player, e.entry, e.votes, e.total';
export interface ReviewRow {
  id: string;
  game: string;
  board: string;
  period: string;
  player: string;
  entry: string;
  votes: number;
  total: number;
}

export const reviewed = (
  row: ReviewRow,
  name: string,
  board: VoteManifest,
  author: string,
): ReviewedEntry => ({
  id: row.id,
  game: row.game,
  name,
  board,
  player: row.player,
  author,
  day: dayOfPeriod(row.period),
  entry: JSON.parse(row.entry),
  votes: row.votes,
  sum: row.total,
});

export function createOversight(
  app: App,
  {
    now,
    taken,
  }: {
    now: () => number;
    /** Runs inside the transaction that takes an entry out of sight. */
    taken: (row: ReviewRow, cause: 'held' | 'withdrawn') => Promise<void>;
  },
): Oversight {
  const { store } = app;
  const reacted = reactions(store, now);
  const find = (id: string) =>
    store.get<ReviewRow & { hidden: number; offered: number }>(
      `SELECT ${REVIEW_COLS}, e.hidden, e.offered FROM board_entries e WHERE e.id = ? AND e.house < 2`,
      id,
    );

  return {
    report: (id, who) =>
      store.tx(async () => {
        await store.guard(`reports:${id}`);
        const row = await find(id);
        if (!row) return false;
        await reacted.put(id, who, 'reported');
        if (row.hidden) return false;
        const marks = await store.all<{ who: string; kind: string }>(
          `SELECT who, kind FROM board_reactions WHERE entry = ? AND kind IN ('reported', 'cleared')
           ORDER BY kind, at LIMIT ?`,
          id,
          L.reports,
        );
        if (marks.length < L.hold || marks.some((m) => m.kind === 'cleared')) return false;
        const joined = await app.services.get(PLAYERS).joined(marks.map((m) => m.who));
        let weight = 0;
        for (const at of joined.values()) weight += now() - at < L.newMs ? 0.5 : 1;
        if (!holds(weight, Math.max(row.votes, row.offered))) return false;
        const { changes } = await store.run(
          `UPDATE board_entries SET hidden = ${HELD} WHERE id = ? AND hidden = 0`,
          id,
        );
        if (changes) await taken(row, 'held');
        return changes > 0;
      }),

    async block(id, who, until) {
      if (await find(id)) await reacted.put(id, who, 'blocked', until);
    },
    blocked: (who, limit) =>
      store.all<{ id: string; at: number }>(
        `SELECT entry AS id, at FROM board_reactions
         WHERE who = ? AND kind = 'blocked' AND value > ? ORDER BY at DESC LIMIT ?`,
        who,
        now(),
        limit,
      ),
    unblock: (id, who) => reacted.drop(id, who, 'blocked'),

    clear: (id) =>
      store.tx(async () => {
        await store.guard(`reports:${id}`);
        if (!(await find(id))) return;
        await reacted.put(id, REVIEWER, 'cleared');
        await store.run(
          `UPDATE board_entries SET hidden = 0 WHERE id = ? AND hidden = ${HELD}`,
          id,
        );
      }),

    withdraw: (id, author) =>
      store.tx(async () => {
        const row = await find(id);
        if (!row || row.player !== author) throw new HttpError(404, 'That entry is gone');
        if (row.hidden === WITHDRAWN) return;
        if (row.hidden && row.hidden !== HELD && row.hidden !== PENDING)
          throw new HttpError(409, 'That entry is hidden');
        await store.run(
          `UPDATE board_entries SET hidden = ${WITHDRAWN}, entry = 'null', secret = NULL, grp = '', share_key = NULL
           WHERE id = ?`,
          id,
        );
        await store.run('DELETE FROM board_screening WHERE entry = ?', id);
        await taken(row, 'withdrawn');
      }),

    review: (ids, show) =>
      store.tx(async () => {
        const rows = await store.all<{ id: string }>(
          'SELECT id FROM board_entries WHERE id IN (?) AND house = 0',
          ids,
        );
        await reacted.set(
          rows.map((r) => r.id),
          REVIEWER,
          'review',
          show ? 1 : 0,
        );
      }),

    async sheet(r) {
      const rows = await store.all<
        ReviewRow & { hidden: number; reports: number; shown: number | null }
      >(
        `SELECT * FROM (SELECT ${REVIEW_COLS}, e.hidden, e.at,
           (SELECT count(*) FROM board_reactions q WHERE q.entry = e.id AND q.kind = 'reported') AS reports,
           (SELECT q.value FROM board_reactions q WHERE q.entry = e.id AND q.who = '${REVIEWER}' AND q.kind = 'review') AS shown
         FROM board_entries e
         WHERE e.game = ? AND e.board = ? AND e.period = ? AND e.house = 0 AND e.hidden != ${WITHDRAWN}
           AND e.${SHOWN}) s
         ORDER BY reports DESC, at DESC, id LIMIT ?`,
        ...key(r),
        L.sheet + 1,
      );
      const page = rows.slice(0, L.sheet);
      const name = await namer(
        app,
        page.map((x) => x.player),
      );
      return {
        entries: page.map((x) => ({
          id: x.id,
          player: x.player,
          author: name(x.player),
          entry: JSON.parse(x.entry),
          votes: x.votes,
          sum: x.total,
          reports: x.reports,
          ...(x.hidden
            ? {
                state:
                  x.hidden === HELD || x.hidden === PENDING
                    ? ('held' as const)
                    : ('hidden' as const),
              }
            : {}),
          ...(x.shown === null ? {} : { shown: !!x.shown }),
        })),
        ...(rows.length > L.sheet ? { more: true as const } : {}),
      };
    },
  };
}
