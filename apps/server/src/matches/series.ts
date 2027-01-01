// The one lookup of what each entry of a series is made of. Today's match and
// replays of past days both ask here, for entries of the calendar.
import {
  CALENDAR,
  CHALLENGES,
  dayRef,
  type EntryInfo,
  type EntryRef,
  type GameSummary,
} from 'zolvery/platform';
import {
  addDays,
  cadenceDay,
  daysBetween,
  isDay,
  type Json,
  platformDay,
  takesContent,
} from 'zolvery/runtime';
import { HttpError } from '../core/http';
import type { DealtEntry } from '../core/ranking';
import * as sequential from '../core/seq';
import type { Store } from '../core/store';

export type DailyGame = Pick<GameSummary, 'slug' | 'manifest'>;

/** What describes a stored entry. */
export interface Entry extends EntryInfo {
  key: string;
}

/** Which way a range of keys is read. Keys sort as text. */
export type Order = 'asc' | 'desc';

/** Where content comes from, such as authors or a generator on the server. */
export interface ContentSource {
  /** Content for an entry, or null when this source has none. Asked as a match starts. */
  get(game: DailyGame, series: string, key: string): Json | null | Promise<Json | null>;
  /**
   * Up to `limit` entries with keys from `from` through `to` for which `get`
   * has content, in `order`. Asked often, so it must be cheap and run no rules.
   */
  list(
    game: DailyGame,
    series: string,
    from: string,
    to: string,
    limit: number,
    order: Order,
  ): Promise<Entry[]>;
}

/** How one match of a series begins. */
export interface Begins {
  day: string;
  seedParts: string[];
  /** The one entry the match plays as a challenge. Its content is that of `day`. */
  challenge?: DealtEntry;
}

/** How matches of one kind of series begin. */
export interface SeriesRules {
  /**
   * The day the rules see and what the seed derives from. Throws an
   * `HttpError` when no match of this entry may start.
   */
  start(game: DailyGame, series: string, entry: Entry): Begins | Promise<Begins>;
  /** Whether the game makes its own content for entries no source fills. Defaults to false. */
  builtIn?(game: DailyGame, series: string): boolean;
}

/** Content stored for one entry, with what describes it. */
export interface StoredEntry extends Entry {
  content: Json;
}

export interface Entries {
  /** Adds a source. Content authors upload comes first, then sources in the order added. */
  supply(source: ContentSource): void;
  /** Tells matches how entries of series other than the calendar begin. */
  define(find: (game: string, series: string) => SeriesRules | null): void;
  /** How a match of this entry begins. Throws when it can't. */
  start(game: DailyGame, ref: EntryRef): Promise<Begins>;
  /** What to start the entry's match with, or null when there is nothing to play. */
  find(game: DailyGame, ref: EntryRef, begins?: Begins | null): Promise<{ content?: Json } | null>;
  /** Whether `find` would have something for the entry. */
  has(game: DailyGame, ref: EntryRef): Promise<boolean>;
  /**
   * Up to `limit` entries from `from` through `to` that have something to
   * play. Defaults to the highest key first.
   */
  list(
    game: DailyGame,
    series: string,
    from: string,
    to: string,
    limit: number,
    order?: Order,
  ): Promise<Entry[]>;
  /** The entry as `list` describes it, or null when there is nothing to play. */
  describe(game: DailyGame, ref: EntryRef): Promise<Entry | null>;
  /** Uploaded content of one entry. */
  stored(ref: EntryRef): Promise<StoredEntry | null>;
  /** Stores checked content for an entry, replacing what was there. */
  store(ref: EntryRef, entry: Omit<StoredEntry, 'key'>): Promise<void>;
  /** How many uploaded entries of the series were backfilled. */
  backfilled(game: string, series: string): Promise<number>;
}

/** What describes an entry, without its key. */
export const describeOnly = ({ title, backfill }: EntryInfo): EntryInfo => ({
  ...(title ? { title } : {}),
  ...(backfill ? { backfill: true as const } : {}),
});

/** Every day from `from` through `to`, up to `limit`, newest first unless asked. */
export function everyDay(from: string, to: string, limit: number, order: Order = 'desc') {
  const n = Math.max(0, Math.min(limit, daysBetween(from, to) + 1));
  return Array.from({ length: n }, (_, i) =>
    order === 'asc' ? addDays(from, i) : addDays(to, -i),
  );
}

/** Columns `infoOf` reads. */
export const INFO = 'key, title, backfill';
export interface InfoRow {
  key: string;
  title: string | null;
  backfill: number;
}
export const infoOf = (r: InfoRow): Entry => ({
  key: r.key,
  ...describeOnly({ title: r.title ?? undefined, backfill: r.backfill ? true : undefined }),
});
export const direction = (order: Order) => (order === 'asc' ? 'ASC' : 'DESC');

/** Matches of the calendar replay past days with the seed they had when live. */
export const calendarRules = (now: () => number = Date.now): SeriesRules => ({
  start({ slug }, _, { key }) {
    if (!isDay(key) || key >= platformDay(now()))
      throw new HttpError(400, 'Only past days can be replayed');
    return { day: key, seedParts: [slug, key] };
  },
  builtIn: (game) => !!game.manifest.daily?.generated,
});

