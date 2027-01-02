import type { CoopOutcome, Settings, Strength } from '../api';
import { seatsFor, tableMinimum } from '../runtime/manifest';
import type { Manifest } from '../runtime/protocol';
import { smallestTeam } from '../runtime/teams';
import type { LiveMatch } from './matches';
import type { Person } from './moderation';
import type { TablePeers } from './peers';

/** Bots that fill empty seats until the match has `seats` in all. */
export interface TableBots {
  strength: Strength;
  seats: number;
}

export const BOT_STRENGTHS: readonly Strength[] = ['easy', 'medium', 'hard'];

/**
 * The fewest people a table needs to start. `people` already there may need more to even out teams.
 * A matched table always needs two.
 */
export const peopleNeeded = (
  m: Manifest,
  bots: TableBots | null | undefined,
  people = 0,
  matched = false,
) => (bots ? (matched ? 2 : 1) : Math.max(tableMinimum(m), m.teams ? seatsFor(m, people) : 0));

/** How many bots join `people` at a table. */
export const botsFor = (people: number, bots: TableBots | null | undefined) =>
  bots ? Math.max(0, bots.seats - people) : 0;

/** The name of the `i`th bot, from 1, of `n`. */
export const botName = (i: number, n: number) => (n > 1 ? `Bot ${i}` : 'Bot');

/**
 * How fast a table is played. `live` expects everyone at once. `unhurried`
 * gives each turn days, keeps the table and its invitations for a week, and
 * runs every match on the server.
 */
export type TablePace = 'live' | 'unhurried';
export const isPace = (p: unknown): p is TablePace => p === 'live' || p === 'unhurried';
/** Days a turn may wait at an unhurried table before the others can claim a forfeit. */
export const UNHURRIED_DAYS = 3;
/** Days an unhurried table and its invitations wait. */
export const UNHURRIED_KEEP_DAYS = 7;

/**
 * Whether the host of an invitation may move before anyone accepts. Ranked
 * games wait, so nobody can pick their deal, and larger groups wait so the
 * host can still change how many play.
 */
export const movesAhead = (players: number, casual: boolean, isPrivate?: boolean) =>
  players === 2 && casual && !isPrivate;

export interface TablePlayer {
  id: string;
  name: string;
  /** True while they have the table open. */
  here: boolean;
  /** True when they want to play the next match. */
  ready: boolean;
  /** True for a guest without an account. */
  guest?: true;
  /** The team they play for next, in a game with `teams`. */
  team?: number;
}

/**
 * An online table. `GET /api/tables/:id`, and every message on the WebSocket
 * `/api/live?table=<id>`.
 */
export interface Table {
  id: string;
  game: string;
  /** The game's current version, which the next match will use. */
  version: string;
  /** Grows with every change, so an older copy can be ignored. */
  rev: number;
  status: 'waiting' | 'playing' | 'over';
  /** The player who starts the first match. */
  host: string;
  settings: Settings;
  /** People at the table, in seating order. */
  players: TablePlayer[];
  /** Names of players from the latest match who have since left. */
  left: string[];
  /**
   * The current or latest match. Null before the first, when it ended without
   * a result, or when it can no longer be shown.
   */
  match: LiveMatch | null;
  /** Whether matches here count on leaderboards. */
  ranked: boolean;
  /** True when the leaderboards started over during this match, so it doesn't count. */
  reset: boolean;
  /**
   * The player holding up the match, whom the viewer may declare forfeit from
   * `at` on. With `carryOn`, claiming instead carries the match on without
   * everyone holding it up.
   */
  claim: { player: string; at: number; carryOn?: true } | null;
  /** True when matches here are unranked and may include bots. */
  casual: boolean;
  /**
   * True when one player's device may run the matches of this casual table.
   * False when only the server runs them, so no device holds hidden state.
   */
  direct: boolean;
  /** Bots that fill empty seats. Only casual tables have them. */
  bots: TableBots | null;
  /**
   * Present at a table Zolvery filled with players who were looking for a game.
   * Nobody hosts it, nobody else joins, and its matches run on the server, or
   * for real-time games pass through it.
   */
  matched?: true;
  /** Present for the players of a direct match under way. */
  peers?: TablePeers;
  /** Who invited the viewer here, while they haven't joined. */
  invitedBy?: string;
  /** True when guests without an account may join. */
  guests?: true;
  /** Present at unhurried tables. */
  pace?: 'unhurried';
  /** The seat of the last person to move in `match`. Absent before anyone has. */
  mover?: number;
  /** Present when players' devices run this table's matches alone. */
  device?: true;
  /** Present when the latest match stopped because devices disagreed about it. */
  disputed?: true;
  /**
   * Present for the host while server-run table matches are limited per day.
   * `left` is how many more they may start today.
   */
  allowance?: { left: number; most: number };
  /**
   * Present at a table opened as an invitation. Its first match starts by
   * itself once `players` people have joined.
   */
  invitation?: {
    players: number;
    /**
     * Seats of `match` still waiting for someone to accept. Present only
     * while the host plays ahead of them.
     */
    open?: number[];
  };
}

/**
 * `GET /api/tables/:id/brief`. Where a table stands, in what every spectator
 * may know. It holds no game state and costs no rules run, so previews,
 * alerts, and chat integrations all read it.
 */
