// Totals of how games and categories are doing, for moderators and other features.
import { trendingCategories } from 'zolvery/browse';
import {
  type Category,
  type CategoryPopularity,
  type GamePopularity,
  type GameSummary,
  isCategory,
  type PlayCount,
  type RatingTotals,
} from 'zolvery/platform';
import { growth, rise, SCORE, type Scored, share } from './score';

export interface Asked {
  asked: number;
  dismissed: number;
  answered: number;
}

/** One game's figures before its category is known. */
export interface Measured {
  game: GamePopularity;
  recentDays: number;
  previousDays: number;
}

const round = (x: number) => Math.round(x * 1000) / 1000;
const rate = (a: number, b: number) => {
  const r = share(a, b);
  return r === null ? null : round(r);
};

export function measure(
  g: GameSummary,
  o: {
    rank: number;
    score: number;
    held: boolean;
    s: Scored;
    ratings?: RatingTotals;
    favorites: number;
    asked?: Asked;
    played?: PlayCount;
    trend: number;
    place?: number;
    topRated: boolean;
  },
): Measured {
  const { s } = o;
  const { up, down, reasons } = o.ratings ?? { up: 0, down: 0, reasons: {} };
  const { asked, dismissed, answered } = o.asked ?? { asked: 0, dismissed: 0, answered: 0 };
  const { plays, finished } = o.played ?? { plays: 0, finished: 0 };
  return {
    recentDays: s.recentDays,
    previousDays: s.previousDays,
    game: {
      slug: g.slug,
      name: g.manifest.name,
      category: null,
      rank: o.rank,
      score: round(o.score),
      held: o.held,
      players: s.players,
      playerDays: s.playerDays,
      recent: s.recent,
      previous: s.previous,
      returning: s.returning,
      returnRate: rate(s.returning, s.players),
      likes: up,
      dislikes: down,
      ratings: up + down,
      likeRate: rate(up, up + down),
      dislikeRate: rate(down, up + down),
      reasons,
      quality: round(s.quality),
      favorites: o.favorites,
      favorited: s.favorited,
      favoriteRate: rate(s.favorited, s.players),
      asked,
      dismissed,
      responseRate: rate(answered, asked),
      plays,
      finished,
      completionRate: rate(finished, plays),
      trend: round(o.trend),
      trending: o.place !== undefined,
      topRated: o.topRated,
    },
  };
}

/** Adds categories, which only the finished catalog knows, and totals them. */
export function report(
  at: number,
  players: number,
  sparse: boolean,
  measured: readonly Measured[],
  catalog: readonly GameSummary[],
) {
  const live = new Map(catalog.map((g) => [g.slug, g]));
  const sets = new Map<Category, CategoryPopularity>();
  const games: GamePopularity[] = [];
  let heat = 0;
  let was = 0;
  for (const m of measured) {
    const g = live.get(m.game.slug);
    if (!g) continue;
    const c = g.meta?.category;
    const category = isCategory(c) ? c : null;
    const game = { ...m.game, category };
    games.push(game);
    if (!category) continue;
    let t = sets.get(category);
    if (!t) {
      t = {
        category,
        games: 0,
        playerDays: 0,
        recent: 0,
        previous: 0,
        likes: 0,
        dislikes: 0,
        likeRate: null,
        favorites: 0,
        trend: 0,
        trending: false,
      };
      sets.set(category, t);
    }
    t.games++;
    t.playerDays += game.playerDays;
    t.likes += game.likes;
    t.dislikes += game.dislikes;
    t.favorites += game.favorites;
    t.recent += m.recentDays;
    t.previous += m.previousDays;
    heat += m.recentDays;
    was += m.previousDays;
  }
  const grew = growth(heat, was);
  const rising = new Set(trendingCategories(catalog));
  const categories = [...sets.values()]
    .map((t) => ({
      ...t,
      likeRate: rate(t.likes, t.likes + t.dislikes),
      trend: round(rise(t.recent, t.previous, grew) * Math.log1p(t.recent)),
      trending: rising.has(t.category),
    }))
    .sort(
      (a, b) =>
        Number(b.trending) - Number(a.trending) || b.trend - a.trend || b.playerDays - a.playerDays,
    );
  return {
    at,
    windowDays: SCORE.window,
    trendDays: SCORE.trendDays,
    players,
    sparse,
    games,
    categories,
  };
}
