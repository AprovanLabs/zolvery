// Checked answers and what they become.
import type { Json, Move } from '../../api';
import type { MiniAnswerKind } from '../../mini/answer';
import type { MiniCueKind } from '../../mini/areas';
import type { MiniIcon } from '../../mini/types';
import type { Words } from './check';

export const ANSWER_LIMITS = {
  /** Answers in one view. */
  answers: 8,
  /** Characters of a text answer. */
  text: 120,
  words: 20,
  /** Largest size of a number. */
  number: 1e24,
  known: 600,
  /** Characters of all known answers together. */
  knownChars: 24_000,
  /** Characters of `data` and of a custom value. */
  data: 16_000,
  lead: 8,
  /** Results kept from `resolve`. */
  results: 6,
} as const;

/** What voice control needs to read an answer. */
export interface MiniAnswerSpec {
  id: string;
  kind: MiniAnswerKind;
  reader?: MiniCueKind;
  data?: Json;
  min: number;
  max: number;
  /** Most words of a text answer. */
  words: number;
  decimals: boolean;
  known?: { name: string; aliases?: string[] }[];
  loose?: true;
  lead?: string[];
  open: 'always' | 'asked';
  hint?: string;
  /** Whether the game works out the move with `resolve`. */
  resolves?: true;
  /** Whether the answer changes the draft. */
  drafts?: true;
}

/** A checked answer. */
export interface Answer extends MiniAnswerSpec {
  a11y?: Words;
  /** The move to fill, or the change to the draft. Absent when it resolves. */
  move?: Move;
  news?: string;
  sample?: Json;
}

/** One checked result of an answer. A change to the draft is a move named `~draft`. */
export interface MiniAnswered {
  move: Move;
  label: string;
  about?: string[];
  aliases?: string[];
  icon?: MiniIcon;
  caution?: string;
  targets: number[];
  travels?: true;
  news?: string;
}

/** What came of an answer. No results means the words weren't meant for it. */
export type MiniAnswering = { ok: true; results: MiniAnswered[] } | { ok: false; reason: string };