export interface TableBrief {
  id: string;
  game: string;
  /** The game's name. */
  title: string;
  pace: TablePace;
  status: Table['status'];
  host: Person;
  /** People at the table, in seating order. */
  players: (Person & { ready: boolean })[];
  /** Seats free for someone new. Above zero while playing only for an invitation. */
  free: number;
  /** The current or latest match, unless it ended without a result. */
  match: {
    id: string;
    /** Moves made so far. */
    seq: number;
    /**
     * `player` is null for a bot, a deleted account, or an `open` seat that
     * waits for someone to accept an invitation.
     */
    seats: { player: string | null; name: string; bot: boolean; open?: true }[];
    /** Seats that may move now. */
    turn: number[];
    /** The seat of the last person to move, or null before anyone has. */
    mover: number | null;
    /** When the last move was made. */
    at: number;
    /** Seats that won, once the match is over. */
    winners: number[] | null;
    /** The seat that gave up. */
    forfeit?: number;
    /** Present when every seat plays on one side. */
    coop?: true;
    /** How such a match ended. */
    outcome?: CoopOutcome;
  } | null;
}

/** `GET /api/tables`. The signed-in player's tables that are waiting or playing. */
export interface TableSummary {
  id: string;
  game: string;
  status: 'waiting' | 'playing';
  /** Names of the other players. */
  others: string[];
  myTurn: boolean;
  /** Present at unhurried tables. */
  pace?: 'unhurried';
}

/** `POST /api/tables` */
export interface OpenTable {
  game: string;
  settings?: Settings;
  /** Defaults to `live`, or `unhurried` for guests. An unhurried table always runs on the server. */
  pace?: TablePace;
  /** Defaults to true. False asks for ranked matches where the game has them. */
  casual?: boolean;
  /** Defaults to true. False keeps a casual table's matches on the server. */
  direct?: boolean;
  /**
   * At an unhurried table, how many people, the host included, the first
   * match is for. It starts by itself when that many have joined. Where
   * `movesAhead` holds and the host has the first turn, the match begins at once.
   */
  players?: number;
  /**
   * The player this table is meant for. A table already offered to someone
   * else isn't reused, and one reused can invite them again if they declined
   * or let the invitation expire. Inviting them is a separate step.
   */
  with?: string;
  /** `chat` takes everything but `game` and `players` from the game's chat preset. */
  preset?: 'chat';
}

/** `GET /api/tables/:id/partners`. A friend, or someone the player has played with. */
export interface Partner extends Person {
  /** True when they were already invited to this table. */
  invited: boolean;
  /** True for a friend. */
  friend?: true;
}

/** `GET /api/table-invites`. `POST /api/table-invites/:table/decline` turns one down. */
export interface TableInvite {
  table: string;
  game: string;
  /** The game's name. */
  title: string;
  from: Person;
  at: number;
  /** Present at unhurried tables. */
  pace?: 'unhurried';
}

/**
 * `POST /api/tables/:id/<action>`. Each answers with the `Table`, or null
 * after `leave`. `settings` takes `{ settings }`, `setup` takes `{ casual?, direct?, bots?, pace?, players? }`,
 * `invite` takes `{ player }`, `team` takes `{ team, player?, with? }` or `{ shuffle: true }`, `rematch` takes `{ ready }`,
 * `remove` takes `{ player }`, and `forfeit` and `claim` take `{ match }`. Players may also ask for a
 * `rematch` during a match with `reset`, which replaces it once all agree.
 */
export type TableAction =
  | 'join'
  | 'leave'
  | 'settings'
  | 'setup'
  | 'invite'
  | 'team'
  | 'start'
  | 'rematch'
  | 'forfeit'
  | 'claim'
  | 'remove';

/** WebSocket close code sent when a table no longer exists. */
export const TABLE_GONE = 4404;
/** WebSocket close code sent when the viewer may no longer be at this table. */
export const TABLE_BARRED = 4403;
/** WebSocket close code sent when the table's game was removed. */
export const GAME_GONE = 4410;
/** WebSocket close code sent when the same player opened too many newer tabs. */
export const TABLE_ELSEWHERE = 4409;

export const tablePath = (id: string) => `/table/${encodeURIComponent(id)}`;

/** How the seats of a team game's next match are filled. */
export interface Lineup<P> {
  /** Seats in all. */
  seats: number;
  /** People on each team, in seating order. */
  teams: P[][];
  /** Seats left on each team for bots or for people yet to come. */
  open: number[];
  /** The most people one team can hold. */
  most: number;
}

/**
 * Arranges people into the teams they chose. Whoever chose none joins the
 * smallest team. With `bots`, teams grow to fit and bots fill the gaps.
 * Without them, teams stay even.
 */
export function lineup<P extends { team?: number | null }>(
  m: Pick<Manifest, 'seats' | 'teams' | 'squad'>,
  people: readonly P[],
  bots: TableBots | null | undefined,
  least = 0,
): Lineup<P> {
  const n = m.teams?.length ?? 1;
  // A squad fields the same players however many seats there are.
  const wanted = m.squad ? 0 : (bots?.seats ?? 0);
  const base = seatsFor(m, Math.max(2, people.length, wanted, least));
  const most = (bots ? m.seats.max : base) / n;
  const teams: P[][] = Array.from({ length: n }, () => []);
  const rest: P[] = [];
  for (const p of people) {
    const t = p.team == null ? undefined : teams[p.team];
    if (t && t.length < most) t.push(p);
    else rest.push(p);
  }
  for (const p of rest) teams[smallestTeam(teams.map((t) => t.length))].push(p);
  const seats = seatsFor(m, Math.max(base, ...teams.map((t) => t.length * n)));
  return { seats, teams, open: teams.map((t) => seats / n - t.length), most };
}

/** The seats of a lineup in order, with null where a bot goes. */
export function lineupSeats<P>(l: Lineup<P>): (P | null)[] {
  const n = l.teams.length;
  return Array.from({ length: l.seats }, (_, i) => l.teams[i % n][Math.floor(i / n)] ?? null);
}
