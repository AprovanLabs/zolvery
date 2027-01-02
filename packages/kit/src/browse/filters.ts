// What the Filter control and the list of results offer, for any screen that draws them.
import { CATEGORIES, type GameSummary, LENGTHS, TAGS } from 'zolvery/platform';
import { type Topic, topicName, topics } from './search';
import {
  active,
  type Browse,
  COUNTS,
  categories,
  choices,
  extras,
  kept,
  type Quick,
  SORTS,
  type Sort,
  SWITCHES,
  type Switch,
} from './shelves';
import { isTopRated, isTrending, marked } from './standing';
import { plural } from './words';

/** Tags offered under an empty search box, and in Filter before it unfolds. */
export const FEW_TAGS = 6;
export const SOME_TAGS = 10;

export interface FilterOption {
  id: string;
  label: string;
  on: boolean;
  /** The browse after choosing this. */
  to: Browse;
}

export interface FilterGroup {
  id: string;
  title: string;
  /** `order` always has one choice, `one` has at most one, `many` has any number. */
  kind: 'order' | 'one' | 'many';
  options: FilterOption[];
  /** How many options show before the rest unfold under `more`. */
  shown?: number;
  more?: string;
}

/** The options of a group in view while it is folded. */
export const folded = <T extends { on: boolean }>(g: { options: T[]; shown?: number }) =>
  g.shown === undefined ? g.options : g.options.filter((o, i) => i < g.shown! || o.on);

/** The filters set in the Filter control, leaving out what the page itself is about. */
export const filtersOf = (b: Browse, page?: Topic) =>
  active(page?.tag ? { ...b, tag: undefined } : b);

/** The browse without anything the Filter control sets. */
export const unfiltered = (b: Browse, page?: Topic): Browse =>
  page ?? { q: b.q, collection: b.collection, remixes: b.remixes, like: b.like };

/** Whether the Filter control has anything to clear. */
export const anyFilter = (b: Browse, page?: Topic) =>
  filtersOf(b, page).length > 0 || !!b.sort || (!page && !!b.category);

/** The ways to order a list. Searches, favorites, and similar games have one of their own. */
function orders(games: GameSummary[], b: Browse): FilterOption[] {
  const own = b.q?.trim() ? 'Best match' : b.favorites ? 'Last added' : b.like ? 'Most alike' : '';
  const usual: Sort = b.rated ? 'rated' : 'popular';
  const now = b.sort ?? (own ? 'best' : usual);
  // Orders drawn from play and ratings wait until there is enough of either.
  const ready = (id: Sort) =>
    id === now ||
    (id === 'trending'
      ? marked(games, isTrending)
      : id === 'rated'
        ? marked(games, isTopRated)
        : true);
  const list: [Sort | 'best', string][] = (Object.entries(SORTS) as [Sort, string][]).filter(
    ([id]) => ready(id),
  );
  if (own) list.unshift(['best', own]);
  return list.map(([id, label]) => ({
    id,
    label,
    on: id === now,
    to: { ...b, sort: id === 'best' || (!own && b.rated && id === 'rated') ? undefined : id },
  }));
}

export interface FilterScope {
  /** The category or tag whose own page this is. */
  page?: Topic;
  /** What the choices are drawn from, when that isn't the whole catalog. */
  within?: Browse;
  /** Switches this screen can't honor. */
  without?: readonly Switch[];
  /** Offers collections here, for a screen with no other way to them. */
  collections?: boolean;
}

