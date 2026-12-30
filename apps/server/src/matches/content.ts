import { type Actor, CALENDAR, type DailyContent, dayRef, type GameDetail } from 'zolvery/platform';
import {
  isDay,
  type Json,
  LIMITS,
  newSeed,
  platformDay,
  type Rules,
  takesContent,
} from 'zolvery/runtime';
import type { App } from '../core/app';
import { HttpError } from '../core/http';
import type { Entries } from './series';

/**
 * Private daily content supplied by a game's author, stored as entries of the
 * calendar. Never sent to players.
 */
export interface Content {
  get(game: string, day: string): Json | null;
  list(game: string, from: string, to: string): DailyContent[];
  /** Checks that the game starts with `content`, then stores it. */
  set(game: GameDetail, day: string, content: unknown): Promise<void>;
  /** The same checks without storing. */
  check(game: GameDetail, day: string, content: unknown): Promise<Json>;
  /** Stores content already checked, inside the caller's transaction. False when the day is closed. */
  put(game: string, day: string, content: Json): boolean;
  /**
   * Replaces all of a game's content with `days` from today on, and forgets
   * who played today. For when a game is first listed. Returns the upcoming
   * days whose content differs from what replaced it.
   */
  replace(game: string, days: readonly DailyContent[]): DailyContent[];
  remove(game: string, day: string): void;
  /** Lets another feature hold back what authors upload. */
  hold(h: ContentHold): void;
  readonly held: ContentHold | null;
}

/** Uploads that wait for approval before players get them. */
export interface ContentHold {
  /** Keeps checked content aside. False lets it through. */
  keep(actor: Actor, game: GameDetail, day: string, content: Json): boolean;
  list(game: string, from: string, to: string): DailyContent[];
  /** Drops what waits for that day. True when something did. */
  drop(game: string, day: string): boolean;
}

export function createContent(
  { store }: App,
  rulesFor: (version: string) => Promise<Rules>,
  now: () => number,
  entries: Entries,
): Content {
  const editable = (game: string, day: string) => {
    if (!isDay(day)) throw new HttpError(400, 'Use a day like 2026-01-31');
    if (day < platformDay(now())) throw new HttpError(400, 'That day has passed');
    if (store.get('SELECT 1 FROM daily_attempts WHERE game = ? AND day = ? LIMIT 1', game, day))
      throw new HttpError(409, 'Players have already started that day');
  };
  let held: ContentHold | null = null;
  const write = (game: string, day: string, content: Json) =>
    entries.store(dayRef(game, day), { content });
  const content: Content = {
    get held() {
      return held;
    },
    hold(h) {
      held = h;
    },
    put(game, day, value) {
      try {
        editable(game, day);
      } catch {
        return false;
      }
      write(game, day, value);
      return true;
    },
    async set(game, day, value) {
      const checked = await content.check(game, day, value);
      editable(game.slug, day);
      write(game.slug, day, checked);
    },
    get: (game, day) => entries.stored(dayRef(game, day))?.content ?? null,
    list: (game, from, to) =>
      store
        .all<{ day: string; content: string }>(
          `SELECT key AS day, content FROM daily_content
           WHERE game = ? AND series = ? AND key BETWEEN ? AND ? ORDER BY key LIMIT 100`,
          game,
          CALENDAR,
          from,
          to,
        )
        .map((r) => ({ day: r.day, content: JSON.parse(r.content) })),
    async check(game, day, content) {
      const { daily, seats, hasBot } = game.manifest;
      if (!daily) throw new HttpError(400, 'This is not a daily game');
      if (!takesContent(game.manifest)) throw new HttpError(400, "This game doesn't use content");
      editable(game.slug, day);
      if (content === null || content === undefined) throw new HttpError(400, 'Add some content');
      const json = JSON.stringify(content);
      if (json.length > LIMITS.stateBytes) throw new HttpError(413, 'That is too large');
      const rules = await rulesFor(game.version);
      await rules.call('start', {
        seed: newSeed(),
        day,
        content: content as Json,
        daily: true,
        seats: Array.from({ length: seats.min }, (_, i) => ({
          name: `P${i + 1}`,
          bot: i > 0 && hasBot ? 'medium' : null,
        })),
      });
      editable(game.slug, day);
      return content as Json;
    },
    replace(game, days) {
      const today = platformDay(now());
      const keep = days.filter((d) => d.day >= today);
      const kept = new Map(keep.map((d) => [d.day, JSON.stringify(d.content)]));
      const left = content
        .list(game, today, '9999-12-31')
        .filter((d) => kept.get(d.day) !== JSON.stringify(d.content));
      store.run('DELETE FROM daily_content WHERE game = ? AND series = ?', game, CALENDAR);
      store.run('DELETE FROM daily_attempts WHERE game = ? AND day >= ?', game, today);
      for (const d of keep) write(game, d.day, d.content);
      return left;
    },
    remove(game, day) {
      editable(game, day);
      store.run(
        'DELETE FROM daily_content WHERE game = ? AND series = ? AND key = ?',
        game,
        CALENDAR,
        day,
      );
    },
  };
  return content;
}
