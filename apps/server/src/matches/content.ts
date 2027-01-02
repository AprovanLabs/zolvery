import {
  type Actor,
  CALENDAR,
  type DailyContent,
  dayRef,
  type EntryInfo,
  type EntryRef,
  type GameDetail,
} from 'zolvery/platform';
import {
  cadenceDay,
  cadenceOf,
  isDay,
  type Json,
  LIMITS,
  type Manifest,
  type Match,
  type MatchConfig,
  resolveSettings,
  takesContent,
} from 'zolvery/runtime';
import type { App } from '../core/app';
import { HttpError } from '../core/http';
import * as sequential from '../core/seq';
import type { Fill, Filling, Past } from './fill';
import { describeOnly, type Entries, INFO, type InfoRow, infoOf } from './series';

/** Starts a daily match of `day` as players would get it, without keeping it. `behind` lets players' moves go first. */
export type Trial = (
  game: GameDetail,
  day: string,
  content?: Json,
  behind?: boolean,
) => Promise<Match>;

/** The daily match content is tried in. */
export const trialConfig = (
  { seats, hasBot, settings }: Manifest,
  seed: string,
  day: string,
  content?: Json,
): MatchConfig => ({
  seed,
  day,
  daily: true,
  settings: resolveSettings(settings, {}),
  ...(content === undefined ? {} : { content }),
  seats: Array.from({ length: seats.min }, (_, i) => ({
    name: `P${i + 1}`,
    bot: i > 0 && hasBot ? 'medium' : null,
  })),
});

/**
 * Private daily content supplied by a game's author, stored as entries of the
 * calendar. Never sent to players.
 */
export interface Content {
  get(game: string, day: string): Promise<Json | null>;
  /** Up to 100 days, oldest first. */
  list(game: string, from: string, to: string): Promise<DailyContent[]>;
  /** Checks that the game starts with `content`, then stores it. */
  set(game: GameDetail, day: string, content: unknown): Promise<void>;
  /** The same checks without storing. */
  check(game: GameDetail, day: string, content: unknown, how?: Filling): Promise<Json>;
  /** Stores content already checked, inside the caller's transaction. False when the day is closed. */
  put(game: string, day: string, content: Json, info?: EntryInfo, how?: Filling): Promise<boolean>;
  /**
   * Replaces all of a game's content with the `days` that may still take it,
   * and forgets who played today. For when a game is first listed. Returns
   * the days whose content differs from what replaced it.
   */
  replace(game: string, days: readonly DailyContent[]): Promise<DailyContent[]>;
  /** Every day whose content `replace` would consider keeping, live days first. */
  pending(game: string): Promise<DailyContent[]>;
  remove(game: string, day: string): Promise<void>;
  /** Withdraws a backfilled day, along with its replays. */
  withdraw(game: string, day: string): Promise<boolean>;
  /** Lets another feature hold back what authors upload. */
  hold(h: ContentHold): void;
  readonly held: ContentHold | null;
}

/** Uploads that wait for approval before players get them. */
export interface ContentHold {
  /** Keeps checked content aside. False lets it through. */
  keep(
    actor: Actor,
    game: GameDetail,
    day: string,
    content: Json,
    info?: EntryInfo,
  ): Promise<boolean>;
  list(game: string, from: string, to: string): Promise<DailyContent[]>;
  /** Drops what waits for that day. True when something did. */
  drop(game: string, day: string): Promise<boolean>;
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
  refilled: (ref: EntryRef) => void,
  forget: (game: string, days: string[]) => Promise<void>,
): Content {
  const editable = async (game: string, day: string, how?: Filling) => fill.require(game, day, how);
  /** Of two writers of one day at once, the second sees what the first wrote. */
  const claim = (game: string, day: string) => store.guard(`content:${game}:${day}`);
  let held: ContentHold | null = null;
  const write = async (game: string, day: string, content: Json, info: EntryInfo = {}) => {
    await entries.store(dayRef(game, day), { content, ...describeOnly(info) });
    if (!info.backfill) return;
    await past()?.filled(game, day);
    refilled(dayRef(game, day));
  };
  const rows = async (where: string, ...args: (string | number)[]) =>
    (
      await store.all<InfoRow & { content: string }>(
        `SELECT ${INFO}, content FROM daily_content WHERE game = ? AND series = ? AND ${where}`,
        args[0],
        CALENDAR,
        ...args.slice(1),
      )
    ).map(dailyOf);
  const backfilled = async (game: string) => rows('backfill = 1 ORDER BY key DESC', game);
  const erase = async (game: string, day: string) =>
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
    put: (game, day, value, info = {}, how = fillingOf(info, { held: true })) =>
      store.tx(async () => {
        await claim(game, day);
        if (!(await fill.fillable(game, day, how))) return false;
        await write(game, day, value, info);
        return true;
      }),
    async set(game, day, value) {
      const checked = await content.check(game, day, value);
      await store.tx(async () => {
        await claim(game.slug, day);
        await editable(game.slug, day);
        await write(game.slug, day, checked);
      });
    },
    get: async (game, day) => (await entries.stored(dayRef(game, day)))?.content ?? null,
    list: async (game, from, to) =>
      rows('key BETWEEN ? AND ? ORDER BY key LIMIT 100', game, from, to),
    async pending(game) {
      const live = await sequential.filter(
        await content.list(game, await fill.current(game), '9999-12-31'),
        async (d) => fill.fillable(game, d.day, { any: true }),
      );
      return [...live, ...(await backfilled(game))];
    },
    async check(game, day, content, how) {
      const { daily } = game.manifest;
      if (!daily) throw new HttpError(400, 'This is not a daily game');
      if (!takesContent(game.manifest)) throw new HttpError(400, "This game doesn't use content");
      if (isDay(day) && !how?.backfill && cadenceDay(game.manifest, day) !== day)
        throw new HttpError(
          400,
          `Use ${cadenceDay(game.manifest, day)}, the first day of that ${cadenceOf(game.manifest)}`,
        );
      await editable(game.slug, day, how);
      if (content === null || content === undefined) throw new HttpError(400, 'Add some content');
      const json = JSON.stringify(content);
      if (json.length > LIMITS.stateBytes) throw new HttpError(413, 'That is too large');
      await trial(game, day, content as Json);
      await editable(game.slug, day, how);
      return content as Json;
    },
    async replace(game, days) {
      const before = await content.pending(game);
      await forget(
        game,
        before.filter((d) => d.backfill).map((d) => d.day),
      );
      await store.run('DELETE FROM daily_content WHERE game = ? AND series = ?', game, CALENDAR);
      await store.run(
        'DELETE FROM daily_attempts WHERE game = ? AND day >= ?',
        game,
        await fill.current(game),
      );
      await past()?.cleared(game);
      const kept = new Map<string, string>();
      const same = (d: DailyContent) => JSON.stringify([d.content, d.title]);
      // Newest first, so each backfilled day joins the one after it.
      for (const d of [...days].sort((a, b) => (a.day < b.day ? 1 : -1)))
        if (await content.put(game, d.day, d.content, d)) kept.set(d.day, same(d));
      return before.filter((d) => kept.get(d.day) !== same(d));
    },
    remove: (game, day) =>
      store.tx(async () => {
        await claim(game, day);
        await editable(game, day);
        await erase(game, day);
      }),
    withdraw: (game, day) =>
      store.tx(async () => {
        await claim(game, day);
        if (!(await entries.stored(dayRef(game, day)))?.backfill) return false;
        await erase(game, day);
        await forget(game, [day]);
        return true;
      }),
  };
  return content;
}
