// The games the phone apps offer, in the shape native code reads.
import {
  APP_PAGES,
  type AppCatalog,
  type AppGame,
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

/** Answers `GET /api/app/catalog`. `games` comes in the catalog's own order. */
export function appCatalog(games: readonly GameSummary[], q: URLSearchParams): AppCatalog {
  const surface = q.get('for') ?? 'app';
  if (surface !== 'app' && surface !== 'chat') throw new HttpError(400, 'for is app or chat');
  const asked = q.get('players');
  if (asked !== null && !/^[1-9]\d?$/.test(asked))
    throw new HttpError(400, 'players is a number of people');
  const players = asked === null ? undefined : Number(asked);
  const offered = games.filter((g) => inApp(g) && can(GUEST, 'game.view', g));

  let list: AppGame[];
  if (surface === 'chat') {
    list = offered
      .flatMap((g) => {
        const chat = chatPreset(g);
        if (!chat || (players !== undefined && !chat.sizes.includes(players))) return [];
        return [{ g, order: chat.order ?? Number.MAX_SAFE_INTEGER }];
      })
      .sort((a, b) => a.order - b.order)
      .map(({ g }) => entry(g, players));
  } else {
    list = offered
      .map((g) => entry(g))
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
  };
}
