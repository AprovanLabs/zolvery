// The one rule for which days of a game's calendar may take content.
import { CALENDAR, type EntryInfo, type EntryRef } from 'zolvery/platform';
import { addDays, isDay, platformDay } from 'zolvery/runtime';
import { HttpError } from '../core/http';
import type { Store } from '../core/store';

/** How content comes to a day. By default it is for a day yet to be played. */
export interface Filling {
  /** Days after today before which live content is closed. Defaults to 0. */
  lead?: number;
  /** Judges live content by its day alone, whoever has started it. */
  any?: boolean;
  /** Added after its day had passed. */
  backfill?: boolean;
  /** Lets backfill take a built-in day that was offered, where the archive allows it. */
  replace?: boolean;
  /** The content was assigned this day earlier and now waits to be released. */
  held?: boolean;
  /** Judges the day as it will be once all of the game's uploads are cleared. */
  fresh?: boolean;
}

/** What the archive knows about a game's past days. */
export interface Past {
  /** Whether backfill may take this settled day, which is empty and unplayed. */
  accepts(game: string, day: string, how: Filling): Promise<boolean>;
  /** Backfilled content was stored for `day`. */
  filled(game: string, day: string): Promise<void>;
  /** All of the game's uploads were cleared. */
  cleared(game: string): Promise<void>;
  /** Describes a day the game fills itself. */
  describe(game: string, day: string): Promise<EntryInfo>;
}

/** Content another feature keeps for a day: stored, or waiting for approval. */
export interface Claim {
  has(game: string, day: string): Promise<boolean>;
  /** True when the content waits, so releasing it may take the day. */
  waiting?: boolean;
}

export interface Fill {
  /** Whether content may be written for this day. */
  fillable(game: string, key: string, how?: Filling): Promise<boolean>;
  /** Why `fillable` refuses, or null. */
  refusal(game: string, key: string, how?: Filling): Promise<HttpError | null>;
  /** Days from `from` to `to` that players have started, which `fillable` refuses. */
  started(game: string, from: string, to: string): Promise<string[]>;
  /** Throws unless `fillable`. */
  require(game: string, key: string, how?: Filling): Promise<void>;
  /** The day whose content `game` plays now: today, or the first day of a weekly game's week. */
  current(game: string): Promise<string>;
  /** Whether anyone ever started a match of the entry. */
  played(ref: EntryRef): Promise<boolean>;
  setPast(past: Past): void;
  claim(c: Claim): void;
}

export function createFill(
  store: Store,
  now: () => number,
  settled: () => string,
  current: Fill['current'] = async () => platformDay(now()),
) {
  let past: Past | null = null;
  const claims: Claim[] = [];
  const at = 'WHERE game = ? AND series = ? AND key = ?';

  const played: Fill['played'] = async ({ game, series, key }) =>
    !!(await store.get(`SELECT 1 FROM played_entries ${at}`, game, series, key));

  const refusal: Fill['refusal'] = async (game, day, how = {}) => {
    if (!isDay(day)) return new HttpError(400, 'Use a day like 2026-01-31');
    if (!how.backfill) {
      let today = platformDay(now());
      if (day < today) today = await current(game);
      if (day < today) return new HttpError(400, 'That day has passed');
      if (day < addDays(today, how.lead ?? 0))
        return new HttpError(400, 'Only future days can change');
      if (
        !how.any &&
        (await store.get(
          'SELECT 1 FROM daily_attempts WHERE game = ? AND day = ? LIMIT 1',
          game,
          day,
        ))
      )
        return new HttpError(409, 'Players have already started that day');
      return null;
    }
    if (day > settled()) return new HttpError(400, "That day isn't over yet");
    if (!how.fresh) {
      if (await played({ game, series: CALENDAR, key: day }))
        return new HttpError(409, 'Players have already played that day');
      if (await store.get(`SELECT 1 FROM daily_content ${at}`, game, CALENDAR, day))
        return new HttpError(409, 'That day already has content');
    }
    for (const c of claims)
      if (!(c.waiting && (how.held || how.fresh)) && (await c.has(game, day)))
        return new HttpError(409, 'That day already has content');
    if (!(await past?.accepts(game, day, how)))
      return new HttpError(409, 'That day is already in the archive');
    return null;
  };

  const fill: Fill = {
    refusal,
    current,
    fillable: async (game, key, how) => (await refusal(game, key, how)) === null,
    started: async (game, from, to) =>
      (
        await store.all<{ day: string }>(
          'SELECT DISTINCT day FROM daily_attempts WHERE game = ? AND day BETWEEN ? AND ?',
          game,
          from,
          to,
        )
      ).map((r) => r.day),
    async require(game, key, how) {
      const no = await refusal(game, key, how);
      if (no) throw no;
    },
    played,
    setPast(p) {
      past = p;
    },
    claim: (c) => void claims.push(c),
  };
  return {
    fill,
    past: () => past,
    async mark({ game, series, key }: EntryRef) {
      await store.run(
        'INSERT INTO played_entries (game, series, key) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        game,
        series,
        key,
      );
    },
  };
}
