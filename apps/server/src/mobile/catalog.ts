// The games the phone apps offer, in the shape native code reads.
import { byline } from 'zolvery/browse';
import {
  APP_PAGES,
  type AppCatalog,
  type AppGame,
  type AppSection,
  CATEGORIES,
  type Category,
  can,
  chatPath,
  chatPreset,
  type GameSummary,
  GUEST,
  inApp,
  playersOf,
  pngIcon,
  startsAhead,
  TERMS_VERSION,
} from 'zolvery/platform';
import { hasTables, playsLocally } from 'zolvery/runtime';
import { HttpError } from '../core/http';

function entry(g: GameSummary, players?: number): AppGame {
  const m = g.manifest;
  const { min, max } = playersOf(m);
  const chat = chatPreset(g);
  const size = chat && (players ?? chat.players);
  const path = `/play/${encodeURIComponent(g.slug)}`;
  const alone = !m.onlineOnly && playsLocally(m) && (m.seats.min === 1 || m.hasBot);
  return {
    slug: g.slug,
    name: m.name,
    description: m.description,
    category: g.meta?.category ?? null,
    length: g.meta?.length ?? null,
    icon: pngIcon(g),
    cover: pngIcon(g, 'game'),
    path,
    quick: alone ? `${path}?mode=local` : null,
    invite: hasTables(m) ? `${path}?mode=online` : null,
    seats: { min, max },
    daily: !!m.daily,
    realtime: !!m.realtime,
    featured: !!g.featured,
    ...(chat && size
      ? {
          chat: {
            players: size,
            sizes: chat.sizes,
            firstMove: startsAhead(m, size),
            start: chatPath(g.slug, size === chat.players ? undefined : size),
          },
        }
      : {}),
  };
}

/** Most recently played games a chat's list shows. */
export const RECENT = 8;

/** What shapes a chat's list for the player asking. */
export interface Personal {
  /** Orders slugs by popularity, starting from the hand-set `prior`. */
  rank?(slugs: string[], prior: string[]): string[];
  /** The player's favorites, newest first. */
  favorites?: readonly string[];
  /** Games the player played lately, newest first. */
  recent?: readonly string[];
}

/** The games the phone apps offer, in the order given. */
export const offered = (games: readonly GameSummary[]) =>
  games.filter((g) => inApp(g) && can(GUEST, 'game.view', g));

/** Slugs of the games a chat offers. */
export const chatGames = (games: readonly GameSummary[]) =>
  offered(games).flatMap((g) => (chatPreset(g) ? [g.slug] : []));

function count(q: URLSearchParams, name: string) {
  const asked = q.get(name);
  if (asked === null) return undefined;
  if (!/^[1-9]\d?$/.test(asked)) throw new HttpError(400, `${name} is a number of people`);
  return Number(asked);
}

/** Favorites, then recently played games, then the rest. Each game once. */
function sections(list: AppGame[], { favorites = [], recent = [] }: Personal): AppSection[] {
  const left = new Set(list.map((g) => g.slug));
  const take = (slugs: readonly string[], most = Infinity) => {
    const got: string[] = [];
    for (const s of slugs) if (got.length < most && left.delete(s)) got.push(s);
    return got;
  };
  return [
    { id: 'favorites', title: 'Favorites', games: take(favorites) },
    { id: 'recent', title: 'Recently played', games: take(recent, RECENT) },
    { id: 'popular', title: 'Most popular', games: [...left] },
  ].filter((s) => s.games.length);
}

/** Answers `GET /api/app/catalog`. `games` comes in the catalog's own order. */
export function appCatalog(
  games: readonly GameSummary[],
  q: URLSearchParams,
  personal: Personal = {},
): AppCatalog {
  const surface = q.get('for') ?? 'app';
  if (surface !== 'app' && surface !== 'chat') throw new HttpError(400, 'for is app or chat');
  const players = count(q, 'players');
  const people = count(q, 'people');

  let list: AppGame[];
  let parts: AppSection[] | undefined;
  if (surface === 'chat') {
    const chats = offered(games).flatMap((g) => {
      const chat = chatPreset(g);
      return chat ? [{ g, chat }] : [];
    });
    const prior = chats
      .filter((c) => c.chat.order !== undefined)
      .sort((a, b) => a.chat.order! - b.chat.order!)
      .map((c) => c.g.slug);
    const slugs = chats.map((c) => c.g.slug);
    const ranked = personal.rank?.(slugs, prior) ?? [
      ...prior,
      ...slugs.filter((s) => !prior.includes(s)),
    ];
    const at = new Map(ranked.map((s, i) => [s, i]));
    const misses = (c: (typeof chats)[number]) =>
      people !== undefined && !c.chat.sizes.includes(people) ? 1 : 0;
    const loved = new Set(personal.favorites);
    const all = chats
      .filter((c) => players === undefined || c.chat.sizes.includes(players))
      .sort((a, b) => misses(a) - misses(b) || at.get(a.g.slug)! - at.get(b.g.slug)!)
      .map(
        ({ g }): AppGame => ({
          ...entry(g, players),
          ...(loved.has(g.slug) ? { favorite: true as const } : {}),
        }),
      );
    parts = sections(all, personal);
    const bySlug = new Map(all.map((g) => [g.slug, g]));
    list = parts.flatMap((s) => s.games.map((slug) => bySlug.get(slug)!));
  } else {
    list = offered(games)
      .map((g) => ({ ...entry(g), detail: byline(g) }))
      .filter((g) => players === undefined || (g.seats.min <= players && players <= g.seats.max))
      .sort((a, b) => Number(b.featured) - Number(a.featured));
  }
  const used = new Set(list.map((g) => g.category));
  return {
    v: 1,
    terms: TERMS_VERSION,
    pages: APP_PAGES,
    categories: (Object.keys(CATEGORIES) as Category[])
      .filter((id) => used.has(id))
      .map((id) => ({ id, name: CATEGORIES[id] })),
    games: list,
    ...(parts ? { sections: parts } : {}),
  };
}
