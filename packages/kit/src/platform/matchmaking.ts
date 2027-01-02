// Finding other players to play with. See docs/matchmaking.md.
import type { Settings } from '../api';
import { dealOf, hasTables, isVersus, ranks, seatCounts } from '../runtime/manifest';
import type { Manifest } from '../runtime/protocol';
import { chatPreset, inApp } from './app';
import { type PlayerContent, playerContentWithin } from './content';
import { type AppListing, type GameMeta, LENGTHS, type Length } from './discovery';
import type { Person } from './moderation';
import type { TableBots, TablePace } from './tables';

export const MATCHMAKING_FLAG = 'zolvery-matchmaking';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

export const MATCHMAKING_LIMITS = {
  /** Games one player may pick. Picking none means any game. */
  games: 40,
  /** The most people seated at one matched table. */
  seats: 6,
  /** How long a search lasts while it looks for live play, and for turn-based play alone. */
  liveMs: 30 * MINUTE,
  unhurriedMs: 7 * DAY,
  /** How long players have to accept a live match. */
  acceptMs: 30_000,
  /** How long a live search lasts after its player's page was last heard from. */
  awayMs: 2 * MINUTE,
  /** How often an open page asks how its search is going. */
  pollMs: 3000,
  /** How long a search holds out for more players or a closer fit. */
  gatherMs: { live: 20_000, unhurried: 30 * MINUTE } satisfies Record<TablePace, number>,
  /** How long a search that ended stays known. */
  keepMs: DAY,
  /** How long someone who never made a first move is waited for. */
  noShowMs: { live: MINUTE, unhurried: DAY } satisfies Record<TablePace, number>,
  /** Real-time matches. */
  realtime: {
    /** People seated at one table. Larger groups play poorly through the server. */
    people: 2,
    /** Seats in all once bots join a game without teams that has room for them. */
    field: 4,
    /** How long everyone has to arrive before the match is called off. */
    arriveMs: 20_000,
    /** How long the host's page may be hidden before another device takes over. */
    hideMs: 5000,
    /** How long a player may be away before the other may claim the win, and before it is given. */
    claimMs: 10_000,
    forfeitMs: 30_000,
    /** Time past the game's own limit before the match closes. */
    overtimeMs: 2 * MINUTE,
  },
};

export const MATCH_PACES = ['live', 'unhurried', 'either'] as const;
export type MatchPace = (typeof MATCH_PACES)[number];

export const MATCH_SIZES = {
  two: { label: '2', min: 2, max: 2 },
  few: { label: '3–4', min: 3, max: 4 },
  many: { label: '5–6', min: 5, max: MATCHMAKING_LIMITS.seats },
} as const;
export type MatchSize = keyof typeof MATCH_SIZES;

export const MATCH_SKILLS = {
  new: 'Learning',
  casual: 'Casual',
  keen: 'Experienced',
} as const;
export type MatchSkill = keyof typeof MATCH_SKILLS;

export const MATCH_SIZE_IDS = Object.keys(MATCH_SIZES) as MatchSize[];
export const MATCH_LENGTHS = Object.keys(LENGTHS) as Length[];
export const MATCH_SKILL_IDS = Object.keys(MATCH_SKILLS) as MatchSkill[];

/** What a player is looking for. An empty list means any. */
export interface MatchWishes {
  /** Game slugs. */
  games: string[];
  pace: MatchPace;
  sizes: MatchSize[];
  lengths: Length[];
  /** How the player describes themself. Null plays anyone. */
  skill: MatchSkill | null;
  /** Ranked matches only. */
  ranked: boolean;
  /** Present when real-time games join the others. Picking one asks for it either way. */
  realtime?: true;
}

export const ANY_MATCH: MatchWishes = {
  games: [],
  pace: 'live',
  sizes: [],
  lengths: [],
  skill: null,
  ranked: false,
};

/** How a game is played at one pace with people found by matchmaking. */
export interface MatchSetup {
  /** The number of people it suits best. */
  players: number;
  /** Every number of people offered, fewest first. */
  sizes: number[];
  settings: Settings;
}

