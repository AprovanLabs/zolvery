import type { Json } from '../api';
import type { ManifestBoard } from '../runtime/protocol';
import type { OwnScreening } from './screening';

export interface Standing {
  rank: number;
  player: string;
  name: string;
  value: number;
  /** Milliseconds, on boards that break ties by time. */
  time?: number;
  /** For vote boards. */
  entry?: Json;
  votes?: number;
  /** On judged boards: the entry's id and the sum of its votes. */
  id?: string;
  sum?: number;
  /** True for an example from the game. `player` is then no account. */
  example?: true;
}

/** `GET /api/games/:slug/boards/:board?day=YYYY-MM-DD&limit=n` */
export interface Leaderboard {
  board: ManifestBoard;
  /** Null outside the board's season. */
  period: string | null;
  /** When the period ends, in epoch milliseconds. */
  endsAt: number | null;
  total: number;
  /** Top entries, then the viewer's neighborhood. */
  rows: Standing[];
  me: Standing | null;
  /** Present on judged boards. Without `day`, they show the latest results. */
  round?: RoundInfo;
  /** The link to the viewer's own entry on a judged board. */
  ownLink?: string;
}

/** The round a judged board shows. */
export interface RoundInfo {
  /** Its first day. */
  day: string;
  /** When judging opens, entries close, and results come out. */
  opens: number;
  ends: number;
  closes: number;
  prompt?: Json;
  /** True while results are sealed. */
  sealed?: true;
  /** Entries without enough votes to rank, when few are ranked, and examples in a gallery. */
  rest?: Standing[];
}

/** `GET /api/games/:slug/boards` */
export interface BoardOverview {
  board: ManifestBoard;
  total: number;
  me: Standing | null;
  /** True while moderators have paused entries and judging in this game. */
  paused?: true;
}

export interface VoteEntry {
  id: string;
  entry: Json;
  mine: number | null;
  example?: true;
  /** Votes and their sum, once the viewer has answered a split entry. */
  votes?: number;
  sum?: number;
}

/** `GET /api/games/:slug/boards/:board/entries` */
export interface VoteSheet {
  board: ManifestBoard;
  endsAt: number | null;
  open: boolean;
  left: number;
  own: Json | null;
  /** Votes the viewer's own entry has received. */
  ownVotes?: number;
  /** True when the viewer must enter before voting. */
  locked?: true;
  /** Entries still to rate come first, players' before examples. */
  entries: VoteEntry[];
  /**
   * On judged boards, the round being judged. `entries` holds the ones dealt
   * to the viewer, and for `play` the ones their matches judged. `own` is the
   * viewer's latest entry, from this round or the one now taking entries.
   */
  round?: RoundInfo;
  /** After answering a split entry, that entry with how others answered. */
  answered?: VoteEntry;
  /** The link to the viewer's own entry on a judged board. */
  ownLink?: string;
  /** The round `own` belongs to, when it isn't `round`. */
  ownRound?: RoundInfo;
  /** True when the viewer's entry is out of sight. */
  ownHidden?: true;
  /** Why it is, when no moderator hid it. `pending` waits for an automatic check. */
  ownGone?: 'held' | 'withdrawn' | 'pending';
  /** What screening adds for the author. */
  ownScreening?: OwnScreening;
  /** True while moderators have paused entries and judging in this game. */
  paused?: true;
}

/** `POST /api/games/:slug/boards/:board/entries/:entry` */
export interface CastVote {
  value: number;
}

/** How many places at the top of a public leaderboard are celebrated. */
export const TOP_PLACES = 5;

/** Whether a place on a leaderboard is one to celebrate and share. */
export const isTopPlace = (s: Pick<Standing, 'rank' | 'example'> | null | undefined) =>
  !!s && !s.example && s.rank >= 1 && s.rank <= TOP_PLACES;

/** "1st", "2nd", "3rd", "4th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens > 10 && tens < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${end}`;
}

/** Durations on leaderboards are milliseconds. */
export function boardTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (ms < 10_000) return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}
