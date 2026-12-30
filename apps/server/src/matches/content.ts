import type { DailyContent, GameDetail } from 'zolvery/platform';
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

/** Private daily content supplied by a game's author. Never sent to players. */
export interface Content {
  get(game: string, day: string): Json | null;
  list(game: string, from: string, to: string): DailyContent[];
  /** Checks that the game starts with `content`, then stores it. */
  set(game: GameDetail, day: string, content: unknown): Promise<void>;
  remove(game: string, day: string): void;
}

export function createContent(
  { store }: App,
  rulesFor: (version: string) => Promise<Rules>,
  now: () => number,
): Content {
  const editable = (game: string, day: string) => {
    if (!isDay(day)) throw new HttpError(400, 'Use a day like 2026-01-31');
    if (day < platformDay(now())) throw new HttpError(400, 'That day has passed');
    if (store.get('SELECT 1 FROM daily_attempts WHERE game = ? AND day = ? LIMIT 1', game, day))
      throw new HttpError(409, 'Players have already started that day');
  };
  return {
    get(game, day) {
      const row = store.get<{ content: string }>(
        'SELECT content FROM daily_content WHERE game = ? AND day = ?',
        game,
        day,
      );
      return row ? JSON.parse(row.content) : null;
    },
    list: (game, from, to) =>
      store
        .all<{ day: string; content: string }>(
          'SELECT day, content FROM daily_content WHERE game = ? AND day BETWEEN ? AND ? ORDER BY day LIMIT 100',
          game,
          from,
          to,
        )
        .map((r) => ({ day: r.day, content: JSON.parse(r.content) })),
    async set(game, day, content) {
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
      store.run('INSERT OR REPLACE INTO daily_content VALUES (?, ?, ?)', game.slug, day, json);
    },
    remove(game, day) {
      editable(game, day);
      store.run('DELETE FROM daily_content WHERE game = ? AND day = ?', game, day);
    },
  };
}