export interface MatchGame {
  live: MatchSetup;
  /** Present for games that suit turns taken hours apart. */
  unhurried: MatchSetup | null;
  length: Length | null;
  ranked: boolean;
  /** Present for real-time games, which only players who ask for them get. */
  realtime?: true;
  /** Lower comes first when nobody asked for a game in particular. */
  order: number;
}

export type MatchSource = {
  app?: AppListing;
  playerContent?: PlayerContent;
  ownerId: string | null;
  private?: true;
  hidden?: boolean;
  manifest: Manifest;
  meta?: GameMeta;
  featured?: true;
};

const capped = (s: MatchSetup): MatchSetup | null => {
  const sizes = s.sizes.filter((n) => n >= 2 && n <= MATCHMAKING_LIMITS.seats);
  if (!sizes.length) return null;
  return { ...s, sizes, players: sizes.includes(s.players) ? s.players : sizes[0] };
};

/**
 * How people who don't know each other play this game, or null when they can't.
 * Only first-party games known to carry nothing players wrote, drew, or built qualify.
 * They must also be offered in the phone apps, which leaves out gambling. Clue-giving
 * games need players who can talk.
 */
export function matchGame(g: MatchSource): MatchGame | null {
  const m = g.manifest;
  if (!playerContentWithin(g)) return null;
  if (!inApp(g) || !hasTables(m) || m.group || dealOf(m)) return null;
  if (g.meta?.tags?.includes('clue-giving')) return null;
  if (isVersus(m)) {
    const n = MATCHMAKING_LIMITS.realtime.people;
    if (m.coop || !seatCounts(m).includes(n)) return null;
    return {
      live: { players: n, sizes: [n], settings: {} },
      unhurried: null,
      length: g.meta?.length ?? null,
      ranked: false,
      realtime: true,
      order: g.featured ? 50 : 200,
    };
  }
  const chat = chatPreset(g);
  const sizes = seatCounts(m);
  const live = capped({
    players: chat?.players ?? sizes.find((n) => n >= 2) ?? 2,
    sizes,
    settings: chat?.settings ?? {},
  });
  if (!live) return null;
  return {
    live,
    unhurried:
      chat && capped({ players: chat.players, sizes: chat.sizes, settings: chat.settings }),
    length: g.meta?.length ?? null,
    ranked: ranks(m, 'online'),
    order: chat?.order ?? (g.featured ? 50 : chat ? 100 : 200),
  };
}

/**
 * Bots that join people matched for a real-time game. Team games fill their
 * own sides, so this is for games where everyone plays for themself.
 */
export function matchBots(m: Manifest): TableBots | null {
  const { people, field } = MATCHMAKING_LIMITS.realtime;
  const seats = Math.min(field, m.seats.max);
  return isVersus(m) && !m.teams && m.hasBot && seats > people
    ? { strength: 'medium', seats }
    : null;
}

export const matchSizeOf = (n: number): MatchSize => (n <= 2 ? 'two' : n <= 4 ? 'few' : 'many');

export const pacesOf = (p: MatchPace): TablePace[] =>
  p === 'either' ? ['live', 'unhurried'] : [p];

/** The numbers of people a game may seat at `pace` for these wishes. Empty when it doesn't suit. */
export function matchSeats(slug: string, g: MatchGame, w: MatchWishes, pace: TablePace): number[] {
  const setup = g[pace];
  if (!setup || !pacesOf(w.pace).includes(pace)) return [];
  if (w.games.length ? !w.games.includes(slug) : g.realtime && !w.realtime) return [];
  if (w.ranked && !g.ranked) return [];
  if (w.lengths.length && (!g.length || !w.lengths.includes(g.length))) return [];
  return setup.sizes.filter((n) => !w.sizes.length || w.sizes.includes(matchSizeOf(n)));
}

/** Whether a game suits these wishes at any pace they allow. */
export const suitsMatch = (slug: string, g: MatchGame, w: MatchWishes) =>
  pacesOf(w.pace).some((p) => matchSeats(slug, g, w, p).length > 0);

