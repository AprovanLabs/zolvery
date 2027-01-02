// What helps players find a game: its category, tags, and length, and how
// moderators place it in the catalog. Kept beside the game, outside its code.

import type { Settings } from '../api';
import { type PlayerContent, type PlayerContentListing, readPlayerContent } from './content';
import { CATEGORIES, type Category, isBroad, TAG_IDS, TAGS, type Tag } from './tags';

export * from './tags';

/** How long a typical game takes. */
export const LENGTHS = {
  quick: 'Under 5 min',
  medium: '5–20 min',
  long: 'Over 20 min',
} as const;
export type Length = keyof typeof LENGTHS;

export const META_LIMITS = {
  tags: 3,
  broad: 3,
  aliases: 5,
  chars: 40,
  collections: 3,
  formerly: 5,
} as const;

/** Every field is optional. Games without any still appear in the catalog. */
export interface GameMeta {
  category?: Category;
  /** Most important first, then broad tags. Each kind has its own limit. */
  tags?: Tag[];
  length?: Length;
  /** Other names players search for, such as "noughts and crosses". */
  aliases?: string[];
}

/** How moderators place a game. */
export interface Curation {
  /** May be the featured game on the home page. */
  featured?: boolean;
  /** A remix listed apart from its original. */
  standalone?: boolean;
  /** Titles of hand-picked collections. */
  collections?: string[];
}

/** How a game is played inside a chat, so choosing it skips setup. */
export interface ChatPreset {
  /** People in the match, the host included. Defaults to the fewest the game takes. */
  players?: number;
  /** Every number of people offered. Defaults to `players` alone. */
  sizes?: number[];
  settings?: Settings;
  /** Lower comes first in the chat's list. */
  order?: number;
}

/** The `app` field of a first-party game's `listing.json`. Games without it stay out of the phone apps. */
export interface AppListing {
  /** Present when the game is offered inside a chat. */
  chat?: ChatPreset;
}

/** The optional `listing.json` of a first-party game. */
export type ListingFile = GameMeta &
  Omit<Curation, 'standalone'> & {
    /** Folder names the game had before, so favorites follow it. */
    formerly?: string[];
    /** Admits the game to the phone apps. */
    app?: true | AppListing;
    /** What players make that others see. Required where `needsPlayerContent` holds. */
    playerContent?: PlayerContentListing;
  };
export const LISTING_FILE = 'listing.json';

const known = <T extends object>(set: T, v: unknown): v is keyof T & string =>
  typeof v === 'string' && Object.hasOwn(set, v);
export const isCategory = (v: unknown): v is Category => known(CATEGORIES, v);
export const isTag = (v: unknown): v is Tag => known(TAGS, v);
export const isLength = (v: unknown): v is Length => known(LENGTHS, v);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Control and invisible characters, and anything that reads as a link.
const ODD = /[\p{C}\p{Zl}\p{Zp}]|:\/\/|www\.|[<>]/iu;

function namesProblem(v: unknown, max: number, what: string): string | null {
  if (!Array.isArray(v)) return `${what} must be a list`;
  if (v.length > max) return `Use at most ${max} ${what.toLowerCase()}`;
  for (const s of v) {
    if (typeof s !== 'string' || !s.trim()) return `${what} can't be empty`;
    if (s.trim().length > META_LIMITS.chars)
      return `Keep each of the ${what.toLowerCase()} to ${META_LIMITS.chars} characters`;
    if (ODD.test(s)) return `${what} can't hold links or hidden characters`;
  }
  return null;
}

const META_KEYS = ['category', 'tags', 'length', 'aliases'];

/** Why `value` isn't valid `GameMeta`, or null when it is. */
export function metaProblem(value: unknown): string | null {
  if (!isRecord(value)) return 'Send the details of the game';
  const extra = Object.keys(value).find((k) => !META_KEYS.includes(k));
  if (extra) return `Unknown field ${extra.slice(0, 40)}`;
  const { category, tags, length, aliases } = value;
  if (category !== undefined && !isCategory(category))
    return `Choose a category: ${Object.keys(CATEGORIES).join(', ')}`;
  if (length !== undefined && !isLength(length))
    return `Choose a length: ${Object.keys(LENGTHS).join(', ')}`;
  if (tags !== undefined) {
    if (!Array.isArray(tags) || !tags.every(isTag)) return 'Choose tags from the list';
    const broad = tags.filter(isBroad).length;
    if (tags.length - broad > META_LIMITS.tags) return `Choose at most ${META_LIMITS.tags} tags`;
    if (broad > META_LIMITS.broad) return `Choose at most ${META_LIMITS.broad} styles`;
  }
  return aliases === undefined ? null : namesProblem(aliases, META_LIMITS.aliases, 'Other names');
}

const tidyNames = (v: readonly string[] = []) => {
  const seen = new Set<string>();
  return v
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
};

/** Valid metadata in one canonical form, without empty fields. */
export function tidyMeta({ category, tags = [], length, aliases }: GameMeta): GameMeta {
  const t = [
    ...new Set(tags.filter((x) => !isBroad(x))),
    ...TAG_IDS.filter((x) => isBroad(x) && tags.includes(x)),
  ];
  const a = tidyNames(aliases);
  return {
    ...(category ? { category } : {}),
    ...(t.length ? { tags: t } : {}),
    ...(length ? { length } : {}),
    ...(a.length ? { aliases: a } : {}),
  };
}

export const hasMeta = (m: GameMeta | null | undefined) => !!m && Object.keys(m).length > 0;

