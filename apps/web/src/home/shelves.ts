import {
  CATEGORIES,
  type Category,
  currentSlugs,
  formerSlugs,
  type GameSummary,
  isBroad,
  isCategory,
  isLength,
  isPublic,
  isTag,
  LENGTHS,
  type Length,
  playerRange,
  TAG_IDS,
  TAGS,
  type Tag,
  tagInfo,
} from 'zolvery/platform';
import { plural } from '../app/format';
import {
  facts,
  fold,
  offers,
  picks,
  roots,
  type Suggestion,
  similar,
  tagCounts,
} from '../discovery/model';
import { playersOf } from '../play/model';
import { search, type Topic } from './search';

/** Catalogs longer than this offer filters and shelves. */
export const MANY = 10;
/** Days a game stays on the New shelf. */
const NEW_DAYS = 30;
const CAP = {
  favorites: 5,
  today: 3,
  again: 3,
  picks: 3,
  popular: 5,
  shelf: 3,
  rest: 6,
  collections: 3,
};

export interface Shelf {
  title: string;
  games: GameSummary[];
  /** Where to see every game of this shelf, when it shows only some. */
  more?: Browse;
}

export interface Shelves {
  /** The player's favorites, above everything else. */
  favorites: Shelf | null;
  /** The game in the large card. */
  lead: GameSummary | null;
  /** True when `lead` and `today` are daily games. */
  daily: boolean;
  today: GameSummary[];
  /** True when more daily games exist than `today` shows. */
  moreToday: boolean;
  again: GameSummary[];
  picks: Suggestion[];
  shelves: Shelf[];
}

/** A stable pick that changes with the day. */
function pick<T>(items: T[], day: string): T | null {
  if (!items.length) return null;
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) || 0;
  return items[n % items.length];
}

/**
 * The day's pick from the games moderators approved. Without any, first-party
 * games lead, and turn-based games go before real-time ones.
 */
function feature(games: GameSummary[], day: string) {
  // By slug, so the pick holds while the order of popularity shifts.
  const approved = games.filter((g) => g.featured).sort((a, b) => a.slug.localeCompare(b.slug));
  if (approved.length) return pick(approved, day);
  const house = games.filter((g) => g.ownerId === null);
  const pool = house.length ? house : games;
  const calm = pool.filter((g) => !g.manifest.realtime);
  return pick(calm.length ? calm : pool, day);
}

const newest = (a: GameSummary, b: GameSummary) => (b.listedAt ?? 0) - (a.listedAt ?? 0);

