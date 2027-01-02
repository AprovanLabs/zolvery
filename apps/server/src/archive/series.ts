// Listing and playing the entries of any series. Only a `SeriesKind` knows
// what its keys mean.
import {
  type Actor,
  botName,
  type Entitlement,
  type GameDetail,
  type LiveMatch,
  type SeriesEntry,
  type SeriesPage,
  type StartReplay,
} from 'zolvery/platform';
import type { App } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body, serializer, withinAllowance } from '../core/shared';
import type { Entry, SeriesRules } from '../matches/series';
import { MATCHES, type MatchRecord, type Player } from '../matches/service';

const L = BUDGET.archive;

/** What a kind tells players when it refuses. */
export interface SeriesWords {
  /** The game has no such series. */
  none: string;
  /** The key is malformed. */
  invalid: string;
  /** The entry isn't open. */
  missing: string;
  /** The viewer may not play the entry. */
  locked: string;
}

const WORDS: SeriesWords = {
  none: 'This game has nothing like that',
  invalid: "That isn't a valid entry",
  missing: "There's nothing to play there",
  locked: "That isn't open to you",
};

/** One kind of series, such as the calendar. */
export interface SeriesKind extends SeriesRules {
  words?: SeriesWords;
  /** Whether the game offers this series. */
  offers(game: GameDetail, series: string): boolean;
  valid(key: string): boolean;
  /** Whether the entry may be played now by anyone. */
  open(game: GameDetail, series: string, key: string): Promise<boolean>;
  /** Up to `limit` open entries after `cursor`, in the order players see them. */
  list(game: GameDetail, series: string, cursor: string | null, limit: number): Promise<Entry[]>;
  /** Whether this viewer may play the entry. */
  allows(actor: Actor, game: GameDetail, series: string, entry: Entry): boolean;
  /** A short sentence on what is open to this viewer, when not everything is. */
  note?(actor: Actor, game: GameDetail, series: string): Promise<string | null>;
  /** The entitlement that opens more to this viewer. Pages with a `note` carry it. */
  unlock?(actor: Actor, game: GameDetail, series: string): Entitlement | null;
}

export function createSeries(app: App) {
  const matches = app.services.get(MATCHES);
  const starts = limiter(L.startsPerMinute, 60_000);
  const serial = serializer();
  const kinds: ((game: string, series: string) => SeriesKind | null)[] = [];

  const kindOf = (game: string, series: string) => {
    for (const find of kinds) {
      const kind = find(game, series);
      if (kind) return kind;
    }
    return null;
  };
  matches.series.define(kindOf);

  const need = (game: GameDetail, series: string) => {
    const kind = kindOf(game.slug, series);
    const words = kind?.words ?? WORDS;
    if (!kind?.offers(game, series)) throw new HttpError(404, words.none);
    return { kind, words };
  };

  // A finished replay reopens too, so going back to it keeps the result.
  const usable = async (r: MatchRecord | null, game: GameDetail) =>
    !!r &&
    !!r.match &&
    (r.status === 'finished' ||
      // A real-time run that began can't be resumed.
      (r.status === 'open' && !(r.mode === 'replay' && r.match.seq))) &&
    (r.version === game.version || (await app.catalog.rules(r.version)) !== null);

  return {
    /** Adds a kind. `find` answers for the series it owns. */
    add(find: (game: string, series: string) => SeriesKind | null) {
      kinds.push(find);
    },

    async page(
      actor: Actor,
      game: GameDetail,
      series: string,
      cursor: string | null,
      limit: number,
    ): Promise<SeriesPage> {
      const { kind, words } = need(game, series);
      if (cursor !== null && !kind.valid(cursor)) throw new HttpError(400, words.invalid);
      const found = await kind.list(game, series, cursor, limit + 1);
      const shown = found.slice(0, limit);
      const out = new Map<string, SeriesEntry>(
        shown.map((e) => [
          e.key,
          kind.allows(actor, game, series, e) ? { ...e } : { ...e, locked: true },
        ]),
      );
      if (actor.id && shown.length)
        for (const r of await matches.progress(game.slug, series, actor.id, [...out.keys()])) {
          const e = out.get(r.key);
          if (!e) continue;
          if (!r.archived) e.played = { result: r.result };
          else if (r.status !== 'closed') e.replay = { status: r.status, result: r.result };
        }
      const note = await kind.note?.(actor, game, series);
      const unlock = note && kind.unlock?.(actor, game, series);
      const page: SeriesPage = {
        entries: [...out.values()],
        next: found.length > limit ? shown[limit - 1].key : null,
        ...(note ? { note } : {}),
        ...(unlock ? { unlock } : {}),
      };
      if (actor.id && cursor === null) {
        const left = await matches.archived(game.slug, series, actor.id);
        if (
          left?.entry &&
          left.status === 'open' &&
          left.match?.seq &&
          (await usable(left, game))
        ) {
          const entry = (await matches.series.describe(game, left.entry)) ?? {
            key: left.entry.key,
          };
          if (kind.allows(actor, game, series, entry)) page.unfinished = entry.key;
        }
      }
      return page;
    },

    /** Reopens or starts the viewer's replay. The caller has checked `game.rank`. */
    async play(
      actor: Actor,
      game: GameDetail,
      series: string,
      key: string,
      read: () => Promise<unknown>,
    ): Promise<LiveMatch> {
      const { kind, words } = need(game, series);
      if (!kind.valid(key)) throw new HttpError(400, words.invalid);
      const { fresh } = body<StartReplay>(await read());
      if (!(await kind.open(game, series, key))) throw new HttpError(404, words.missing);
      const ref = { game: game.slug, series, key };
      if (
        !kind.allows(actor, game, series, (await matches.series.describe(game, ref)) ?? { key })
      ) {
        const unlock = kind.unlock?.(actor, game, series);
        throw unlock
          ? new HttpError(403, words.locked, 'plan', unlock)
          : new HttpError(403, words.locked);
      }
      const player = actor.id!;
      const record = await serial(`${player}\n${game.slug}`, async () => {
        const last = await matches.archived(game.slug, series, player, key);
        if (fresh !== true && (await usable(last, game))) return last!;
        starts(player);
        const n = game.manifest.seats.min;
        const seats = Array.from(
          { length: n },
          (_, i): Player =>
            i === 0
              ? { player, name: actor.name }
              : { player: null, name: botName(i, n - 1), bot: 'medium' },
        );
        return withinAllowance(app, actor, game, () => matches.create({ game, seats, entry: ref }));
      });
      return matches.view(record, player);
    },

    /** Closes the viewer's unfinished replay of an entry. Finished ones stay. */
    async discard(actor: Actor, game: GameDetail, series: string, key: string) {
      const { kind, words } = need(game, series);
      if (!kind.valid(key)) throw new HttpError(400, words.invalid);
      const player = actor.id;
      if (!player) throw new HttpError(401, 'Sign in first');
      await serial(`${player}\n${game.slug}`, async () => {
        const last = await matches.archived(game.slug, series, player, key);
        if (last?.status === 'open') await matches.close(last.id);
      });
    },
  };
}
