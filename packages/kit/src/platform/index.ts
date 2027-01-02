// Contracts shared by the server and the web app.
import type { Manifest } from '../runtime/protocol';
import type { SignInProvider } from './accounts';
import type { WebAnalytics } from './analytics';
import type { Actor } from './can';
import type { PlayerContent } from './content';
import type { AppListing, GameMeta } from './discovery';
import type { Credit } from './editor';
import type { Entitlement } from './plans';

export * from './accounts';
export * from './analytics';
export * from './app';
export * from './assist';
export * from './billing';
export * from './boards';
export * from './bridge';
export * from './browse';
export * from './can';
export * from './consent';
export * from './content';
export * from './discovery';
export * from './editor';
export * from './entitlements';
export * from './favorites';
export * from './feedback';
export * from './flags';
export * from './friends';
export * from './generate';
export * from './guests';
export * from './insights';
export * from './judging';
export * from './matches';
export * from './matchmaking';
export * from './moderation';
export * from './notifications';
export * from './peers';
export * from './pictures';
export * from './plans';
export * from './players';
export * from './prerender';
export * from './previews';
export * from './privacy';
export * from './replay';
export * from './review';
export * from './screening';
export * from './series';
export * from './showcase';
export * from './stats';
export * from './supply';
export * from './tables';
export * from './terms';
export * from './usage';
export * from './voice';
export * from './widgets';

/** A published game as listed by `GET /api/games`. */
export interface GameSummary {
  slug: string;
  /** Immutable id of the current version. */
  version: string;
  author: string;
  ownerId: string | null;
  hidden?: boolean;
  /** Set while the game isn't listed publicly. Only those it was shared with receive it. */
  private?: true;
  /** Set when the viewer was invited to this private game. */
  invited?: true;
  /** Set with `private` while a moderator or the server keeps the game out of the catalog. */
  unlisted?: true;
  /**
   * Set with `unlisted` while the server keeps the game out because it shows
   * the public freer player content than the server allows.
   */
  heldForContent?: true;
  /**
   * Set with `unlisted` on a game the server keeps out for its player content
   * that a moderator may relist, because screening checks every entry.
   */
  screened?: true;
  icon: string | null;
  manifest: Manifest;
  /** The game this one was remixed from. */
  parent?: Credit;
  /** Whole percent of players who liked it, once enough have rated it. */
  liked?: number;
  /** Place among the games gaining players fastest, from 1. */
  trending?: number;
  /** Place among the best rated games, from 1. */
  topRated?: number;
  /** Confirmed category, tags, and length. */
  meta?: GameMeta;
  /** When the game joined the catalog, in ms. Absent for games there from the start. */
  listedAt?: number;
  /** May be the featured game. */
  featured?: true;
  /** A remix shown apart from its original. */
  standalone?: true;
  /** Titles of hand-picked collections. */
  collections?: string[];
  /** Slugs this first-party game had before its folder was renamed. */
  formerly?: string[];
  /** Present when the phone apps offer this first-party game. */
  app?: AppListing;
  /** What players make in this first-party game that others see. Read it with `playerContentOf()`. */
  playerContent?: PlayerContent;
  /** Games that many of the same players play. */
  also?: string[];
}

/** `GET /api/games/:slug` */
export interface GameDetail extends GameSummary {
  /** URL of the frame document. For private games it expires. */
  frame: string;
  /** URL of the rules program, for local play. */
  rules: string;
  /** Markdown rules, if the author wrote any. */
  guide: string | null;
  /** Present when the game keeps data files beside its rules. */
  data?: true;
}

/** `GET /api/session` */
export interface Session {
  actor: Actor;
  day: string;
  /** Origin frames are served from, or null for the same origin. */
  frameOrigin: string | null;
  /** True when this server offers sign-in. */
  signIn?: boolean;
  /** Other accounts players may sign in with here. Absent when there are none. */
  providers?: SignInProvider[];
  /** Flags on for this actor that the browser may know about. Absent when there are none. */
  flags?: string[];
  /** Present while this site measures visits to the website. */
  analytics?: WebAnalytics;
  /** Present only on a development server, where browser tests may hurry play. */
  dev?: true;
  /** True when the server is out of reach and the app runs from this device. */
  offline?: boolean;
}

/** Where a separate frame origin keeps frames for offline play. */
export const FRAME_CACHE = '/f/cache';

/** Set on responses the service worker answered from this device. */
export const OFFLINE_HEADER = 'x-zolvery-offline';

/**
 * Whether a response came from a proxy that couldn't reach the server. The
 * server's own 503 means it is busy and always carries JSON.
 */
export const gatewayDown = (res: { status: number; headers: { get(k: string): string | null } }) =>
  res.status === 502 ||
  res.status === 504 ||
  (res.status === 503 && !res.headers.get('content-type')?.startsWith('application/json'));

/** Body of every failed `/api` response. */
export interface ApiError {
  error: string;
  /** Set when accepting the terms of use would allow the request. */
  code?: ErrorCode;
  /** Set when the player's plan lacks what was asked, or has used it up. */
  entitlement?: Entitlement;
}

export type ErrorCode = 'terms' | 'plan' | 'limit';
export { hasLink, hasPhone, offensive } from '../play/screen';