/** Categories in the catalog, largest first. */
export function categories(games: readonly GameSummary[]): Category[] {
  const n = new Map<Category, number>();
  for (const g of games) {
    const c = g.meta?.category;
    if (isCategory(c)) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return (Object.keys(CATEGORIES) as Category[])
    .filter((c) => n.has(c))
    .sort((a, b) => n.get(b)! - n.get(a)!);
}

function collections(games: readonly GameSummary[]): string[] {
  return [...new Set(games.flatMap((g) => g.collections ?? []))];
}

/** The public games among `slugs`, in that order. Games that are gone drop out. */
export function kept(games: readonly GameSummary[], slugs: readonly string[]): GameSummary[] {
  if (!slugs.length) return [];
  const shown = games.filter(isPublic);
  const bySlug = new Map(shown.map((g) => [g.slug, g]));
  return currentSlugs(slugs, formerSlugs(shown)).flatMap((s) => bySlug.get(s) ?? []);
}

export interface Viewer {
  /** Slugs of this player's favorites, newest first. */
  favorites?: readonly string[];
  /** Games this player shouldn't be offered. */
  skip?: (g: GameSummary) => boolean;
  now?: number;
}

/**
 * Each game appears once, in the order given, which is most popular first.
 * `optional` includes games that offer a daily match beside ordinary play
 * among today's.
 */
export function arrange(
  all: GameSummary[],
  day: string,
  recent: string[],
  optional = false,
  { skip = () => false, now = Date.now(), favorites = [] }: Viewer = {},
): Shelves {
  const shown = all.filter(isPublic);
  const games = fold(shown).kept;
  const long = games.length > MANY;
  const isDaily = (g: GameSummary) =>
    !!g.manifest.daily && (optional || !g.manifest.daily.optional);
  const daily = games.filter(isDaily);
  // Approved games lead even when none of them is a daily game.
  const elsewhere = games.some((g) => g.featured) && !daily.some((g) => g.featured);
  const lead = feature(daily.length && !elsewhere ? daily : games, day);
  const taken = new Set(lead ? [lead.slug] : []);
  const free = (list: GameSummary[]) => list.filter((g) => !taken.has(g.slug));
  const take = (list: GameSummary[], cap = Infinity) => {
    const got = free(list).slice(0, cap);
    for (const g of got) taken.add(g.slug);
    return got;
  };

  // Favorites lead the page. The featured game may be among them too.
  const loved = kept(shown, favorites);
  const lovedSlugs = loved.map((g) => g.slug);
  const cut = long && loved.length > CAP.favorites + 1;
  const shelf = cut ? loved.slice(0, CAP.favorites) : loved;
  for (const g of shelf) taken.add(g.slug);

  // Dailies the player knows come first when not all fit.
  const known = (g: GameSummary) => (recent.includes(g.slug) ? 0 : 1);
  const others = elsewhere ? [] : free(daily);
  const today = long
    ? take(
        [...others].sort((a, b) => known(a) - known(b)),
        CAP.today,
      )
    : take(others);

  const bySlug = new Map(shown.map((g) => [g.slug, g]));
  const left = free(games).length;
  // A short catalog reads better as one list.
  const again =
    left > 5
      ? take(
          recent.flatMap((s) => bySlug.get(s) ?? []),
          CAP.again,
        )
      : [];
  const base = {
    favorites: shelf.length
      ? {
          title: 'Favorites',
          games: shelf,
          ...(cut ? { more: { favorites: true as const } } : {}),
        }
      : null,
    lead,
    daily: daily.length > 0 && !elsewhere,
    today,
    moreToday: others.length > today.length,
  };

  if (!long) {
    const rest = free(games);
    return {
      ...base,
      again,
      picks: [],
      shelves: rest.length
        ? [{ title: again.length || shelf.length ? 'More games' : 'Games', games: rest }]
        : [],
    };
  }

  const chosen = picks(shown, recent, (g) => taken.has(g.slug) || skip(g), CAP.picks, lovedSlugs);
  take(chosen.map((p) => p.game));

  const shelves: Shelf[] = [];
  const add = (title: string, list: GameSummary[], cap: number, more: Browse, least = 1) => {
    const open = free(list);
    if (open.length < least) return;
    shelves.push({
      title,
      games: take(open, cap),
      ...(list.length > Math.min(cap, open.length) ? { more } : {}),
    });
  };
  if (elsewhere) add('Today', daily, CAP.today, { daily: true });
  add('Popular', games, CAP.popular, { sort: 'popular' });
  add(
    'New',
    games.filter((g) => g.listedAt && now - g.listedAt < NEW_DAYS * 86_400_000).sort(newest),
    CAP.shelf,
    { sort: 'newest' },
  );
  for (const c of collections(games).slice(0, CAP.collections))
    add(
      c,
      games.filter((g) => g.collections?.includes(c)),
      CAP.shelf,
      { collection: c },
      2,
    );
  for (const c of categories(games))
    add(
      CATEGORIES[c],
      games.filter((g) => g.meta?.category === c),
      CAP.shelf,
      { category: c },
      2,
    );
  const rest = free(games);
  if (rest.length)
    shelves.push({
      title: 'More games',
      // One game past the cap is shorter than a link to it.
      ...(rest.length > CAP.rest + 1
        ? { games: rest.slice(0, CAP.rest), more: { sort: 'popular' } }
        : { games: rest }),
    });
  return { ...base, again, picks: chosen, shelves };
}

export function byline(g: GameSummary, remixes = 0): string {
  const { daily } = g.manifest;
  const parts = [];
  if (daily) parts.push('Daily');
  // A daily match has one seat, so only games for more players need their count.
  if (!daily || (daily.optional && playerRange(g).max > 1)) parts.push(playersOf(g));
  if (isLength(g.meta?.length)) parts.push(LENGTHS[g.meta.length]);
  if (g.ownerId) parts.push(`by ${g.author}`);
  if (g.liked !== undefined) parts.push(`${g.liked}% liked it`);
  if (remixes) parts.push(plural(remixes, 'remix', 'remixes'));
  return parts.join(' · ');
}

// ---- Browsing

export const SORTS = { popular: 'Popular', newest: 'Newest', az: 'A–Z' } as const;
export type Sort = keyof typeof SORTS;

export const COUNTS = {
  solo: 'Solo',
  multiplayer: 'Multiplayer',
  '2': '2 players',
  '3': '3 players',
  '4': '4 players',
  '5': '5 or more',
} as const;
export type Count = keyof typeof COUNTS;
// Listed, since objects put numeric keys first.
const COUNT_IDS: Count[] = ['solo', 'multiplayer', '2', '3', '4', '5'];

export const SWITCHES = {
  daily: 'Daily game',
  computer: 'Play the computer',
  offline: 'Works offline',
  shared: 'Pass and play',
  realtime: 'Real-time',
} as const;
export type Switch = keyof typeof SWITCHES;

/** What the home page's address asks for. */
export interface Browse {
  q?: string;
  /** Only the player's favorites. */
  favorites?: true;
  category?: Category;
  players?: Count;
  length?: Length;
  tag?: Tag;
  daily?: true;
  computer?: true;
  offline?: true;
  shared?: true;
  realtime?: true;
  collection?: string;
  /** The slug of a game whose remixes to show. */
  remixes?: string;
  /** The slug of a game whose similar games to show. */
  like?: string;
  sort?: Sort;
}

const own = <T extends object>(set: T, v: string | null): (keyof T & string) | undefined =>
  v !== null && Object.hasOwn(set, v) ? (v as keyof T & string) : undefined;
const SWITCH_IDS = Object.keys(SWITCHES) as Switch[];

export function readBrowse(query: string): Browse {
  const p = new URLSearchParams(query);
  const b: Browse = {};
  const q = p.get('q')?.slice(0, 80);
  if (q) b.q = q;
  if (p.get('favorites') === '1') b.favorites = true;
  const category = p.get('category');
  if (isCategory(category)) b.category = category;
  const count = own(COUNTS, p.get('players'));
  if (count) b.players = count;
  const length = p.get('length');
  if (isLength(length)) b.length = length;
  const tag = p.get('tag');
  if (isTag(tag)) b.tag = tag;
  for (const s of SWITCH_IDS) if (p.get(s) === '1') b[s] = true;
  const collection = p.get('collection');
  if (collection) b.collection = collection;
  const remixes = p.get('remixes');
  if (remixes) b.remixes = remixes;
  const like = p.get('like');
  if (like) b.like = like;
  const sort = own(SORTS, p.get('sort'));
  if (sort) b.sort = sort;
  return b;
}

export function browsePath(b: Browse): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(b)) if (v) p.set(k, v === true ? '1' : v);
  const s = p.toString();
  return s ? `/?${s}` : '/';
}

