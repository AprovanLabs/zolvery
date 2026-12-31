import {
  type Actor,
  CALENDAR,
  type DailyContent,
  dayRef,
  type EntryInfo,
  type EntryRef,
  type GameDetail,
} from 'zolvery/platform';
import { type Json, LIMITS, type Match, takesContent } from 'zolvery/runtime';
import type { App } from '../core/app';
import { HttpError } from '../core/http';
import type { Fill, Filling, Past } from './fill';
import { describeOnly, type Entries, INFO, type InfoRow, infoOf } from './series';

/** Starts a daily match of `day` as players would get it, without keeping it. */
export type Trial = (game: GameDetail, day: string, content?: Json) => Promise<Match>;

/**
 * Private daily content supplied by a game's author, stored as entries of the
 * calendar. Never sent to players.
 */
export interface Content {
  get(game: string, day: string): Json | null;
  /** Up to 100 days, oldest first. */
  list(game: string, from: string, to: string): DailyContent[];
  /** Checks that the game starts with `content`, then stores it. */
  set(game: GameDetail, day: string, content: unknown): Promise<void>;
  /** The same checks without storing. */
  check(game: GameDetail, day: string, content: unknown, how?: Filling): Promise<Json>;
  /** Stores content already checked, inside the caller's transaction. False when the day is closed. */
  put(game: string, day: string, content: Json, info?: EntryInfo, how?: Filling): boolean;
  /**
   * Replaces all of a game's content with the `days` that may still take it,
   * and forgets who played today. For when a game is first listed. Returns
   * the days whose content differs from what replaced it.
   */
  replace(game: string, days: readonly DailyContent[]): DailyContent[];
  /** Every day whose content `replace` would consider keeping, live days first. */
  pending(game: string): DailyContent[];
  remove(game: string, day: string): void;
  /** Withdraws a backfilled day, along with its replays. */
  withdraw(game: string, day: string): boolean;
  /** Lets another feature hold back what authors upload. */
  hold(h: ContentHold): void;
  readonly held: ContentHold | null;
}

/** Uploads that wait for approval before players get them. */
export interface ContentHold {
  /** Keeps checked content aside. False lets it through. */
  keep(actor: Actor, game: GameDetail, day: string, content: Json, info?: EntryInfo): boolean;
  list(game: string, from: string, to: string): DailyContent[];
  /** Drops what waits for that day. True when something did. */
  drop(game: string, day: string): boolean;
}

/** How content described by `info` comes to its day. */
export const fillingOf = (info: EntryInfo, more: Filling = {}): Filling =>
  info.backfill ? { backfill: true, ...more } : { any: more.any };

/** Reads a row of `INFO` and `content`. */
export const dailyOf = (r: InfoRow & { content: string }): DailyContent => {
  const { key, ...info } = infoOf(r);
  return { day: key, content: JSON.parse(r.content), ...info };
};

export function createContent(
  { store }: App,
  trial: Trial,
  entries: Entries,
  fill: Fill,
  past: () => Past | null,
  today: () => string,
  refilled: (ref: EntryRef) => void,
  forget: (game: string, day: string) => void,
): Content {
  const editable = (game: string, day: string, how?: Filling) => fill.require(game, day, how);
  let held: ContentHold | null = null;
  const write = (game: string, day: string, content: Json, info: EntryInfo = {}) => {
    entries.store(dayRef(game, day), { content, ...describeOnly(info) });
    if (!info.backfill) return;
    past()?.filled(game, day);
    refilled(dayRef(game, day));
  };
  const rows = (where: string, ...args: (string | number)[]) =>
    store
      .all<InfoRow & { content: string }>(
        `SELECT ${INFO}, content FROM daily_content WHERE game = ? AND series = ? AND ${where}`,
        args[0],
        CALENDAR,
        ...args.slice(1),
      )
      .map(dailyOf);
  const backfilled = (game: string) => rows('backfill = 1 ORDER BY key DESC', game);
  const erase = (game: string, day: string) =>
    store.run(
      'DELETE FROM daily_content WHERE game = ? AND series = ? AND key = ?',
      game,
      CALENDAR,
      day,
    );

  const content: Content = {
    get held() {
      return held;
    },
    hold(h) {
      held = h;
    },
    put(game, day, value, info = {}, how = fillingOf(info, { held: true })) {
      if (!fill.fillable(game, day, how)) return false;
      write(game, day, value, info);
      return true;
    },
    async set(game, day, value) {
      const checked = await content.check(game, day, value);
      editable(game.slug, day);
      write(game.slug, day, checked);
    },
    get: (game, day) => entries.stored(dayRef(game, day))?.content ?? null,
    list: (game, from, to) => rows('key BETWEEN ? AND ? ORDER BY key LIMIT 100', game, from, to),
    pending(game) {
      const live = content
        .list(game, today(), '9999-12-31')
        .filter((d) => fill.fillable(game, d.day, { any: true }));
      return [...live, ...backfilled(game)];
    },
    async check(game, day, content, how) {
      const { daily } = game.manifest;
      if (!daily) throw new HttpError(400, 'This is not a daily game');
      if (!takesContent(game.manifest)) throw new HttpError(400, "This game doesn't use content");
      editable(game.slug, day, how);
      if (content === null || content === undefined) throw new HttpError(400, 'Add some content');
      const json = JSON.stringify(content);
      if (json.length > LIMITS.stateBytes) throw new HttpError(413, 'That is too large');
      await trial(game, day, content as Json);
      editable(game.slug, day, how);
      return content as Json;
    },
    replace(game, days) {
      const before = content.pending(game);
      for (const d of before) if (d.backfill) forget(game, d.day);
      store.run('DELETE FROM daily_content WHERE game = ? AND series = ?', game, CALENDAR);
      store.run('DELETE FROM daily_attempts WHERE game = ? AND day >= ?', game, today());
      past()?.cleared(game);
      const kept = new Map<string, string>();
      const same = (d: DailyContent) => JSON.stringify([d.content, d.title]);
      // Newest first, so each backfilled day joins the one after it.
      for (const d of [...days].sort((a, b) => (a.day < b.day ? 1 : -1)))
        if (content.put(game, d.day, d.content, d)) kept.set(d.day, same(d));
      return before.filter((d) => kept.get(d.day) !== same(d));
    },
    remove(game, day) {
      editable(game, day);
      erase(game, day);
    },
    withdraw(game, day) {
      if (!entries.stored(dayRef(game, day))?.backfill) return false;
      erase(game, day);
      forget(game, day);
      return true;
    },
  };
  return content;
}
