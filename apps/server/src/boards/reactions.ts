import { randomBytes } from 'node:crypto';
import { ARRIVALS_KEPT, entryLink, readEntryLink } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import type { BoardRef } from '../core/ranking';
import { inBatches, insertRows, type Store } from '../core/store';
import { key } from './standings';

/**
 * What people do with shared entries. None of it changes a ranking.
 * `like` is appreciation, `answer` a late answer to a split entry, and `came`
 * marks someone who arrived through the author's own link. `reported` keeps
 * an entry from whoever reported it, and `blocked` keeps an example from whoever
 * blocked its author, with the end of its round as `value`. `review` and `cleared` hold moderators'
 * decisions under `REVIEWER`.
 */
export const REACTIONS_SQL = `
ALTER TABLE board_entries ADD COLUMN share_key TEXT;
CREATE TABLE board_reactions (
  entry TEXT NOT NULL REFERENCES board_entries (id) ON DELETE CASCADE,
  who TEXT NOT NULL,
  kind TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 1,
  at INTEGER NOT NULL,
  PRIMARY KEY (entry, who, kind)
);
CREATE INDEX board_reactions_who ON board_reactions (who, kind);
`;

export type Reaction = 'like' | 'answer' | 'came' | 'reported' | 'blocked' | 'review' | 'cleared';

/** Decisions moderators made together outlive any one of them. */
export const REVIEWER = '~review';

/** Reactions that keep an entry from whoever made them. */
export const KEPT_AWAY = "('reported', 'blocked')";

/** Leaves out entries `who` reported or blocked. `e` is the entry. */
export const unreported = (who: string) => ({
  sql: ` AND NOT EXISTS (SELECT 1 FROM board_reactions q WHERE q.entry = e.id AND q.who = ? AND q.kind IN ${KEPT_AWAY})`,
  args: [who],
});

/** The secret part of the link an author shares. */
export const shareKey = () => randomBytes(8).toString('hex');

/** The link an author shares, or the plain one for entries made before keys. */
export const authorLink = (row: { id: string; share_key?: string | null }) =>
  entryLink(row.id, row.share_key ?? undefined);

const CAME = `SELECT o.player FROM board_reactions x JOIN board_entries o ON o.id = x.entry
  WHERE x.who = ? AND x.kind = 'came' AND o.game = ?`;

/**
 * Leaves out entries `who` reported, and those by authors whose links brought
 * `who` to the game once the round has enough entries from others. `e` is the entry.
 */
export const unprompted = (r: BoardRef, who: string) => ({
  sql: `${unreported(who).sql} AND e.player NOT IN (${CAME} AND EXISTS (SELECT 1 FROM board_entries c
    WHERE c.game = ? AND c.board = ? AND c.period = ? AND c.house = 0 AND c.hidden = 0 LIMIT 1 OFFSET ${BUDGET.judging.small - 1}))`,
  args: [who, who, r.game, ...key(r)],
});

export function reactions(store: Store, now: () => number) {
  const put = async (entry: string, who: string, kind: Reaction, value = 1) =>
    (
      await store.run(
        `INSERT INTO board_reactions (entry, who, kind, value, at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        entry,
        who,
        kind,
        value,
        now(),
      )
    ).changes > 0;
  return {
    put,
    /** Records a decision in place of any earlier one. */
    async set(entries: readonly string[], who: string, kind: Reaction, value = 1) {
      if (!entries.length) return;
      await store.run(
        'DELETE FROM board_reactions WHERE entry IN (?) AND who = ? AND kind = ?',
        entries,
        who,
        kind,
      );
      const at = now();
      await insertRows(
        store,
        'board_reactions',
        entries.map((entry) => ({ entry, who, kind, value, at })),
        { ignore: true },
      );
    },
    async drop(entry: string, who: string, kind: Reaction) {
      await store.run(
        'DELETE FROM board_reactions WHERE entry = ? AND who = ? AND kind = ?',
        entry,
        who,
        kind,
      );
    },
    count: async (entry: string, kind: Reaction) =>
      (await store.get<{ n: number }>(
        'SELECT count(*) AS n FROM board_reactions WHERE entry = ? AND kind = ?',
        entry,
        kind,
      ))!.n,
    /** Remembers the authors whose own links brought `who` to `game`. */
    async arrived(game: string, who: string, links: unknown) {
      if (!Array.isArray(links)) return;
      const read = links
        .slice(0, ARRIVALS_KEPT)
        .map(readEntryLink)
        .filter((l) => !!l?.key);
      if (!read.length) return;
      const rows = await store.all<{ id: string; share_key: string }>(
        `SELECT id, share_key FROM board_entries
         WHERE id IN (?) AND game = ? AND player != ? AND share_key IS NOT NULL`,
        read.map((l) => l!.id),
        game,
        who,
      );
      await insertRows(
        store,
        'board_reactions',
        rows
          .filter((r) => read.some((l) => l!.id === r.id && l!.key === r.share_key))
          .map((r) => ({ entry: r.id, who, kind: 'came', value: 1, at: now() })),
        { ignore: true },
      );
    },
    /** Carries a visitor's reactions into their account. */
    async merge(from: string, to: string) {
      await store.tx(async () => {
        const rows = await store.all<{ entry: string; kind: string; value: number; at: number }>(
          'SELECT entry, kind, value, at FROM board_reactions WHERE who = ? LIMIT ?',
          from,
          BUDGET.db.batchRows,
        );
        await insertRows(
          store,
          'board_reactions',
          rows.map((r) => ({ ...r, who: to })),
          { ignore: true },
        );
        await store.run('DELETE FROM board_reactions WHERE who = ?', from);
      });
    },
    /** Drops what a person did with others' entries. Reactions to their own go with those. */
    async forget(who: string) {
      await store.run('DELETE FROM board_reactions WHERE who = ?', who);
    },
    /** The same in batches, with the reactions to the person's entries. */
    async drain(who: string) {
      for (const where of ['who = ?', 'entry IN (SELECT id FROM board_entries WHERE player = ?)'])
        await inBatches(
          store,
          async (n) =>
            (
              await store.run(
                `DELETE FROM board_reactions WHERE (entry, who, kind) IN
                 (SELECT entry, who, kind FROM board_reactions WHERE ${where} LIMIT ?)`,
                who,
                n,
              )
            ).changes,
        );
    },
  };
}