// ---- Pages for one category or tag

/** The category or tag a page such as `/browse/solitaire` is about. */
export function topicOf(id: string | undefined): Topic | null {
  if (isCategory(id)) return { category: id };
  return isTag(id) ? { tag: id } : null;
}

/** What a page's address asks for, with its own category or tag fixed. */
export function readPage(topic: Topic, query: string): Browse {
  const { q: _q, remixes: _r, like: _l, collection: _c, ...b } = readBrowse(query);
  return { ...b, ...topic };
}

/** The page for a category or tag, narrowed by the rest of `b`. */
export function pagePath(topic: Topic, b: Browse = {}): string {
  const own = topic.category ? 'category' : 'tag';
  const query = browsePath({ ...b, [own]: undefined }).slice(1);
  return `/browse/${topic.category ?? topic.tag}${query}`;
}

/** Whether the address asks for a list in place of the shelves. */
export const browsing = (b: Browse) =>
  Object.entries(b).some(([k, v]) => (k === 'q' ? !!(v as string)?.trim() : !!v));

function fitsCount(g: GameSummary, c: Count) {
  const { min, max } = playerRange(g);
  if (c === 'solo') return min === 1;
  if (c === 'multiplayer') return max > 1;
  const n = Number(c);
  return c === '5' ? max >= 5 : min <= n && n <= max;
}

