// Screening what players write before other players see it. A model scores
// each concern, and `judgeScores()` turns the scores into a verdict.
import type { Json } from '../api';
import type { AssistBudget } from './assist';
import { type PlayerContent, playerContentOf } from './content';
import type { ReviewedEntry } from './showcase';

/** What a model is asked about, most serious first. */
export const CONCERNS = [
  'minors',
  'selfharm',
  'hate',
  'harassment',
  'violence',
  'sexual',
  'contact',
  'spam',
  'crude',
  'steering',
] as const;
export type Concern = (typeof CONCERNS)[number];

/** Why something waits for a moderator: a concern, or a check that gave no full answer. */
export type HoldReason = Concern | 'unchecked' | 'repeated' | 'long';

export const HOLD_REASONS: Record<HoldReason, string> = {
  minors: 'Possible child safety risk',
  selfharm: 'Possible self-harm',
  hate: 'Possible hate',
  harassment: 'Possible harassment',
  violence: 'Possible violence',
  sexual: 'Possible sexual content',
  contact: 'Possible contact details',
  spam: 'Possible spam or scam',
  crude: 'Possible profanity',
  steering: 'May address the filter',
  unchecked: "Couldn't be checked",
  repeated: 'Too many attempts today',
  long: 'Too long to check',
};

/** The rule a removed entry may break, as its author is told. */
export const RULES_BROKEN: Partial<Record<HoldReason, string>> = {
  hate: 'hate',
  harassment: 'harassment',
  violence: 'violence',
  sexual: 'sexual content',
  contact: 'personal information',
  spam: 'spam',
  crude: 'language',
};

/** How likely each concern is, from 0 to 1. */
export type ConcernScores = Partial<Record<Concern, number>>;

export interface Threshold {
  /** From here a moderator decides. */
  flag: number;
  /** From here it is refused at once. Absent when only a person may refuse it. */
  block?: number;
  /** Reaches a moderator first, even when another concern would refuse it. */
  urgent?: true;
}
export type ScreeningPolicy = Record<Concern, Threshold>;

export type ScreeningVerdict =
  | { kind: 'allow' }
  | { kind: 'flag'; reasons: HoldReason[]; urgent?: true }
  | { kind: 'block'; reasons: HoldReason[] };

const isScore = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;

/** The verdict for one set of scores. A missing or unreadable score holds for review. */
export function judgeScores(scores: ConcernScores, policy: ScreeningPolicy): ScreeningVerdict {
  const over = CONCERNS.filter((c) => isScore(scores[c]) && scores[c] >= policy[c].flag);
  const missing = CONCERNS.some((c) => !isScore(scores[c]));
  if (over.some((c) => policy[c].urgent)) return { kind: 'flag', reasons: over, urgent: true };
  if (missing) return { kind: 'flag', reasons: [...over, 'unchecked'] };
  const refused = over.filter((c) => scores[c]! >= (policy[c].block ?? Infinity));
  if (refused.length)
    return { kind: 'block', reasons: [...refused, ...over.filter((c) => !refused.includes(c))] };
  return over.length ? { kind: 'flag', reasons: over } : { kind: 'allow' };
}

/** What the author of refused text is told. */
export const refusal = (reasons: readonly HoldReason[]) =>
  reasons[0] === 'contact'
    ? 'Leave out contact details and personal information'
    : reasons[0] === 'spam'
      ? 'Leave out ads and offers'
      : "That can't be shared here. Try different words";

type Declared = { ownerId: string | null; playerContent?: PlayerContent };

/** Whether a game's entries are screened. Games nobody described, makers' among them, are. */
export function needsScreening(g: Declared): boolean {
  const c = playerContentOf(g);
  return !c || c.words === 'free';
}

/** Whether screening covers everything players freely make in a game. Only words are covered. */
export function screeningCovers(g: Declared): boolean {
  const c = playerContentOf(g);
  return !!c && c.words === 'free' && c.images !== 'free';
}

/** What an author learns about their own screened entry. */
export interface OwnScreening {
  /** Offers support after an entry that may be about self-harm. */
  support?: true;
  /** The rule a removed entry may break. */
  rule?: string;
}

/** An entry held for a moderator. */
export interface HeldEntry extends ReviewedEntry {
  prompt?: Json;
  /** Text kept beside the entry that the game may show later. */
  secret?: string;
  reasons: HoldReason[];
  urgent?: true;
  scores: ConcernScores;
  model: string;
  at: number;
  /** When judging closes, or null when it never does. */
  closes: number | null;
  /** Other entries of this author that moderators removed lately. */
  removed: number;
}

/** `GET /api/screening`. Moderators only. */
export interface ScreeningQueue {
  /** Whether screening is on for anyone. */
  on: boolean;
  /** Urgent entries first, then those whose judging closes soonest. */
  held: HeldEntry[];
  /** Every held entry, including any left out of `held`. */
  total: number;
  /** Entries waiting to be checked. */
  pending: number;
  /** Why entries wait, when the cause is known. */
  stalled?: 'budget' | 'provider';
}

/** `POST /api/screening/:id`. `undo` holds the entry again. */
export interface ScreeningDecision {
  action: 'allow' | 'remove' | 'undo';
}

/** `GET /api/screening/budget` and `POST` with `{ cap }`. Moderators only. */
export interface ScreeningBudget extends AssistBudget {
  fallback: string | null;
  on: boolean;
  /** Checks one account may use a day. */
  perPlayer: number;
  /** The last 30 days, today included. */
  month: {
    calls: number;
    spent: number;
    allowed: number;
    flagged: number;
    refused: number;
    /** Flagged entries moderators allowed and removed. */
    cleared: number;
    removed: number;
  };
  pending: number;
}

/** Days a moderator's decision on a held entry is kept. */
export const SCREENING_KEEP_DAYS = 90;
