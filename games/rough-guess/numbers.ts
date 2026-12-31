// Questions, number reading, and scoring for Rough Guess.

export const ROUNDS = 5;
export const FULL = 100;
/** A range this narrow, as high over low, earns full marks. */
export const TIGHT = 2;
const FLOOR = 20;
export const SMALLEST = 1e-9;
export const LARGEST = 1e24;

export interface Question {
  ask: string;
  unit: string;
  answer: number;
  topic: string;
  /** How to work it out, one step per line. */
  steps: string[];
  source: string;
}

export const isAmount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= SMALLEST && v <= LARGEST;

/** What a range earns when it holds the answer. */
export function worth(low: number, high: number): number {
  const extra = Math.max(0, Math.log10(high / low) - Math.log10(TIGHT));
  return Math.max(FLOOR, Math.round(FULL - 40 * extra));
}

export const holds = (answer: number, low: number, high: number) => low <= answer && answer <= high;

export function points(answer: number, low: number, high: number): number {
  const full = worth(low, high);
  if (holds(answer, low, high)) return full;
  // A near miss keeps up to half, fading to nothing at ten times off.
  const off = Math.log10(answer < low ? low / answer : answer / high);
  return Math.round((full / 2) * Math.max(0, 1 - off));
}

const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;

export function readQuestions(v: unknown): Question[] {
  if (!Array.isArray(v) || v.length !== ROUNDS) throw new Error(`Give ${ROUNDS} questions`);
  return v.map((q) => {
    if (
      !q ||
      !text(q.ask, 160) ||
      !text(q.unit, 30) ||
      !isAmount(q.answer) ||
      !text(q.topic, 30) ||
      !text(q.source, 140) ||
      !Array.isArray(q.steps) ||
      q.steps.length < 1 ||
      q.steps.length > 4 ||
      !q.steps.every((s: unknown) => text(s, 140))
    )
      throw new Error('A question needs ask, unit, answer, topic, steps, and source');
    return {
      ask: q.ask,
      unit: q.unit,
      answer: q.answer,
      topic: q.topic,
      steps: q.steps.slice(),
      source: q.source,
    };
  });
}

const WORDS: [string, number][] = [
  ['trillion', 1e12],
  ['billion', 1e9],
  ['million', 1e6],
  ['thousand', 1e3],
  ['hundred', 1e2],
];
const SHORT: Record<string, number> = {
  k: 1e3,
  m: 1e6,
  mm: 1e6,
  mil: 1e6,
  mn: 1e6,
  b: 1e9,
  bn: 1e9,
  bil: 1e9,
  t: 1e12,
  trn: 1e12,
  tn: 1e12,
  tr: 1e12,
  grand: 1e3,
  lakh: 1e5,
  crore: 1e7,
};

function scale(word: string): number | null {
  const w = word.replace(/s$/, '');
  if (Object.hasOwn(SHORT, w)) return SHORT[w];
  for (const [name, n] of WORDS) {
    // "thou", "mill", "bill", and "trill" are clear enough.
    if (w === name || (w.length >= 4 && name.startsWith(w))) return n;
  }
  return null;
}

/** Reads "2,500", "2.5k", "3 million", "1e6", or "half a million". */
export function readAmount(input: string): number | null {
  let t = input
    .trim()
    .toLowerCase()
    .replace(/[$£€_']/g, '')
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/(\d) (?=\d{3}\b)/g, '$1')
    .replace(/^(about|around|roughly|~)\s*/, '');
  t = t.replace(/^(a )?half( a| an)? /, '0.5 ').replace(/^(a|an|one) /, '1 ');
  const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*([a-z ]*)$/.exec(t);
  if (!m) return null;
  let n = Number(m[1] + (m[2] ?? ''));
  const words = m[3].trim().split(/\s+/).filter(Boolean);
  for (const w of words) {
    const s = scale(w);
    if (s === null) return null;
    n *= s;
  }
  return Number.isFinite(n) ? n : null;
}

const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Three significant figures, with words for large numbers. */
export function show(n: number): string {
  const r = Number(n.toPrecision(3));
  for (const [name, size] of WORDS) {
    if (size >= 1e6 && r >= size)
      return `${String(Number((r / size).toPrecision(3))).replace(/^(\d+)/, group)} ${name}`;
  }
  if (r >= 1000) return group(String(Math.round(r)));
  return String(r);
}

/** The same in fewer characters. */
export function brief(n: number): string {
  return show(n)
    .replace(' quadrillion', 'Q')
    .replace(' trillion', 'T')
    .replace(' billion', 'B')
    .replace(' million', 'M');
}