function listOf<T extends string>(v: unknown, known: readonly T[]): T[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > known.length) return null;
  if (!v.every((x) => known.includes(x))) return null;
  const picked = known.filter((k) => v.includes(k));
  // Picking every one is the same as picking any.
  return picked.length === known.length ? [] : picked;
}

/** Reads wishes a client sent, or null when they make no sense. */
export function readWishes(v: unknown): MatchWishes | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const games = o.games ?? [];
  if (!Array.isArray(games) || games.length > MATCHMAKING_LIMITS.games) return null;
  if (!games.every((g) => typeof g === 'string' && g.length > 0 && g.length <= 100)) return null;
  const pace = (o.pace ?? ANY_MATCH.pace) as MatchPace;
  if (!MATCH_PACES.includes(pace)) return null;
  const sizes = listOf(o.sizes, MATCH_SIZE_IDS);
  const lengths = listOf(o.lengths, MATCH_LENGTHS);
  if (!sizes || !lengths) return null;
  const skill = (o.skill ?? null) as MatchSkill | null;
  if (skill !== null && !MATCH_SKILL_IDS.includes(skill)) return null;
  if (o.ranked !== undefined && typeof o.ranked !== 'boolean') return null;
  if (o.realtime !== undefined && typeof o.realtime !== 'boolean') return null;
  return {
    games: [...new Set(games as string[])],
    pace,
    sizes,
    lengths,
    skill,
    ranked: o.ranked === true,
    ...(o.realtime ? { realtime: true as const } : {}),
  };
}

export interface FoundGame {
  slug: string;
  title: string;
  icon: string | null;
}

/** A live match waiting for everyone to accept. Names stay hidden until it starts. */
export interface MatchOffer {
  id: string;
  game: FoundGame;
  players: number;
  ranked: boolean;
  realtime?: true;
  /** Time left to accept. */
  leftMs: number;
  accepted: boolean;
  /** How many have accepted. */
  ready: number;
}

/** Why a search ended without a match. `absent` accepted one and never arrived. */
export type SearchEnd = 'missed' | 'absent' | 'expired' | 'away' | 'unavailable';

/** `GET /api/matchmaking`, and the answer to every change. */
export interface MatchSearch {
  /** The wishes of the current search, or of the one that just ended. */
  wishes: MatchWishes | null;
  state:
    | { kind: 'idle'; ended?: SearchEnd }
    | {
        kind: 'waiting';
        waitedMs: number;
        /** How many other players are looking at the same pace. */
        others: number;
        /** Someone else turned down or missed the last match found. */
        again?: true;
        /** As many real-time matches as the server carries are under way. */
        busy?: true;
      }
    | { kind: 'offer'; offer: MatchOffer }
    | {
        kind: 'matched';
        table: string;
        game: FoundGame;
        pace: TablePace;
        others: Person[];
        /** Present while players are still arriving, so the search may yet resume. */
        arriving?: true;
      };
}

/** `GET /api/matchmaking/room` */
export interface WaitingRoom {
  /** Other players looking now, for each pace. */
  waiting: Record<TablePace, number>;
  /** Games those players picked, most wanted first. */
  wanted: { slug: string; players: number }[];
  /** Why this player can't start a search now, or null. */
  refusal: string | null;
}

/** `POST /api/matchmaking/answer` */
export interface MatchAnswer {
  offer: string;
  accept: boolean;
}

export const MATCHMAKING_PATH = '/find-players';
/** The page for finding players, set up for one game when `slug` is given. */
export function matchmakingPath(slug?: string, how: { pace?: TablePace; ranked?: boolean } = {}) {
  if (!slug) return MATCHMAKING_PATH;
  const q = new URLSearchParams({ game: slug });
  if (how.pace) q.set('pace', how.pace);
  if (how.ranked) q.set('ranked', '1');
  return `${MATCHMAKING_PATH}?${q}`;
}
