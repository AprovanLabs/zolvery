// Private games, invitations to them, and review before they are listed.
import type { LoggedMove, Manifest, MatchConfig } from '../runtime/protocol';
import type { GameMeta, ListingInfo } from './discovery';
import type { CheckReport, CheckResult, SourceFiles } from './editor';
import type { GameDetail } from './index';
import type { DailyContent } from './matches';
import type { Person } from './moderation';

/** Whether a game is in the public catalog. */
export const isListed = (g: { private?: boolean }) => !g.private;
/** Whether everyone can find and play this game. */
export const isPublic = (g: { private?: boolean; hidden?: boolean }) => isListed(g) && !g.hidden;

export const REVIEW_LIMITS = {
  /** Players one private game may be shared with. */
  players: 25,
  /** Submissions one maker may have waiting. */
  open: 2,
  note: 1000,
  /** Moves in a recorded playthrough. */
  moves: 1000,
  /** Days of uploaded content one review covers. */
  days: 100,
  /** Characters of uploaded content one review covers. */
  contentChars: 512 * 1024,
} as const;

/** One whole match a maker played, which the server plays again. */
export interface Playthrough {
  config: MatchConfig;
  moves: LoggedMove[];
}

/** Whether submitting this game needs a recorded playthrough. */
export const needsPlaythrough = (m: Pick<Manifest, 'hasBot' | 'realtime'>) =>
  !m.hasBot && !m.realtime;

// Invitations

export interface Invitee extends Person {
  guest?: true;
  at: number;
}

/**
 * `GET /api/games/:slug/invites`, for the game's maker. These answer with the same:
 * `POST .../invites/link` with `{ on }` makes a new link or turns it off,
 * `POST .../invites` with `{ player }` invites a recent opponent, and
 * `POST .../invites/:player/remove` takes access away.
 * `GET /api/shared` lists the private games the caller made or was invited to, leaving out
 * those a moderator hid or unlisted, and `POST /api/shared/:slug/leave` gives one up.
 */
export interface GameInvites {
  /** Token of the open link, or null while there is none. */
  link: string | null;
  players: Invitee[];
  /** Recent opponents who could be invited. */
  partners: Person[];
  max: number;
}

/** `GET /api/join/:token`, for whoever holds the link. */
export interface GameInvitation {
  slug: string;
  name: string;
  description: string;
  icon: string | null;
  from: string;
  /** True when the caller can already play it. */
  joined: boolean;
  full: boolean;
}

/** Answer to `POST /api/join/:token` and `POST /api/join/:token/guest`. */
export interface Joined {
  slug: string;
}

/** The page that accepts an invitation. `table` continues to a table afterwards. */
export const joinPath = (token: string, table?: string) =>
  `/join/${encodeURIComponent(token)}${table ? `?${new URLSearchParams({ table })}` : ''}`;

// Review

export type ReviewStatus = 'open' | 'approved' | 'changes' | 'declined' | 'withdrawn' | 'delisted';
export type Decision = 'approved' | 'changes' | 'declined';

/** What a reviewer confirms before approving. */
export const CHECKLIST = {
  fun: 'Fun to play',
  clear: 'Clear from the first move',
  phone: 'Works well on a phone',
  fits: 'Fits a catalog of thinking, puzzle, card, and board games',
} as const;
export type ChecklistItem = keyof typeof CHECKLIST;

export interface Submission {
  id: string;
  /** Draft id of the game. */
  game: string;
  slug: string;
  name: string;
  icon: string | null;
  author: Person;
  /** Number of the version under review. */
  number: number;
  /** `content` reviews only new daily content for a listed game. */
  kind: 'game' | 'content';
  /** True when the game was already listed at submission. */
  update: boolean;
  status: ReviewStatus;
  /** From the maker. */
  note: string;
  /** From the reviewer. */
  reply: string;
  submittedAt: number;
  decidedAt: number | null;
}

/** `GET /api/maker/games/:id/review[?version=n]`. `GET /api/maker/reviews` maps draft ids to the latest. */
export interface ReviewState {
  listed: boolean;
  /** Set while a moderator keeps the game out of the catalog. */
  unlisted?: true;
  /** The latest submission, if any. */
  latest: Submission | null;
  /** Players the game is shared with. */
  players: number;
  /** The stored version a submission would review, or null when it would make a new one. */
  number: number | null;
  /** Whether that version is the one already listed. */
  current: boolean;
  /** Days of daily content waiting for review. */
  held: number;
}

/** `POST /api/maker/games/:id/submit` */
export interface SubmitRequest {
  seq: number;
  note?: string;
  reset?: boolean;
  /** Reviews this stored version instead of the draft. */
  number?: number;
  playthrough?: Playthrough;
  /** What the maker's browser found. Advice only. */
  layout?: CheckResult[];
}

export type SubmitResult =
  | { ok: true; submission: Submission; report: CheckReport }
  | { ok: false; report: CheckReport; playthrough?: true };

/** `GET /api/review` */
export interface ReviewQueue {
  open: Submission[];
  recent: Submission[];
}

/** `GET /api/review/:id`, for moderators. */
export interface ReviewDetail extends Submission {
  /** The exact version under review. */
  detail: GameDetail;
  /** Number of the version live now. */
  live: number | null;
  listed: boolean;
  reset: boolean;
  checks: CheckResult[];
  /** What the maker's browser found. Advice only. */
  layout: CheckResult[] | null;
  files: SourceFiles;
  content: DailyContent[];
  /** Identifies `content`. Send it back with the decision. */
  stamp: string;
  playthrough: Playthrough | null;
  /** The game's catalog listing, on reviews of a game. Approving confirms its proposal. */
  listing?: ListingInfo;
  earlier: Submission[];
}

/** `POST /api/review/:id` */
export interface ReviewDecision {
  decision: Decision;
  reply?: string;
  checked?: ChecklistItem[];
  stamp?: string;
  /** The listing proposal the reviewer saw. Approving refuses any other. */
  seen?: GameMeta | null;
}

/** `POST /api/games/:slug/delist`, for moderators. */
export interface Delist {
  reply: string;
}

/**
 * `POST /api/games/:slug/unlisted`, for moderators. Takes any listed game out
 * of the catalog or puts it back, keeping everything about it.
 * `GET /api/unlisted` lists the unlisted games for moderators, newest first.
 */
export interface SetUnlisted {
  on: boolean;
}

/** The checks a scan frame makes in the browser. */
export const LAYOUT_CHECKS = {
  board: 'Board is drawn',
  overflow: 'Fits the screen',
  size: 'Controls are easy to tap',
  labels: 'Controls have labels',
  contrast: 'Text is readable',
  pieces: "Players' pieces differ",
  steady: 'Layout stays put between moves',
  names: 'Players are named sparingly',
  errors: 'Runs without errors',
} as const;
export type LayoutCheck = keyof typeof LAYOUT_CHECKS;

/** `POST /api/maker/games/:id/scan` with `{ number? }` and `POST /api/review/:id/scan`. */
export interface ScanBuild {
  /** A frame that carries the layout probe. */
  frame: string;
  manifest: Manifest;
  rules: string;
  /** The maker's latest recorded playthrough, which may be of an earlier version. */
  playthrough: Playthrough | null;
  /** Content for the next day. */
  content: DailyContent | null;
}

export const reviewPath = (id: string) => `/review/${encodeURIComponent(id)}`;
export const submitPath = (game: string, number?: number) =>
  `/review/submit/${encodeURIComponent(game)}${number ? `?version=${number}` : ''}`;
