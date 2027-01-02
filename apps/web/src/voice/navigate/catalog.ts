// Finds games and parts of the catalog from what a player says. Everything
// here runs on the device and answers only in the catalog's own words.
import {
  type Browse,
  browsePath,
  catalogWords,
  categories,
  extras,
  GROUPS_PATH,
  offeredTags,
  pagePath,
  type Topic,
  topicName,
} from 'zolvery/browse';
import { CATEGORY_INFO, type GameSummary, isPublic, tagInfo } from 'zolvery/platform';
import { type KnownName, matchKnown } from 'zolvery/voice';

/** A part of the catalog. */
export interface Shelf {
  name: string;
  to: string;
  topic?: Topic;
}

export interface Found<T> {
  hits: T[];
  exact: boolean;
}

const WAYS: [string, Browse, string[]][] = [
  ['All games', { all: true }, ['every game', 'everything', 'all the games', 'games list']],
  ['All categories', {}, []],
  ['Daily games', { daily: true }, ['daily', 'dailies', 'daily puzzles', "today's games", 'today']],
  [
    'Favorites',
    { favorites: true },
    ['favourites', 'my favorites', 'favorite games', 'saved games'],
  ],
  ['Solo games', { players: 'solo' }, ['solo', 'single player', 'singleplayer', 'one player']],
  ['Multiplayer games', { players: 'multiplayer' }, ['multiplayer']],
  ['Quick games', { length: 'quick' }, ['short games']],
  ['Long games', { length: 'long' }, []],
  ['Newest games', { sort: 'newest' }, ['new games', 'latest games', 'newest']],
  ['Popular games', { sort: 'popular' }, ['most popular', 'popular']],
  ['Trending games', { sort: 'trending' }, ['trending', "what's trending", 'whats trending']],
  ['Top rated games', { sort: 'rated' }, ['top rated', 'best games', 'highest rated']],
  ['Offline games', { offline: true }, ['offline']],
  ['Real-time games', { realtime: true }, ['realtime']],
  ['Pass and play games', { shared: true }, ['pass and play']],
  ['2 players', { players: '2' }, ['two player', '2 player', 'games for 2', 'for 2 players']],
  ['3 players', { players: '3' }, ['three player', '3 player', 'games for 3', 'for 3 players']],
  ['4 players', { players: '4' }, ['four player', '4 player', 'games for 4', 'for 4 players']],
  ['5 or more players', { players: '5' }, ['5 players', 'five players', 'games for 5']],
];

/** Words around what is searched for. */
const AROUND =
  /^(?:(?:some|any|a|an|the|me|something|games?|puzzles?|about|with|like|involving|on|of|for|that|are|is|i|can|play|to|kind|type|sort) )+/;
const AFTER = /(?: (?:games?|category|section|page|stuff|things?))+$/;

export const bare = (t: string) => {
  const cut = t.replace(AROUND, '').replace(AFTER, '').trim();
  return cut || t;
};

export interface Catalog {
  games: GameSummary[];
  bySlug: Map<string, GameSummary>;
  shelves: Shelf[];
  game(said: string, loose?: boolean): Found<GameSummary> | null;
  shelf(said: string, loose?: boolean): Found<Shelf> | null;
  /** A search in the catalog's own words. */
  words(said: string): string | null;
}

function index<T>(list: { item: T; name: string; aliases?: readonly string[] }[]) {
  const known: KnownName[] = list.map((x) => ({ name: x.name, aliases: x.aliases }));
  const at = new Map<string, T[]>();
  for (const x of list) at.set(x.name, [...(at.get(x.name) ?? []), x.item]);
  return (said: string, loose = false): Found<T> | null => {
    const m = said ? matchKnown(said, known, loose) : null;
    return m && { hits: m.names.flatMap((n) => at.get(n) ?? []).slice(0, 3), exact: m.exact };
  };
}

export function catalogOf(all: readonly GameSummary[]): Catalog {
  const games = all.filter(isPublic);
  const topics: Topic[] = [
    ...categories(games).map((category) => ({ category })),
    ...[...offeredTags(games), ...extras(games).styles].map((tag) => ({ tag })),
  ];
  const shelves = [
    ...WAYS.map(([name, b, aliases]) => ({
      name,
      aliases,
      item: { name, to: name === 'All categories' ? GROUPS_PATH : browsePath(b) } as Shelf,
    })),
    ...topics.map((topic) => {
      const name = topicName(topic);
      const also = topic.category ? CATEGORY_INFO[topic.category].also : tagInfo(topic.tag).also;
      return {
        name,
        aliases: [name, ...(also ?? [])].flatMap((n) => {
          const other = /[^s]s$/i.test(n) ? n.slice(0, -1) : `${n}s`;
          return [n, other, `${n} games`, `${other} games`];
        }),
        item: { name, to: pagePath(topic), topic } as Shelf,
      };
    }),
  ];
  shelves[1].aliases = ['categories', 'browse', 'browse games', 'genres', 'all genres'];
  const game = index(
    games.map((g) => ({ item: g, name: g.manifest.name, aliases: g.meta?.aliases })),
  );
  const shelf = index(shelves);
  return {
    games,
    bySlug: new Map(games.map((g) => [g.slug, g])),
    shelves: shelves.map((s) => s.item),
    game: (said, loose) => game(said, loose),
    shelf(said, loose) {
      const whole = shelf(said);
      if (whole?.exact) return whole;
      return shelf(bare(said), loose) ?? whole;
    },
    words: (said) => catalogWords(games, said) ?? catalogWords(games, bare(said)),
  };
}
