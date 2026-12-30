// Ratings players give games, and what moderators see of the catalog's order.

/** Ratings a game needs before everyone sees how many liked it. */
export const PUBLIC_RATINGS = 20;
/** Days the record of who played what is kept. */
export const USAGE_DAYS = 90;

/** Why a player didn't like a game. Fixed, so there is nothing to moderate. */
export const DISLIKES = {
  confusing: 'Confusing',
  broken: 'Something broke',
  hard: 'Too hard',
  easy: 'Too easy',
  dull: 'Not fun',
  long: 'Too long',
} as const;
export type Dislike = keyof typeof DISLIKES;
export const isDislike = (r: unknown): r is Dislike =>
  typeof r === 'string' && Object.hasOwn(DISLIKES, r);

export interface Rating {
  up: boolean;
  /** Only with a thumbs down. */
  reason?: Dislike;
}

/** `GET` and `POST /api/games/:slug/rating` */
export interface MyRating {
  /** Whether the player finished this game and may rate it. */
  can: boolean;
  rating: Rating | null;
}

/** `POST /api/games/:slug/rating/ask` */
export interface RatingAsk {
  ask: boolean;
}

export interface RatingTotals {
  up: number;
  down: number;
  reasons: Partial<Record<Dislike, number>>;
}

/** `GET /api/usage/ratings/:id`, for a game's maker and moderators. */
export interface GameRatings extends RatingTotals {
  /** Ratings given while the game was private. They never count publicly. */
  testing: RatingTotals;
}

/** Whole percent who liked a game, once enough players rated it. */
export function likedShare({ up, down }: Pick<RatingTotals, 'up' | 'down'>): number | null {
  const n = up + down;
  return n >= PUBLIC_RATINGS ? Math.round((up / n) * 100) : null;
}

/** `GET /api/usage/review`, for moderators. */
export interface UsageReview {
  /** Games whose place is held after a sudden rise in players. */
  held: {
    slug: string;
    name: string;
    day: string;
    players: number;
    usual: number;
    /** Accounts behind the rise, newest first. */
    sample: { id: string; name: string }[];
  }[];
  excluded: { id: string; name: string }[];
}
