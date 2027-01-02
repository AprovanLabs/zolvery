// Ratings and popularity of games, read from the usage feature, which owns them.
import { likedBand } from 'zolvery/browse';
import { DISLIKES, type Dislike, type Traits } from 'zolvery/platform';
import type { Usage } from '../usage/service';

/** The part of a game's popularity snapshot read here. Favorites stay private to each player. */
export interface Popular {
  slug: string;
  likes: number;
  dislikes: number;
  reasons: Partial<Record<Dislike, number>>;
  quality?: number;
  responseRate?: number | null;
  trend?: number;
  trending?: boolean;
  topRated?: boolean;
  rank?: number;
  asked?: number;
  dismissed?: number;
}
/** `USAGE` once it offers popularity. Until then ratings are read game by game. */
type Source = Usage & { popularity?(): Promise<{ games: Popular[] }> };

const round = (n: number) => Math.round(n * 1000) / 1000;

/** What a report says of one game's ratings. Fewer than `least` ratings say nothing. */
export function ratedTraits(p: Popular, least: number): Traits {
  const n = p.likes + p.dislikes;
  const out: Traits = {};
  if (n >= least) {
    const liked = Math.round((p.likes / n) * 100);
    Object.assign(out, {
      likes: p.likes,
      dislikes: p.dislikes,
      ratings: n,
      like_rate: round(p.likes / n),
      liked,
      liked_band: likedBand(liked),
    });
    if (p.quality !== undefined) out.quality = round(p.quality);
    const reasons = (Object.keys(DISLIKES) as Dislike[])
      .map((r) => [r, p.reasons[r] ?? 0] as const)
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1]);
    if (reasons.length) out.top_dislike = reasons[0][0];
    for (const [r, c] of reasons) out[`dislike_${r}`] = c;
  }
  if (p.responseRate != null && n >= least) out.response_rate = round(p.responseRate);
  if (p.rank !== undefined) out.rank = p.rank;
  if (p.asked !== undefined && p.asked >= least) {
    out.asked = p.asked;
    if (p.dismissed !== undefined) out.dismissed = p.dismissed;
  }
  if (p.trend !== undefined) out.trend = round(p.trend);
  if (p.trending !== undefined) out.trending = p.trending;
  if (p.topRated !== undefined) out.top_rated = p.topRated;
  return out;
}

/** Rating traits of these games. */
export async function ratingsOf(
  usage: Source,
  slugs: readonly string[],
  least: number,
): Promise<Map<string, Traits>> {
  const out = new Map<string, Traits>();
  if (usage.popularity) {
    const want = new Set(slugs);
    for (const p of (await usage.popularity()).games)
      if (want.has(p.slug)) out.set(p.slug, ratedTraits(p, least));
    return out;
  }
  for (const slug of slugs) {
    const { up, down, reasons } = await usage.ratings(slug);
    out.set(slug, ratedTraits({ slug, likes: up, dislikes: down, reasons }, least));
  }
  return out;
}
