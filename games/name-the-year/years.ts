// Events and scoring for Name the Year.

export const ROUNDS = 5;
export const FULL = 100;
export const FIRST = 1;
export const LAST = 2030;

export interface QuizEvent {
  event: string;
  year: number;
  topic: string;
  note: string;
}

/** The scale of a near miss in years. Older events forgive more. */
export function leeway(year: number): number {
  if (year >= 1950) return 6;
  if (year >= 1900) return 8;
  if (year >= 1800) return 12;
  if (year >= 1650) return 20;
  if (year >= 1400) return 30;
  if (year >= 1000) return 50;
  return 80;
}

export function points(year: number, guess: number): number {
  const off = Math.abs(year - guess);
  if (off === 0) return FULL;
  const half = leeway(year);
  // Points fall away quickly at first and reach nothing at four times the leeway.
  const left = Math.max(0, 1 - off / (half * 4));
  return Math.min(FULL - 5, Math.round(FULL * left * left * left));
}

export const isYear = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= FIRST && (v as number) <= LAST;

const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;

export function readEvents(v: unknown): QuizEvent[] {
  if (!Array.isArray(v) || v.length !== ROUNDS) throw new Error(`Give ${ROUNDS} events`);
  return v.map((e) => {
    if (!e || !text(e.event, 120) || !isYear(e.year) || !text(e.topic, 30) || !text(e.note, 140))
      throw new Error('An event needs event, year, topic, and note');
    return { event: e.event, year: e.year, topic: e.topic, note: e.note };
  });
}
