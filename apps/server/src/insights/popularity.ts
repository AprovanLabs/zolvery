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
import type { Raters } from '../usage/service';
import type { Minimum } from './minimum';
import { rate } from './played';

/** What a report says of one game's popularity. */
export function popularTraits(p: GamePopularity, min: Minimum): Traits {
  const n = p.likes + p.dislikes;
  const { likeRate, responseRate, favoriteRate } = p;
  return {
    rank: p.rank,
    trending: p.trending,
    top_rated: p.topRated,
    ...(likeRate === null
      ? {}
      : min.only(n, (): Traits => {
          const liked = Math.round(likeRate * 100);
          const out: Traits = {
            likes: p.likes,
            dislikes: p.dislikes,
            ratings: n,
            like_rate: likeRate,
            liked,
            liked_band: likedBand(liked),
            quality: p.quality,
          };
          const reasons = (Object.keys(DISLIKES) as Dislike[])
            .map((r) => [r, p.reasons[r] ?? 0] as const)
            .filter(([, c]) => c > 0)
            .sort((a, b) => b[1] - a[1]);
          if (reasons.length) out.top_dislike = reasons[0][0];
          for (const [r, c] of reasons) out[`dislike_${r}`] = c;
          return out;
        })),
    ...(responseRate === null
      ? {}
      : min.only(p.asked, { asked: p.asked, dismissed: p.dismissed, response_rate: responseRate })),
    ...(favoriteRate === null
      ? {}
      : min.only(p.players, {
          favorites: p.favorites,
          favorited: p.favorited,
          favorite_players: p.players,
          favorite_rate: favoriteRate,
          trend: p.trend,
        })),
  };
}

/** The different players behind sums over several games. */
export interface People {
  /** Those who played them. */
  players: number;
  rated: number;
  asked: number;
}

/** Ratings and favorites added up over several games, those too small to report alone included. */
export function pooled(games: readonly GamePopularity[], people: People, min: Minimum): Traits {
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
    ...min.only(Math.min(n, people.rated), {
      likes,
      dislikes,
      ratings: n,
      like_rate: rate(likes, n),
    }),
    ...min.only(Math.min(asked, people.asked), { asked, dismissed }),
    ...min.only(Math.min(players, people.players), {
      favorites,
      favorited,
      favorite_players: players,
      favorite_rate: rate(favorited, players),
    }),
  };
}

/** Popularity of each game, and of sets of games. */
export function popularityOf(
  report: PopularityReport | undefined,
  min: Minimum,
  raters?: ReadonlyMap<string, Raters>,
) {
  const games = new Map((report?.games ?? []).map((g) => [g.slug, g]));
  const categories = new Map<string, CategoryPopularity>(
    (report?.categories ?? []).map((c) => [c.category, c]),
  );
  return {
    game: (slug: string): Traits => {
      const g = games.get(slug);
      return g ? popularTraits(g, min) : {};
    },
    /** Sums over these games, played by `players` different players, and how a category trends. */
    over(slugs: Iterable<string>, players: number, category?: string): Traits {
      const list = [...slugs].flatMap((s) => games.get(s) ?? []);
      // Without ids, only the largest game is sure to hold different players.
      const behind = (which: keyof Raters, of: (g: GamePopularity) => number) => {
        const seen = new Set<string>();
        let most = 0;
        for (const g of list) {
          most = Math.max(most, of(g));
          if (min.enough(most) || min.enough(seen.size)) break;
          for (const id of raters?.get(g.slug)?.[which] ?? []) seen.add(id);
        }
        return Math.max(most, seen.size);
      };
      const out = pooled(
        list,
        {
          players,
          rated: behind('rated', (g) => g.likes + g.dislikes),
          asked: behind('asked', (g) => g.asked),
        },
        min,
      );
      const c = category === undefined ? undefined : categories.get(category);
      if (c && out.favorite_players !== undefined)
        Object.assign(out, { trend: c.trend, trending: c.trending });
      return out;
    },
  };
}
