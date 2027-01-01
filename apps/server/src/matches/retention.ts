// What matches keep and for how long, and every change too large for one transaction.
import { randomUUID } from 'node:crypto';
import type { EntryRef } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { inTransaction } from '../core/db/store';
import { serializer } from '../core/shared';
import type { Store } from '../core/store';
import { afterwards, drainAll, type Job, type JobKind, type MatchDb, type Room, room } from './db';

const DAY = 86_400_000;
/** Least that one kept match counts against `keptChars`. */
const KEPT_FLOOR = 2048;
/** What bulk changes may do inside a caller's transaction. The rest waits for its commit. */
export const INLINE = { rows: 400, bytes: 1024 * 1024 };

export function createRetention(
  store: Store,
  db: MatchDb,
  now: () => number,
  L: { keepMs: number; keptChars: number },
) {
  // Shared by every bulk change in one transaction, as when many games go at once.
  // A rollback runs no callback, so an old allowance is replaced after a while.
  let shared: { room: Room; since: number } | null = null;
  const allowance = (): Room => {
    if (!shared || Date.now() - shared.since > 10_000)
      shared = { room: room(INLINE.rows, INLINE.bytes), since: Date.now() };
    const mine = shared;
    store.afterCommit(() => {
      if (shared === mine) shared = null;
    });
    return mine.room;
  };

  const locked = serializer();
  const finish = (j: Job) =>
    locked(j.id, async () => {
      await drainAll(store, (r) => db.work(j, r));
      await db.done(j);
    });

  /** Carries out what fits now and leaves the rest as a job for after the commit. */
  async function bulk(jobs: Omit<Job, 'id' | 'upto' | 'at'>[]) {
    if (!jobs.length) return;
    const nested = inTransaction(store);
    await store.tx(async () => {
      const at = now();
      const upto = await db.newest();
      const r = nested ? allowance() : room(INLINE.rows, INLINE.bytes);
      for (const part of jobs) {
        const j: Job = { ...part, id: randomUUID(), upto, at };
        if (!(await db.work(j, r))) continue;
        await db.owe(j);
        store.afterCommit(() => finish(j));
      }
    });
  }
  const whole = (kind: JobKind, game: string) => ({
    kind,
    game,
    series: null,
    entry: null,
    match: null,
  });

  /** Keeps each player's ended matches within `keptChars`, newest first. */
  async function trim(players: readonly string[]) {
    const who = [...new Set(players)];
    if (!who.length) return;
    for (const { player, n } of await db.held(who, KEPT_FLOOR)) {
      if (n <= L.keptChars) continue;
      // Today's daily matches are shown again to whoever returns.
      const rows = await db.kept(player, platformDay(now() - DAY));
      let used = 0;
      const old: string[] = [];
      rows.forEach((r, i) => {
        used += Math.max(KEPT_FLOOR, r.size);
        if (used > L.keptChars && !r.today && i > 0) old.push(r.id);
      });
      for (let i = 0; i < old.length; i += 500) {
        const part = old.slice(i, i + 500);
        await drainAll(store, (r) => db.stripIds(part, r));
      }
    }
  }

  return {
    trim,
    /** `trim` once the open transaction commits. A failure waits for the next trim. */
    trimSoon: (players: readonly string[]) =>
      afterwards(store, () => trim(players).catch((e) => console.error(e))),

    unrank: (game: string) => bulk([whole('unrank', game)]),
    drop: (game: string) => bulk([whole('drop', game)]),
    async discard(game: string, series: string, keys: string[]) {
      const found = keys.length > 1 ? await db.replayed(game, series, keys) : keys;
      await bulk(found.map((entry) => ({ ...whole('discard', game), series, entry })));
    },
    /** Keeps one replay per entry and bounds how many one player keeps. */
    async makeRoom(ref: EntryRef, player: string) {
      const out = await db.crowded(ref, player, BUDGET.archive.keptPerPlayer - 1);
      await bulk(out.map((r) => ({ ...whole('discard', r.game), match: r.id })));
    },

    carry: (game: string, from: string, to: string) =>
      drainAll(store, (r) => db.carry(game, from, to, r)),

    /** Finishes bulk changes a restart or failure cut short. */
    async resume() {
      for (const j of await db.jobs()) await finish(j);
    },

    async sweep(t: number) {
      const idle = new Set<string>();
      await drainAll(store, (r) => db.expire(t, idle, r));
      await drainAll(store, (r) => db.stripBefore(t - L.keepMs, r));
      const players = [...idle];
      for (let i = 0; i < players.length; i += 200) await trim(players.slice(i, i + 200));
      await drainAll(store, (r) => db.clearAttempts(platformDay(t - L.keepMs), r));
    },

    async forget(player: string) {
      if (inTransaction(store)) await db.forget(player, now());
      else await drainAll(store, (r) => db.forgetSome(player, now(), r));
    },
  };
}
