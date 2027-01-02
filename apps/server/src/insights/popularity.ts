// Ratings, favorites, and popularity of games, read from the usage feature, which owns them.
import { likedBand } from 'zolvery/browse';
import {
  type CategoryPopularity,
  DISLIKES,
  type Dislike,
  type GamePopularity,
  type PopularityReport,
  type Traits,
} from 'zolvery/platform';
import { rate } from './played';

/** What a report says of one game's popularity. Figures from fewer than `least` say nothing. */
export function popularTraits(p: GamePopularity, least: number): Traits {
  const n = p.likes + p.dislikes;
  const out: Traits = { rank: p.rank, trending: p.trending, top_rated: p.topRated };
  if (n >= least && p.likeRate !== null) {
    const liked = Math.round(p.likeRate * 100);
    Object.assign(out, {
      likes: p.likes,
      dislikes: p.dislikes,
      ratings: n,
      like_rate: p.likeRate,
      liked,
      liked_band: likedBand(liked),
      quality: p.quality,
    });
    const reasons = (Object.keys(DISLIKES) as Dislike[])
      .map((r) => [r, p.reasons[r] ?? 0] as const)
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1]);
    if (reasons.length) out.top_dislike = reasons[0][0];
    for (const [r, c] of reasons) out[`dislike_${r}`] = c;
  }
  if (p.asked >= least && p.responseRate !== null)
    Object.assign(out, { asked: p.asked, dismissed: p.dismissed, response_rate: p.responseRate });
  if (p.players >= least && p.favoriteRate !== null)
    Object.assign(out, {
      favorites: p.favorites,
      favorited: p.favorited,
      favorite_players: p.players,
      favorite_rate: p.favoriteRate,
      trend: p.trend,
    });
  return out;
}

/** Ratings and favorites added up over several games, those too small to report alone included. */
export function pooled(games: readonly GamePopularity[], least: number): Traits {
  let likes = 0;
  let dislikes = 0;
  let asked = 0;
  let dismissed = 0;
  let favorites = 0;
  let favorited = 0;
  let players = 0;
  for (const g of games) {
    likes += g.likes;
    dislikes += g.dislikes;
    asked += g.asked;
    dismissed += g.dismissed;
    favorites += g.favorites;
    favorited += g.favorited;
    players += g.players;
  }
  const n = likes + dislikes;
  return {
    ...(n >= least ? { likes, dislikes, ratings: n, like_rate: rate(likes, n) } : {}),
    ...(asked >= least ? { asked, dismissed } : {}),
    ...(players >= least
      ? {
          favorites,
          favorited,
          favorite_players: players,
          favorite_rate: rate(favorited, players),
        }
      : {}),
  };
}

/** Popularity of each game, and of sets of games. */
export function popularityOf(report: PopularityReport | undefined, least: number) {
  const games = new Map((report?.games ?? []).map((g) => [g.slug, g]));
  const categories = new Map<string, CategoryPopularity>(
    (report?.categories ?? []).map((c) => [c.category, c]),
  );
  return {
    game: (slug: string): Traits => {
      const g = games.get(slug);
      return g ? popularTraits(g, least) : {};
    },
    /** Sums over these games, and how a category trends. */
    over(slugs: Iterable<string>, category?: string): Traits {
      const out = pooled(
        [...slugs].flatMap((s) => games.get(s) ?? []),
        least,
      );
      const c = category === undefined ? undefined : categories.get(category);
      if (c && out.favorite_players !== undefined)
        Object.assign(out, { trend: c.trend, trending: c.trending });
      return out;
    },
  };
}
