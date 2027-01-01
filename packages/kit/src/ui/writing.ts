// The text behind an entry editor.
import {
  cleanText,
  type EndedLine,
  endLine,
  type TextLimits,
  textProblem,
  tidyText,
} from '../play/submissions';

/** Why an entry can't be sent. */
export interface EntryProblem {
  /** The box at fault, or -1 for the whole entry. */
  at: number;
  why: string;
  /** True when only more writing is missing, which is no fault while the writer is at it. */
  unfinished?: boolean;
}

export type Why = string | null | undefined;
export type Refusal = Why | EntryProblem;

/** One box being written. `m` is punctuation set after its ending. */
export interface Box {
  t: string;
  m: string;
}

export interface BoxRule {
  limits: TextLimits;
  ending?: string;
  marks?: boolean;
  check?: (text: string) => Refusal;
}

export const typedOf = (b: Box) => (b.m && b.t.trim() ? b.t.trimEnd() + b.m : b.t);

/** Moves typed punctuation and a repeated ending out of the box. */
export function settle(b: Box, ending: string): Box {
  const l = endLine(typedOf(b), ending);
  if (!l.lead || (!l.doubled && !endLine(b.t, ending).close)) return b;
  return { t: l.open ? `${l.lead} ${l.open}` : l.lead, m: l.close };
}

export const boxOf = (t: string, r: BoxRule): Box =>
  r.marks && r.ending ? settle({ t, m: '' }, r.ending) : { t, m: '' };

/** The punctuation after an ending, without quotes and brackets. */
export const markOf = (b: Box, ending: string) =>
  b.t.trim() ? endLine(typedOf(b), ending).close.replace(/[")]/g, '') : '';

export function toggleMark(b: Box, ending: string, mark: string): Box {
  const s = settle(b, ending);
  const quotes = s.m.replace(/[^")]/g, '');
  return { t: s.t, m: (markOf(s, ending) === mark ? '' : mark) + quotes };
}

export function lineOf(t: string, r: BoxRule): EndedLine {
  const ending = r.ending ?? '';
  if (r.marks) return endLine(t, ending);
  return { lead: t, gap: ' ', open: '', ending, close: '', doubled: false, text: `${t} ${ending}` };
}

export const cleanOf = (boxes: readonly Box[], rules: readonly BoxRule[]) =>
  boxes.map((b, i) => tidyText(typedOf(b), rules[i].limits));

export const refusal = (r: Refusal, at = -1): EntryProblem | null =>
  !r ? null : typeof r === 'string' ? { at, why: r } : r;

function fault(t: string, r: BoxRule, at: number, live: boolean): EntryProblem | null {
  let body = t;
  if (r.marks && r.ending && t) {
    const l = endLine(t, r.ending);
    body = l.lead;
    if (!body) return { at, why: `Write something before "${r.ending}"`, unfinished: true };
    if (l.close.length > 4 || l.open.length > 2)
      return { at, why: 'Use less punctuation at the end' };
  }
  const why = textProblem(body, r.limits);
  if (!why) return refusal(r.check?.(t), at);
  if (!body || textProblem(body, { ...r.limits, shortest: 1, fewest: 1 })) return { at, why };
  const own = live ? refusal(r.check?.(t), at) : null;
  return own && !own.unfinished ? own : { at, why, unfinished: true };
}

/** Everything wrong with a draft. The whole is judged once each box is sound. */
export function faults(
  texts: string[],
  rules: readonly BoxRule[],
  check?: (texts: string[]) => Refusal,
  live = false,
): EntryProblem[] {
  const each = rules.flatMap((r, i) => fault(texts[i], r, i, live) ?? []);
  if (each.length) return each;
  const whole = refusal(check?.(texts));
  return whole ? [whole] : [];
}

/**
 * The fault worth showing while the writer is in box `here`. Empty boxes
 * wait, and unfinished ones wait until every box has text and the writer
 * has moved on.
 */
export function liveFault(texts: string[], all: EntryProblem[], here: number) {
  const full = texts.every(Boolean);
  const loud = all.filter(
    (f) => !(f.at >= 0 && !texts[f.at]) && (!f.unfinished || (full && (f.at < 0 || f.at !== here))),
  );
  return loud.find((f) => f.at === here) ?? loud[0] ?? null;
}

/** The box a starter fills: one holding another starter, else the first empty one. */
export function starterAt(texts: readonly string[], starters: readonly string[]) {
  const held = texts.findIndex((t) => starters.includes(t));
  return held >= 0 ? held : texts.findIndex((t) => !cleanText(t));
}

/** The next empty box after `i`, going around, or -1. */
export function nextBlank(texts: readonly string[], i: number) {
  for (let k = 1; k < texts.length; k++) {
    const j = (i + k) % texts.length;
    if (!texts[j].trim()) return j;
  }
  return -1;
}

/** Drafts kept for several ids, oldest first. */
export type Drafts = [string, Box[]][];
const KEPT = 5;

export const draftFor = (all: Drafts, id: string) =>
  Array.isArray(all) ? all.find((d) => d[0] === id)?.[1] : undefined;

export const keepFor = (all: Drafts, id: string, boxes: Box[]): Drafts => [
  ...(Array.isArray(all) ? all.filter((d) => d[0] !== id).slice(-KEPT) : []),
  [id, boxes],
];
