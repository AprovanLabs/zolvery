import type { Json, Move, Observation, Result, Settings, Strength } from '../api';
import type { EntryInfo } from './series';

/** A server-run match as one player sees it. `GET /api/matches/:id` */
export interface LiveMatch {
  id: string;
  game: string;
  version: string;
  /** Frame of the version this match runs on. */
  frame: string;
  /** Rules of that version, when its address differs from the public one. */
  rules?: string;
  ranked: boolean;
  /** True in the day's shared match. */
  daily: boolean;
  /** Present in a daily match started without an account. It doesn't count after signing in, except an entry for a vote, which then loses this mark. */
  guest?: true;
  /** Present in a replay of a past daily match, which never counts. */
  archived?: true;
  /** What describes the entry a replay plays, when there is anything to say. */
  info?: EntryInfo;
  status: MatchStatus;
  observation: Observation;
  /**
   * Present in a casual match players' devices run alone. The server has no
   * state for it, so `observation.state` is null, and its result is as
   * reported by a device.
   */
  device?: true;
  /** Present in a real-time match that devices run alone. */
  realtime?: true;
  /** Present while the server is still playing out a long run of bot moves. */
  botting?: true;
  /**
   * What this player would have seen between the latest move and
   * `observation`, while bots answered. Sent only shortly after that move.
   */
  steps?: LiveStep[];
  /** The player's attempts today, for games with a daily match. */
  today: Today | null;
}

export type LiveStep = Pick<Observation, 'seq' | 'turn' | 'state'>;

export type MatchStatus = 'open' | 'finished' | 'closed';

/** `POST /api/matches`. Resumes the player's open match unless `fresh`. */
export interface StartMatch {
  game: string;
  settings?: Settings;
  /** Strength of the bots filling other seats. */
  bot?: Strength;
  /** Total seats, bots included. */
  seats?: number;
  /** Chooses between the daily match and an ordinary one when a game has both. */
  daily?: boolean;
  fresh?: boolean;
  /** The link of one shared entry to play on its own. Reopens the match played before. */
  challenge?: string;
  /** Links to entries this browser arrived through, so their authors' entries aren't dealt. */
  arrived?: string[];
}

/**
 * `GET /api/games/:slug/unfinished`. How the player's open ranked match
 * outside the daily one was set up. Null when there is none.
 */
export interface Unfinished {
  /** The match's id. `POST /api/matches/:id/close` ends it without a result. */
  id: string;
  seats: number;
  bot: Strength | null;
  settings: Settings;
  /** When the last move was made. */
  at: number;
}

/**
 * `POST /api/matches/:id/moves`. `seq` is the observation the move answers.
 * Moves other seats made meanwhile don't void it while this seat may still act.
 */
export interface SendMove {
  move: Move;
  seq: number;
}

export interface MoveReply {
  ok: boolean;
  reason?: string;
  match: LiveMatch;
}

/** `GET /api/games/:slug/today` */
export interface Today {
  /** The first day of the week or month in games that renew that often (`cadenceOf`). */
  day: string;
  attempts: number;
  used: number;
  /** False when the day has no content. */
  available: boolean;
  /** The player's latest match today. */
  match: { id: string; status: MatchStatus; result: Result | null } | null;
  /** When the next match opens, in epoch milliseconds. */
  endsAt: number;
}

/** `GET /api/today`. The signed-in player's progress today, by game slug. */
export type Progress = Record<string, { status: MatchStatus; rank: number | null }>;

/**
 * One match in a player's history. `GET /api/players/:id/matches`. With
 * `?casual=1` it lists casual matches and daily matches started without an
 * account, which only the player may read.
 */
export interface PlayedMatch {
  id: string;
  game: string;
  /** The game's current name. */
  title: string;
  day: string;
  status: MatchStatus;
  ranked: boolean;
  daily: boolean;
  result: Result | null;
  won: boolean;
  /** Present when this player forfeited. */
  forfeited?: true;
  endedAt: number | null;
  /** Present when a player's device reported this result and the server didn't check it. */
  unverified?: true;
  /** Names of the others at a casual match. */
  with?: string[];
}

export interface PlayerHistory {
  matches: PlayedMatch[];
  played: number;
  won: number;
  /** Consecutive days with a finished match, up to today or yesterday. */
  streak: number;
}

/** `GET /api/games/:slug/content`. `PUT` `{ content }` to `.../content/:day`. */
export interface DailyContent extends EntryInfo {
  day: string;
  content: Json;
  /** True while this content waits for a reviewer. */
  held?: true;
}
