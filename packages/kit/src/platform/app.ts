// What the phone apps are offered, and the pages they open.
// `docs/app-contract.md` describes the same for native code.
import type { Settings } from '../api';
import { resolveSettings } from '../runtime/check';
import { hasTables, isVersus, seatsFit, seatsFor, tableMinimum } from '../runtime/manifest';
import type { Manifest } from '../runtime/protocol';
import type { AppFinder } from './browse';
import type { AppListing, ChatPreset, Length } from './discovery';
import { isPublic } from './review';
import { movesAhead, type OpenTable } from './tables';
import type { Category } from './tags';
import { SUPPORT_PATH, TERMS_PATH } from './terms';
import type { WidgetOffer } from './widgets';

/** Bundle id of the iPhone app. Its Messages extension adds `.messages`. */
export const IOS_BUNDLE = 'app.aprovan.zolvery';
/** `GET /api/games?app=ios` lists only the games the phone apps offer. */
export const APP_PARAM = 'app';
export const APP_PLATFORMS = ['ios', 'android'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];
export const isAppPlatform = (v: unknown): v is AppPlatform =>
  APP_PLATFORMS.includes(v as AppPlatform);

/** Pages of the site that native menus open. */
export const APP_PAGES = {
  home: '/',
  turns: '/tables',
  account: '/account',
  delete: '/account?delete=1',
  signin: '/signin',
  support: SUPPORT_PATH,
  index: '/games',
  terms: TERMS_PATH,
  privacy: '/privacy',
} as const;
export type AppPages = { [K in keyof typeof APP_PAGES]: string };

/** Paths a phone app claims as its own links. */
export const APP_LINKS = ['/table/*', '/t/*', '/play/*', APP_PAGES.turns] as const;

/**
 * How a phone app signs in through the system's browser sheet. The app adds `agent` to its
 * web view's user agent, opens `start` in the sheet with a PKCE `challenge`, receives a code
 * at `callback`, and loads `finish` in the web view with that code and its `verifier`.
 */
export const HANDOFF = {
  agent: 'ZolveryHandoff/1',
  start: '/api/auth/handoff',
  finish: '/api/auth/handoff/finish',
  callback: `${IOS_BUNDLE}://signin`,
} as const;

/** A preset with every default filled in. */
export interface ResolvedPreset {
  players: number;
  sizes: number[];
  settings: Settings;
  order?: number;
}

/** Fills in a preset for a game. Throws when the game can't be played that way in a chat. */
export function resolvePreset(m: Manifest, p: ChatPreset): ResolvedPreset {
  if (!hasTables(m) || isVersus(m)) throw new Error('Only turn-based online games play in a chat');
  const players = p.players ?? p.sizes?.[0] ?? seatsFor(m, tableMinimum(m));
  const sizes = p.sizes ?? [players];
  for (const n of sizes)
    if (n < 2 || !seatsFit(m, n)) throw new Error(`This game can't seat ${n} players`);
  resolveSettings(m.settings, p.settings ?? {});
  return {
    players,
    sizes,
    settings: p.settings ?? {},
    ...(p.order === undefined ? {} : { order: p.order }),
  };
}

type Offered = { app?: AppListing; ownerId: string | null; private?: true; hidden?: boolean };

/** Whether the phone apps offer a game. Only listed first-party games qualify. */
export const inApp = (g: Offered) => !!g.app && g.ownerId === null && isPublic(g);

/** A game's chat preset, or null when it isn't offered in a chat. */
export function chatPreset(g: Offered & { manifest: Manifest }): ResolvedPreset | null {
  if (!inApp(g) || !g.app?.chat) return null;
  try {
    return resolvePreset(g.manifest, g.app.chat);
  } catch {
    return null;
  }
}

/** The table a chat preset opens. Throws on a number of players it doesn't offer. */
export function presetTable(
  game: string,
  p: ResolvedPreset,
  players: unknown = p.players,
): OpenTable {
  if (typeof players !== 'number' || !p.sizes.includes(players))
    throw new Error('Wrong number of players');
  return { game, settings: p.settings, casual: true, direct: false, pace: 'unhurried', players };
}

/** Whether the host of a chat table may usually move before sending the invitation. */
export const startsAhead = (m: Manifest, players: number) => movesAhead(players, true) && !m.teams;

/** The page that opens a chat table of a game. */
export const chatPath = (slug: string, players?: number) =>
  `/chat/${encodeURIComponent(slug)}${players === undefined ? '' : `?players=${players}`}`;

/** A PNG drawn from a built-in game's icon: the icon itself, or the wide `game` card. */
export function pngIcon(
  g: { version: string; icon: string | null },
  kind: 'icon' | 'game' = 'icon',
) {
  const digest = g.icon && /\/icon\/([0-9a-f]+)$/.exec(g.icon)?.[1];
  return digest ? `/preview/${kind}/${g.version}-${digest}.png` : null;
}

/** One game in `GET /api/app/catalog`. */
export interface AppGame {
  slug: string;
  name: string;
  description: string;
  category: Category | null;
  length: Length | null;
  /** Path of a square PNG. */
  icon: string | null;
  /** Path of a wide PNG. */
  cover: string | null;
  path: string;
  /** Starts a game at once, against the computer where there are opponents. */
  quick: string | null;
  /** Opens the choice of inviting others. */
  invite: string | null;
  /** How many people play. */
  seats: { min: number; max: number };
  daily: boolean;
  realtime: boolean;
  featured: boolean;
  /** True for a favorite of the player asking, with `for=chat`. */
  favorite?: true;
  /** With `for=app`, a line for under its name, such as "Daily · Under 5 min". */
  detail?: string;
  chat?: { players: number; sizes: number[]; firstMove: boolean; start: string };
}

/** A titled run of games in a chat's list. */
export interface AppSection {
  id: string;
  title: string;
  /** Slugs from `games`, in the order to show them. */
  games: string[];
}

/** `GET /api/app/catalog?for=app|chat&players=N&people=N` */
export interface AppCatalog {
  v: 1;
  /** The current version of the terms. */
  terms: number;
  pages: AppPages;
  categories: { id: Category; name: string }[];
  games: AppGame[];
  /** With `for=chat`: every game once, in the same order as `games`. */
  sections?: AppSection[];
  /** Search and filters, with `for=app`. */
  browse?: AppFinder;
  /** Present, for the app and for chat, while widgets may be given a key. */
  widget?: WidgetOffer;
}