/** Why `value` isn't valid `Curation`, or null when it is. */
export function curationProblem(value: unknown): string | null {
  if (!isRecord(value)) return 'Send how to place the game';
  const extra = Object.keys(value).find(
    (k) => !['featured', 'standalone', 'collections'].includes(k),
  );
  if (extra) return `Unknown field ${extra.slice(0, 40)}`;
  for (const k of ['featured', 'standalone'])
    if (value[k] !== undefined && typeof value[k] !== 'boolean') return `${k} is true or false`;
  return value.collections === undefined
    ? null
    : namesProblem(value.collections, META_LIMITS.collections, 'Collections');
}

export const tidyCuration = (c: Curation): Required<Curation> => ({
  featured: !!c.featured,
  standalone: !!c.standalone,
  collections: tidyNames(c.collections),
});

const isSize = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 32;

/** Reads the `app` field of `listing.json`: `true`, or an object with a chat preset. */
export function readAppListing(v: unknown): AppListing {
  if (v === true) return {};
  if (!isRecord(v)) throw new Error('app is true or an object');
  const extra = Object.keys(v).find((k) => k !== 'chat');
  if (extra) throw new Error(`Unknown field app.${extra.slice(0, 40)}`);
  const { chat } = v;
  if (chat === undefined) return {};
  if (chat === true) return { chat: {} };
  if (!isRecord(chat)) throw new Error('app.chat is true or an object');
  const odd = Object.keys(chat).find((k) => !['players', 'sizes', 'settings', 'order'].includes(k));
  if (odd) throw new Error(`Unknown field app.chat.${odd.slice(0, 40)}`);
  const { players, sizes, settings, order } = chat;
  if (players !== undefined && !isSize(players)) throw new Error('app.chat.players is a number');
  if (
    sizes !== undefined &&
    !(Array.isArray(sizes) && sizes.length && sizes.length <= 16 && sizes.every(isSize))
  )
    throw new Error('app.chat.sizes lists numbers of players');
  if (players !== undefined && sizes && !sizes.includes(players))
    throw new Error('app.chat.sizes must include players');
  if (
    settings !== undefined &&
    !(
      isRecord(settings) &&
      Object.values(settings).every((s) => ['string', 'number', 'boolean'].includes(typeof s))
    )
  )
    throw new Error('app.chat.settings holds settings');
  if (order !== undefined && !Number.isInteger(order))
    throw new Error('app.chat.order is a number');
  return {
    chat: {
      ...(players === undefined ? {} : { players }),
      ...(sizes ? { sizes: [...new Set<number>(sizes)].sort((a, b) => a - b) } : {}),
      ...(settings ? { settings: settings as Settings } : {}),
      ...(order === undefined ? {} : { order: order as number }),
    },
  };
}

/** Reads a first-party game's `listing.json`. Throws on anything invalid. */
export function readListing(text: string): {
  meta: GameMeta;
  curation: Curation;
  formerly?: string[];
  app?: AppListing;
  playerContent?: PlayerContent;
} {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error(`${LISTING_FILE} isn't valid JSON`);
  }
  if (!isRecord(v)) throw new Error(`${LISTING_FILE} must hold an object`);
  const { featured, collections, formerly, app, playerContent, ...meta } = v;
  const curation = {
    ...(featured === undefined ? {} : { featured }),
    ...(collections === undefined ? {} : { collections }),
  };
  const bad = metaProblem(meta) ?? curationProblem(curation);
  if (bad) throw new Error(`${LISTING_FILE}: ${bad}`);
  if (
    formerly !== undefined &&
    !(
      Array.isArray(formerly) &&
      formerly.length <= META_LIMITS.formerly &&
      formerly.every((s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(s))
    )
  )
    throw new Error(
      `${LISTING_FILE}: formerly lists at most ${META_LIMITS.formerly} earlier folder names`,
    );
  let admitted: AppListing | undefined;
  let made: PlayerContent | undefined;
  try {
    if (app !== undefined) admitted = readAppListing(app);
    if (playerContent !== undefined) made = readPlayerContent(playerContent);
  } catch (e) {
    throw new Error(`${LISTING_FILE}: ${(e as Error).message}`);
  }
  const c = tidyCuration(curation as Curation);
  return {
    meta: tidyMeta(meta as GameMeta),
    curation: c,
    ...(formerly?.length ? { formerly: [...new Set<string>(formerly)] } : {}),
    ...(admitted ? { app: admitted } : {}),
    ...(made ? { playerContent: made } : {}),
  };
}

/** A game's details as its maker or a moderator sees them. `GET /api/discovery/games/:id` */
export interface ListingInfo {
  /** Draft id, or the slug of a first-party game. */
  id: string;
  slug: string | null;
  name: string;
  /** What players see. */
  meta: GameMeta;
  /** What the maker asked for and no moderator has confirmed. */
  proposed: GameMeta | null;
  curation: Required<Curation>;
  /** True for a remix, which a moderator may list apart. */
  remix: boolean;
  /** True for first-party games, whose details come from the repository. */
  fixed: boolean;
}

/** `POST /api/discovery/games/:id`, by the maker. */
export interface ProposeMeta {
  meta: GameMeta;
}

/** `POST /api/discovery/curate/:id`, by a moderator. */
export interface CurateGame {
  /** Replaces what players see and settles any proposal. */
  meta?: GameMeta;
  /** Drops the proposal. */
  decline?: boolean;
  /** The proposal the moderator saw. A newer one is refused. */
  seen?: GameMeta | null;
  curation?: Curation;
}

/** `GET /api/discovery/proposals`, for moderators. */
export interface Proposal extends ListingInfo {
  author: string;
  at: number;
}