export function matches(g: GameSummary, b: Browse): boolean {
  if (b.category && g.meta?.category !== b.category) return false;
  if (b.players && !fitsCount(g, b.players)) return false;
  if (b.length && g.meta?.length !== b.length) return false;
  if (b.tag && !g.meta?.tags?.includes(b.tag)) return false;
  if (b.collection && !g.collections?.includes(b.collection)) return false;
  if (SWITCH_IDS.some((s) => b[s])) {
    const f = facts(g);
    if (SWITCH_IDS.some((s) => b[s] && !f[s])) return false;
  }
  return true;
}

/** The most similar games listed for one game. */
const ALIKE = 24;

/**
 * The games a browse asks for, and the remixes folded under each. Favorites
 * come newest first and each stands for itself.
 */
export function browse(all: GameSummary[], b: Browse, favorites: readonly string[] = []) {
  const shown = all.filter(isPublic);
  const family = roots(shown);
  let list = (b.favorites ? kept(shown, favorites) : shown).filter((g) => matches(g, b));
  if (b.remixes) list = list.filter((g) => family.get(g.slug) === b.remixes);
  if (b.like) {
    const from = shown.find((g) => g.slug === b.like);
    const allowed = new Set(list);
    list = from ? similar(from, shown, (g) => !allowed.has(g), ALIKE) : [];
  }
  const q = b.q?.trim();
  if (q) list = search(list, q);
  const { kept: found, count } =
    b.remixes || b.favorites
      ? { kept: list, count: new Map<string, number>() }
      : fold(list, family);
  const games =
    b.sort === 'newest'
      ? [...found].sort(newest)
      : b.sort === 'az'
        ? [...found].sort((x, y) =>
            x.manifest.name.localeCompare(y.manifest.name, 'en', { numeric: true }),
          )
        : b.sort === 'popular' && (q || b.favorites || b.like)
          ? shown.filter((g) => found.includes(g))
          : found;
  return { games, count };
}

/** The filters set in the Filter control, each with its name and how to drop it. */
export function active(b: Browse): { label: string; without: Browse }[] {
  const out: { label: string; without: Browse }[] = [];
  const add = (k: keyof Browse, label: string | undefined) => {
    if (label) out.push({ label, without: { ...b, [k]: undefined } });
  };
  add('favorites', b.favorites && 'Favorites');
  add('players', b.players && (b.players === '5' ? '5+ players' : COUNTS[b.players]));
  add('length', b.length && LENGTHS[b.length]);
  add('tag', b.tag && TAGS[b.tag]);
  for (const s of SWITCH_IDS) add(s, b[s] && SWITCHES[s]);
  return out;
}

/** Specific tags offered to players, those of the most popular games first. */
export function offeredTags(all: readonly GameSummary[], among = all): Tag[] {
  const counts = tagCounts(all);
  const weight = new Map<Tag, number>();
  fold(among.filter(isPublic)).kept.forEach((g, i) => {
    for (const t of g.meta?.tags ?? [])
      if (isTag(t) && !isBroad(t) && offers(counts, t))
        weight.set(t, (weight.get(t) ?? 0) + 1 + 1 / (1 + i / 20));
  });
  return [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)!);
}

/** Choices in the Filter control that would narrow this catalog, or the part of it `within`. */
export function choices(all: GameSummary[], within: Browse = {}) {
  const games = all.filter(isPublic).filter((g) => matches(g, within));
  const narrows = (b: Browse) => {
    const n = games.filter((g) => matches(g, b)).length;
    return n > 0 && n < games.length;
  };
  const counts = tagCounts(all);
  return {
    counts: COUNT_IDS.filter((players) => narrows({ players })),
    lengths: (Object.keys(LENGTHS) as Length[]).filter((length) => narrows({ length })),
    tags: offeredTags(all, games).filter((tag) => narrows({ tag })),
    styles: TAG_IDS.filter((tag) => isBroad(tag) && offers(counts, tag) && narrows({ tag })),
    switches: SWITCH_IDS.filter((s) => narrows({ [s]: true })),
  };
}