/** Finds what a challenge of entry `id` plays. */
export type Challenges = (
  game: string,
  id: string,
) => Promise<{ day: string; dealt: DealtEntry } | null>;

/** Each challenge plays one entry someone made, with the content of its round. */
const challengeRules = (find: Challenges): SeriesRules => ({
  async start({ slug }, _, { key }) {
    const got = await find(slug, key);
    if (!got) throw new HttpError(404, 'That entry is gone');
    return { day: got.day, seedParts: [slug, CHALLENGES, key], challenge: got.dealt };
  },
});

export function createEntries(
  store: Store,
  now: () => number,
  /** Describes a day the game fills itself. */
  own: (game: string, day: string) => Promise<EntryInfo> = async () => ({}),
  challenges?: Challenges,
): Entries {
  const stored: Entries['stored'] = async ({ game, series, key }) => {
    const row = await store.get<InfoRow & { content: string }>(
      `SELECT ${INFO}, content FROM daily_content WHERE game = ? AND series = ? AND key = ?`,
      game,
      series,
      key,
    );
    return row ? { ...infoOf(row), content: JSON.parse(row.content) } : null;
  };
  const authored: ContentSource = {
    get: async ({ slug }, series, key) =>
      (await stored({ game: slug, series, key }))?.content ?? null,
    list: async (game, series, from, to, limit, order) =>
      (
        await store.all<InfoRow>(
          `SELECT ${INFO} FROM daily_content WHERE game = ? AND series = ? AND key BETWEEN ? AND ?
           ORDER BY key ${direction(order)} LIMIT ?`,
          game.slug,
          series,
          from,
          to,
          limit,
        )
      ).map(infoOf),
  };
  const sources = [authored];
  const sourcesFor = (game: DailyGame) => (takesContent(game.manifest) ? sources : []);

  const calendar = calendarRules(now);
  let others: (game: string, series: string) => SeriesRules | null = () => null;
  const challenge = challenges ? challengeRules(challenges) : null;
  const rulesOf = (game: string, series: string) =>
    series === CALENDAR
      ? calendar
      : series === CHALLENGES && challenge
        ? challenge
        : others(game, series);

  const list: Entries['list'] = async (game, series, from, to, limit, order = 'desc') => {
    const rules = rulesOf(game.slug, series);
    if (!game.manifest.daily || !rules || rules === challenge || from > to || limit < 1) return [];
    const found = new Map<string, Entry>();
    for (const s of sourcesFor(game))
      for (const e of await s.list(game, series, from, to, limit, order))
        if (e.key >= from && e.key <= to && !found.has(e.key)) found.set(e.key, e);
    if (series === CALENDAR && rules.builtIn?.(game, series))
      return await sequential.map(
        everyDay(from, to, limit, order),
        async (key) => found.get(key) ?? { key, ...(await own(game.slug, key)) },
      );
    const keys = [...found.keys()].sort();
    if (order === 'desc') keys.reverse();
    return keys.slice(0, limit).map((k) => found.get(k)!);
  };
  const describe: Entries['describe'] = async (game, { series, key }) =>
    (await list(game, series, key, key, 1))[0] ?? null;

  const find: Entries['find'] = async (game, { series, key }, begins) => {
    const rules = rulesOf(game.slug, series);
    if (!game.manifest.daily || !rules) return null;
    if (begins?.challenge) {
      const today = cadenceDay(game.manifest, platformDay(now()));
      return (
        (await find(game, dayRef(game.slug, begins.day))) ?? find(game, dayRef(game.slug, today))
      );
    }
    for (const s of sourcesFor(game)) {
      const found = await s.get(game, series, key);
      if (found !== null && found !== undefined) return { content: found };
    }
    return rules.builtIn?.(game, series) ? {} : null;
  };

  return {
    supply: (source) => void sources.push(source),
    define(find) {
      others = find;
    },
    async start(game, ref) {
      const rules = ref.game === game.slug ? rulesOf(ref.game, ref.series) : null;
      if (!rules) throw new HttpError(404, "There's nothing to play there");
      const entry = (rules !== calendar && (await describe(game, ref))) || { key: ref.key };
      return rules.start(game, ref.series, entry);
    },
    find,
    has: async (game, ref) =>
      (!!game.manifest.daily && !!rulesOf(game.slug, ref.series)?.builtIn?.(game, ref.series)) ||
      (await describe(game, ref)) !== null,
    list,
    describe,
    stored,
    backfilled: async (game, series) =>
      (await store.get<{ n: number }>(
        'SELECT count(*) AS n FROM daily_content WHERE game = ? AND series = ? AND backfill = 1',
        game,
        series,
      ))!.n,
    async store({ game, series, key }, { content, title, backfill }) {
      await store.run(
        `INSERT INTO daily_content (game, series, key, title, added, backfill, content)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (game, series, key) DO UPDATE SET title = excluded.title,
         added = excluded.added, backfill = excluded.backfill, content = excluded.content`,
        game,
        series,
        key,
        title ?? null,
        now(),
        backfill ? 1 : 0,
        JSON.stringify(content),
      );
    },
  };
}
