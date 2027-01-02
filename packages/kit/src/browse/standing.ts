// What players' play and ratings say about games, categories, and tags.
// Everything here is empty or zero while too few have played.
import {
  type Category,
  type GameSummary,
  isBroad,
  isCategory,
  isTag,
  type Tag,
} from 'zolvery/platform';

/** Games that must carry a mark before lists offer to sort or filter by it. */
export const MARKED_LEAST = 3;
/** Trending games a category or tag needs to trend itself. */
const GROUP_LEAST = 2;
/** Categories that may trend at once. */
const GROUPS_MOST = 2;

export const isTrending = (g: Pick<GameSummary, 'trending'>) => g.trending !== undefined;
export const isTopRated = (g: Pick<GameSummary, 'topRated'>) => g.topRated !== undefined;

/** Whether enough games carry the mark to build on. */
export const marked = (games: readonly GameSummary[], has: (g: GameSummary) => boolean) => {
  let n = 0;
  for (const g of games) if (has(g) && ++n >= MARKED_LEAST) return true;
  return false;
};

/** Marked games by place, then the rest as they came. */
export function byPlace(games: readonly GameSummary[], key: 'trending' | 'topRated') {
  const at = (g: GameSummary) => g[key] ?? Number.MAX_SAFE_INTEGER;
  return [...games].sort((a, b) => at(a) - at(b));
}

/** Best rated first, then other rated games, then the rest as they came. */
export function byRating(games: readonly GameSummary[]) {
  const at = (g: GameSummary) =>
    g.topRated !== undefined ? g.topRated : g.liked !== undefined ? 1e6 - g.liked : 1e7;
  return [...games].sort((a, b) => at(a) - at(b));
}

/** A small lift for well liked and rising games, and a dip for poorly liked ones. */
export function standing(g: GameSummary): number {
  let n = 0;
  if (isTopRated(g)) n += 1;
  else if (g.liked !== undefined && g.liked < 50) n -= 1;
  if (isTrending(g)) n += 0.5;
  return n;
}

/** How strongly a set of games trends. Zero unless several do. */
export function groupTrend(games: readonly Pick<GameSummary, 'trending'>[]): number {
  let n = 0;
  let sum = 0;
  for (const g of games)
    if (g.trending !== undefined) {
      n++;
      sum += 1 / Math.sqrt(g.trending);
    }
  // Large groups have more chances to hold a trending game.
  return n >= GROUP_LEAST ? sum / Math.sqrt(Math.max(games.length, 10)) : 0;
}

function rising<K>(games: readonly GameSummary[], keys: (g: GameSummary) => readonly K[]): K[] {
  const sets = new Map<K, GameSummary[]>();
  for (const g of games)
    for (const k of keys(g)) {
      const list = sets.get(k);
      if (list) list.push(g);
      else sets.set(k, [g]);
    }
  return [...sets]
    .map(([k, list]) => [k, groupTrend(list)] as const)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
}

/** The categories gaining players, strongest first. */
export const trendingCategories = (games: readonly GameSummary[]): Category[] =>
  rising(games, (g) => (isCategory(g.meta?.category) ? [g.meta.category] : [])).slice(
    0,
    GROUPS_MOST,
  );

/** The tags gaining players, strongest first. */
export const trendingTags = (games: readonly GameSummary[]): Tag[] =>
  rising(games, (g) => (g.meta?.tags ?? []).filter((t) => isTag(t) && !isBroad(t)));