export interface Quick {
  id: string;
  label: string;
  is: (b: Browse) => boolean;
  /** The browse with this choice made. */
  to: (b: Browse) => Browse;
}

/**
 * The one row of choices above the list: categories, or the ways to play when
 * no game has a category. Empty for a short catalog.
 */
export function quick(
  all: GameSummary[],
  b: Browse = {},
  favorites: readonly string[] = [],
): Quick[] {
  const games = all.filter(isPublic);
  if (games.length <= MANY) return [];
  const tabs = kindsOf(games, b);
  if (!b.favorites && !kept(games, favorites).length) return tabs;
  const [every, ...rest] = tabs.length
    ? tabs
    : [{ id: 'all', label: 'All', is: () => true, to: (x: Browse) => x }];
  const leave = (t: Quick): Quick => ({ ...t, to: (x) => ({ ...t.to(x), favorites: undefined }) });
  // With a category chosen as well, the category stays marked.
  const mine: Quick = {
    id: 'favorites',
    label: 'Favorites',
    is: (x) => !!x.favorites && !rest.some((t) => t.is(x)),
    to: (x) => ({ ...every.to(x), favorites: true }),
  };
  return [{ ...leave(every), is: (x) => !x.favorites && every.is(x) }, mine, ...rest.map(leave)];
}

function kindsOf(games: GameSummary[], b: Browse): Quick[] {
  const kinds = categories(games);
  if (b.category && !kinds.includes(b.category)) kinds.push(b.category);
  if (kinds.length)
    return [
      {
        id: 'all',
        label: 'All',
        is: (x) => !x.category,
        to: (x) => ({ ...x, category: undefined }),
      },
      ...kinds.map((c) => ({
        id: c,
        label: CATEGORIES[c],
        is: (x: Browse) => x.category === c,
        to: (x: Browse) => ({ ...x, category: c }),
      })),
    ];
  const { counts, switches } = choices(games);
  const off = (x: Browse): Browse => ({
    ...x,
    daily: undefined,
    players: x.players === 'solo' || x.players === 'multiplayer' ? undefined : x.players,
  });
  const out: Quick[] = counts
    .filter((c) => c === 'solo' || c === 'multiplayer')
    .map((c) => ({
      id: c,
      label: COUNTS[c],
      is: (x) => x.players === c,
      to: (x) => ({ ...off(x), players: c }),
    }));
  if (switches.includes('daily'))
    out.push({
      id: 'daily',
      label: 'Daily',
      is: (x) => !!x.daily,
      to: (x) => ({ ...off(x), daily: true }),
    });
  if (!out.length) return [];
  return [{ id: 'all', label: 'All', is: (x) => !out.some((o) => o.is(x)), to: off }, ...out];
}

/** The one row of choices that narrows a category's page by tag, or a tag's by players. */
export function narrowing(all: GameSummary[], topic: Topic): Quick[] {
  const c = choices(all, topic);
  const chip = <K extends 'tag' | 'players' | 'length'>(
    k: K,
    v: NonNullable<Browse[K]>,
    label: string,
  ): Quick => ({
    id: v,
    label,
    is: (x) => x[k] === v,
    to: (x) => ({ ...x, [k]: v }),
  });
  let k: 'tag' | 'players' | 'length' = 'tag';
  let out: Quick[] = [];
  if (topic.category) {
    const away = (t: Tag) => (tagInfo(t).home === topic.category ? 0 : 1);
    out = [...c.tags].sort((x, y) => away(x) - away(y)).map((t) => chip('tag', t, TAGS[t]));
  }
  if (!out.length) {
    k = 'players';
    out = c.counts
      .filter((n) => n !== 'multiplayer')
      .map((n) => chip('players', n, n === '5' ? '5+ players' : COUNTS[n]));
  }
  if (out.length < 2) {
    k = 'length';
    out = c.lengths.map((l) => chip('length', l, LENGTHS[l]));
  }
  if (!out.length) return [];
  return [
    { id: 'all', label: 'All', is: (x) => !x[k], to: (x) => ({ ...x, [k]: undefined }) },
    ...out,
  ];
}