/** Everything the Filter control offers for this catalog. */
export function filterGroups(
  games: GameSummary[],
  b: Browse,
  loved: readonly string[] = [],
  { page, within = page, without = [], collections = false }: FilterScope = {},
): FilterGroup[] {
  const c = choices(games, within);
  const kinds = within && !page ? choices(games).categories : c.categories;
  const pick = <K extends 'category' | 'players' | 'length' | 'tag' | 'collection'>(
    id: string,
    key: K,
    title: string,
    names: Record<NonNullable<Browse[K]>, string>,
    ids: readonly NonNullable<Browse[K]>[],
  ): FilterGroup => ({
    id,
    title,
    kind: 'one',
    options: ids.map((v) => ({
      id: v,
      label: names[v],
      on: b[key] === v,
      to: { ...b, [key]: b[key] === v ? undefined : v },
    })),
  });
  const flip = (id: Switch | 'favorites', label: string): FilterOption => ({
    id,
    label,
    on: !!b[id],
    to: { ...b, [id]: b[id] ? undefined : true },
  });
  const mine = kept(games, loved).length > 0 || !!b.favorites;
  const tags = pick('tag', 'tag', 'Tags', TAGS, c.tags);
  const groups: FilterGroup[] = [
    { id: 'sort', title: 'Sort by', kind: 'order', options: orders(games, b) },
    ...(page ? [] : [pick('category', 'category', 'Category', CATEGORIES, kinds)]),
    pick('players', 'players', 'Players', COUNTS, c.counts),
    pick('length', 'length', 'Play time', LENGTHS, c.lengths),
    {
      id: 'ways',
      title: 'Ways to play',
      kind: 'many',
      options: [
        ...(mine ? [flip('favorites', 'Favorites only')] : []),
        ...(b.rated || (c.switches.includes('rated') && marked(games, isTopRated))
          ? [flip('rated', SWITCHES.rated)]
          : []),
        ...c.switches
          .filter((s) => s !== 'rated' && !without.includes(s))
          .map((s) => flip(s, SWITCHES[s])),
      ],
    },
    ...(page?.tag
      ? []
      : [
          c.tags.length > SOME_TAGS + 2 ? { ...tags, shown: SOME_TAGS, more: 'More tags' } : tags,
          pick('style', 'tag', 'Style', TAGS, c.styles),
        ]),
    ...(collections
      ? [
          pick(
            'collection',
            'collection',
            'Collection',
            Object.fromEntries(extras(games).collections.map((x) => [x.name, x.name])),
            extras(games).collections.map((x) => x.name),
          ),
        ]
      : []),
  ];
  return groups.filter((g) => g.options.length > 0);
}

/** The label of the button that closes the Filter control. */
export const showLabel = (n: number) => (n ? `Show ${plural(n, 'game')}` : 'No games match');

/** Filters set that no choice in the row shows, led by an order other than the usual. */
export function beside(b: Browse, tabs: Quick[], page?: Topic) {
  const chips = filtersOf(b, page).filter(
    (a) => !tabs.some((t) => t.id !== 'all' && t.is(b) && !t.is(a.without)),
  );
  if (b.sort && b.sort !== 'popular')
    chips.unshift({ label: SORTS[b.sort], without: { ...b, sort: undefined } });
  return chips;
}

/** How many filters the Filter button counts. The Favorites tab speaks for itself. */
export const filterCount = (b: Browse, tabs: Quick[]) =>
  active(tabs.find((t) => t.is(b))?.id === 'favorites' ? { ...b, favorites: undefined } : b).length;

/** The heading of a list that is about one thing, such as games like another. */
export function scopeOf(games: readonly GameSummary[], b: Browse, tabs: Quick[]) {
  const root = b.remixes && games.find((g) => g.slug === b.remixes);
  const like = b.like && games.find((g) => g.slug === b.like);
  return b.remixes
    ? root
      ? `Remixes of ${root.manifest.name}`
      : 'Remixes'
    : b.like
      ? like
        ? `Games like ${like.manifest.name}`
        : 'Similar games'
      : b.collection || (b.favorites && !tabs.length ? 'Favorites' : undefined);
}

/** Whether filters narrow a list. */
export const narrowed = (b: Browse, chips: readonly unknown[], page?: Topic) =>
  chips.length > 0 || filtersOf(b, page).length > 0 || (!page && !!b.category);

/** Categories and tags to offer beside results: those matching, or a way out of none. */
export function suggestions(
  games: GameSummary[],
  b: Browse,
  found: number,
  limited: boolean,
): {
  matching: { topic: Topic; name: string; count: number }[];
  ways: { topic: Topic; name: string }[];
} {
  const q = b.q?.trim();
  if (!q || limited) return { matching: [], ways: [] };
  return {
    matching: topics(games, q),
    ways: found
      ? []
      : categories(games).map((category) => ({
          topic: { category },
          name: topicName({ category }),
        })),
  };
}

/** What an empty list says. */
export function nothingFound(b: Browse, limited: boolean) {
  const q = b.q?.trim();
  return q
    ? limited
      ? `Nothing here matches “${q}”.`
      : `Nothing matches “${q}”.`
    : 'Try fewer filters.';
}
