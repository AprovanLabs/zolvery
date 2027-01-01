// Checks a pair of choices and coaches the writer toward an even split.
import { cleanText, foldText, sameWord, type TextLimits, textProblem } from 'zolvery';

export type Pair = [string, string];
export type Side = 0 | 1;
export const SIDES = ['A', 'B'] as const;

export const LONGEST = 80;
export const MOST_WORDS = 16;
export const LIMITS: TextLimits = { longest: LONGEST, words: MOST_WORDS, noun: 'choice' };

const LEAD = /^(?:would you rather|wyr)\b[\s,:.…]*/i;
const TRAIL = /(?:[\s,;:.?…]+|\s+or)+$/i;

/** One choice as others will read it: no "would you rather", no stray "or", no end mark. */
export function tidy(raw: string): string {
  let t = cleanText(raw).replace(LEAD, '');
  t = t.replace(/^or[\s,]+/i, '').replace(/^[\s,;:.…-]+/, '');
  t = t.replace(TRAIL, '');
  // A capital starts each choice, unless the word has capitals of its own.
  const first = t.split(' ')[0];
  return first === first.toLowerCase() ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/** Splits a whole question pasted into one box. */
export function splitWhole(raw: string): Pair | null {
  const t = cleanText(raw);
  if (!LEAD.test(t)) return null;
  const body = t.replace(LEAD, '');
  const m = /^(.+?),?\s+or\s+(.+)$/i.exec(body);
  if (!m) return null;
  const pair: Pair = [tidy(m[1]), tidy(m[2])];
  return pair[0] && pair[1] ? pair : null;
}

const core = (t: string) => t.replace(/^to\s+/i, '');
const bare = (t: string) => foldText(core(t)).replace(/\b(a|an|the)\s+/g, '') || t;
export const alike = (a: string, b: string) => sameWord(bare(a), bare(b));
export const samePair = (x: readonly string[], y: readonly string[]) =>
  (alike(x[0], y[0]) && alike(x[1], y[1])) || (alike(x[0], y[1]) && alike(x[1], y[0]));

export const countWords = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

export interface Problem {
  /** The side at fault, or null for the pair. */
  side: Side | null;
  why: string;
  /** True while a side is simply still empty. */
  empty?: boolean;
}

/** Why a pair can't be entered, or null. */
export function pairProblem(raw: unknown): Problem | null {
  if (!Array.isArray(raw) || raw.length !== 2 || raw.some((t) => typeof t !== 'string'))
    return { side: null, why: 'Write two choices' };
  const pair = raw.map((t: string) => (t.length > LONGEST * 4 ? t : tidy(t)));
  for (const side of [0, 1] as const) {
    if (!pair[side]) continue;
    const why = textProblem(pair[side], LIMITS);
    if (why) return { side, why };
  }
  for (const side of [0, 1] as const) {
    if (!pair[side]) return { side, why: `Write choice ${SIDES[side]}`, empty: true };
    if (/,\s*but$/i.test(pair[side]))
      return { side, why: `Finish the catch on ${SIDES[side]}`, empty: true };
  }
  if (alike(pair[0], pair[1]))
    return { side: null, why: 'Both choices say the same thing. Change one' };
  return null;
}

export interface Hunch {
  /** The side most people would likely pick, or null when it only needs a look. */
  lean: Side | null;
  say: string;
}

const words = (t: string) => foldText(core(t)).split(' ').filter(Boolean);
const other = (s: Side): Side => (s === 0 ? 1 : 0);

const MORE = /^(and|plus|with|for free|forever|every|twice|all)\b/;
const LESS = /^(but|without|except|unless|only|minus|if|while|once)\b/;
const DENY = /^(not|never|dont|do not|stop|cant|cannot|no)\s+/;
const GAIN = /\b(free|unlimited|infinite|endless|million|billion|perfect)\b/;
const LOSS = /\b(never|give up|lose|forever lose|no more|without)\b/;
const CATCH = /\b(but|except|unless|only if|as long as)\b/;

/** A guess from the wording alone at whether a pair leans one way. */
export function hunch(a: string, b: string): Hunch | null {
  const w = [words(a), words(b)];
  const j = w.map((x) => x.join(' '));

  for (const s of [0, 1] as const) {
    const o = other(s);
    const [short, long] = [j[s], j[o]];
    if (DENY.test(long) && alike(long.replace(DENY, ''), short))
      return {
        lean: null,
        say: `${SIDES[o]} only says no to ${SIDES[s]}. Offer something different instead.`,
      };
    if (long.startsWith(`${short} `)) {
      const rest = long.slice(short.length + 1);
      if (LESS.test(rest))
        return {
          lean: s,
          say: `${SIDES[o]} is ${SIDES[s]} with a catch. Give ${SIDES[o]} a perk too.`,
        };
      if (MORE.test(rest))
        return {
          lean: o,
          say: `${SIDES[o]} is ${SIDES[s]} plus extra. Give ${SIDES[s]} something of its own.`,
        };
    }
  }

  const shape = (t: string) => t.replace(/\$?\d[\d,.]*%?/g, '#').toLowerCase();
  const years = /\b(1\d{3}|[23]\d{3})\b/.test(a) && !a.includes('$');
  if (!years && /\d/.test(a) && /\d/.test(b) && alike(shape(a), shape(b)))
    return { lean: null, say: 'Only the number differs. Add a tradeoff to one side.' };

  for (const s of [0, 1] as const) {
    const o = other(s);
    if (
      GAIN.test(j[s]) &&
      !CATCH.test(j[s]) &&
      !LOSS.test(j[s]) &&
      LOSS.test(j[o]) &&
      !GAIN.test(j[o])
    )
      return {
        lean: s,
        say: `${SIDES[s]} sounds like a gain and ${SIDES[o]} like a loss. Check the balance.`,
      };
  }

  for (const s of [0, 1] as const) {
    const o = other(s);
    if (w[s].length >= 9 && w[s].length >= w[o].length * 4)
      return {
        lean: null,
        say: `${SIDES[s]} is much longer than ${SIDES[o]}. Trim it or build up ${SIDES[o]}.`,
      };
  }

  return null;
}

/** What to try after the writer says which side they'd pick. */
export function advice(lean: Side | 'even', pair: Pair): string {
  if (lean === 'even') return "You're torn yourself. That's the sweet spot.";
  const o = other(lean);
  return CATCH.test(foldText(pair[lean]))
    ? `Easy pick for you. Make ${SIDES[o]} more tempting.`
    : `Easy pick for you. Sweeten ${SIDES[o]} or give ${SIDES[lean]} a catch.`;
}

/** Adds the start of a catch to a choice, or null when there's no room. */
export function withCatch(t: string): string | null {
  const base = tidy(t);
  if (!base || CATCH.test(foldText(base))) return null;
  const next = `${base}, but `;
  return next.length <= LONGEST - 8 && countWords(next) <= MOST_WORDS - 2 ? next : null;
}

const NUMBER = /\d{1,3}(?:,\d{3})+|\d+/g;

/** The one whole number in a choice, if it has exactly one. */
export function numberIn(t: string): number | null {
  if (/\d\.\d|\d:\d|\d\/\d/.test(t)) return null;
  const found = t.match(NUMBER);
  if (found?.length !== 1) return null;
  const n = Number(found[0].replace(/,/g, ''));
  return n >= 1 && n < 1_000_000 ? n : null;
}

/** The next rounder amount up or down. */
export function step(n: number, up: boolean): number {
  const size = (v: number) => {
    const mag = 10 ** Math.floor(Math.log10(v));
    if (v < 10) return 1;
    if (v < 20) return 2;
    if (v < 50) return 5;
    if (v < 100) return 10;
    return v / mag < 3 ? mag / 2 : mag;
  };
  if (up) return Math.min(900_000, (Math.floor(n / size(n)) + 1) * size(n));
  if (n <= 1) return 1;
  const d = size(n - 1);
  return Math.max(1, (Math.ceil(n / d) - 1) * d);
}

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

/** The choice with its number nudged. */
export function nudge(t: string, up: boolean): string {
  const n = numberIn(t);
  if (n === null) return t;
  const next = step(n, up);
  return t.replace(NUMBER, (was) =>
    was.includes(',') || t.includes('$') ? grouped(next) : `${next}`,
  );
}

/** Ways to even out a pair. */
export const TIPS = [
  'Picture ten friends. Can you name three for each side?',
  'Two treats or two troubles. Mixing them tips the crowd.',
  'Put a number on one side, then tune it up or down.',
  'Now or later? A small prize today against a big one next year.',
  'A sure thing against a gamble often splits a room.',
  'Give the stronger side a silly catch.',
];
