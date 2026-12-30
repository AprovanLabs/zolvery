// The one lookup of what each day's daily match is made of. Today's match and
// replays of past days both ask here.
import type { GameSummary } from 'zolvery/platform';
import { addDays, daysBetween, type Json, takesContent } from 'zolvery/runtime';
import type { Store } from '../core/store';
import type { Content } from './content';

export type DailyGame = Pick<GameSummary, 'slug' | 'manifest'>;

/** Where daily content comes from, such as authors or a generator on the server. */
export interface ContentSource {
  /** Content for `day`, or null when this source has none. Asked as a match starts. */
  get(game: DailyGame, day: string): Json | null | Promise<Json | null>;
  /**
   * Up to `limit` days from `from` through `to`, newest first, for which `get`
   * has content. Asked often, so it must be cheap and run no rules.
   */
  days(game: DailyGame, from: string, to: string, limit: number): string[];
}

export interface DailyDays {
  /** Adds a source. Content authors upload comes first, then sources in the order added. */
  supply(source: ContentSource): void;
  /** What to start `day`'s match with, or null when there is nothing to play. */
  find(game: DailyGame, day: string): Promise<{ content?: Json } | null>;
  /** Whether `find` would have something for `day`. */
  has(game: DailyGame, day: string): boolean;
  /**
   * Up to `limit` days from `from` through `to`, newest first, that have
   * something to play. A game that makes its own content has every day.
   */
  list(game: DailyGame, from: string, to: string, limit: number): string[];
}

/** Every day from `to` back to `from`, up to `limit`. */
export function everyDay(from: string, to: string, limit: number): string[] {
  const n = Math.max(0, Math.min(limit, daysBetween(from, to) + 1));
  return Array.from({ length: n }, (_, i) => addDays(to, -i));
}

export function createDays(store: Store, content: Content): DailyDays {
  const authored: ContentSource = {
    get: (game, day) => content.get(game.slug, day),
    days: (game, from, to, limit) =>
      store
        .all<{ day: string }>(
          'SELECT day FROM daily_content WHERE game = ? AND day BETWEEN ? AND ? ORDER BY day DESC LIMIT ?',
          game.slug,
          from,
          to,
          limit,
        )
        .map((r) => r.day),
  };
  const sources = [authored];
  const sourcesFor = (game: DailyGame) => (takesContent(game.manifest) ? sources : []);

  const list: DailyDays['list'] = (game, from, to, limit) => {
    const daily = game.manifest.daily;
    if (!daily || from > to || limit < 1) return [];
    if (daily.generated) return everyDay(from, to, limit);
    const all = new Set(sourcesFor(game).flatMap((s) => s.days(game, from, to, limit)));
    return [...all]
      .filter((d) => d >= from && d <= to)
      .sort()
      .reverse()
      .slice(0, limit);
  };

  return {
    supply: (source) => void sources.push(source),
    async find(game, day) {
      const daily = game.manifest.daily;
      if (!daily) return null;
      for (const s of sourcesFor(game)) {
        const found = await s.get(game, day);
        if (found !== null && found !== undefined) return { content: found };
      }
      return daily.generated ? {} : null;
    },
    has: (game, day) => list(game, day, day, 1).length > 0,
    list,
  };
}
