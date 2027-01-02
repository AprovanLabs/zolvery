// Ratings players give games, and what moderators see of the catalog's order.
import type { Category } from './tags';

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
  /**
   * Present when the player will be asked for a rating after finishing a
   * match of this game that lasts at least `ask` ms.
   */
  ask?: number;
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

/** How one public game is doing. Rates run from 0 to 1 and are null with nothing to divide by. */
export interface GamePopularity {
  slug: string;
  name: string;
  category: Category | null;
  /** Place in the catalog, from 1. */
  rank: number;
  /** What orders the catalog. Zero or more. */
  score: number;
  /** Whether a sudden rise holds the score. */
  held: boolean;

  /** Accounts that finished it in the window. */
  players: number;
  /** Days of play by those accounts, added up. */
  playerDays: number;
  /** Accounts in the last `trendDays`, and in as many days before. */
  recent: number;
  previous: number;
  /** Accounts that played on more than one day. */
  returning: number;
  /** `returning` of `players`. */
  returnRate: number | null;

  /** Every counted rating. */
  likes: number;
  dislikes: number;
  ratings: number;
  likeRate: number | null;
  dislikeRate: number | null;
  reasons: Partial<Record<Dislike, number>>;
  /** Share of likes with abuse weighed down, drawn toward the catalog's average while few. */
  quality: number;

  /** Accounts keeping it as a favorite. */
  favorites: number;
  /** How many of `players` keep it. */
  favorited: number;
  /** `favorited` of `players`. */
  favoriteRate: number | null;

  /** Prompts shown and waved away. */
  asked: number;
  dismissed: number;
  /** Share of those asked who rated. */
  responseRate: number | null;

  /**
   * Matches in the window. Practice on devices is counted for maker games
   * only, so first-party games show matches the server ran.
   */
  plays: number;
  finished: number;
  completionRate: number | null;

  /** Above zero while play rises faster than across the catalog. */
  trend: number;
  /** Whether players see it as trending or top rated. */
  trending: boolean;
  topRated: boolean;
}

export interface CategoryPopularity {
  category: Category;
  games: number;
  playerDays: number;
  /** Days of play in the last `trendDays`, and in as many days before. */
  recent: number;
  previous: number;
  likes: number;
  dislikes: number;
  likeRate: number | null;
  favorites: number;
  trend: number;
  trending: boolean;
}

/** `GET /api/usage/popularity`, for moderators. Names no player. */
export interface PopularityReport {
  /** When this was worked out. */
  at: number;
  windowDays: number;
  trendDays: number;
  /** Accounts that played in the window. */
  players: number;
  /** Too little play to call anything trending. */
  sparse: boolean;
  /** In the catalog's order. */
  games: GamePopularity[];
  /** Most trending first. */
  categories: CategoryPopularity[];
}

export interface PopularityDay {
  day: string;
  players: number;
  /** Ratings last given that day. */
  likes: number;
  dislikes: number;
  asked: number;
  dismissed: number;
  plays: number;
  finished: number;
}

/** `GET /api/usage/popularity/:slug?days=28`, for moderators. */
export interface PopularityHistory {
  game: GamePopularity;
  /** Oldest first. */
  days: PopularityDay[];
}
