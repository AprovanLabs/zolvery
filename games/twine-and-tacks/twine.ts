import {
  DRAWING,
  type Drawing,
  decodeDrawing,
  type Entry,
  encodeDrawing,
  inkGap,
  isDrawing,
  type Random,
  type Scene,
  type SceneShape,
} from 'zolvery';

export const SIDE = 320;
export const ACCENT = 'clay';
export const LIMITS = { strokes: 1, size: 2000 };
/** How near the line must pass a tack's center. */
export const REACH = 14;
/** The shortest line that counts as a drawing. */
export const SHORTEST = 200;
/** Width of the twine, the same in every drawing. */
export const TWINE = DRAWING.thin;
/** Seconds a finished drawing takes to redraw itself. */
const REDRAW = 2.5;
export const COUNT = 3;

export type Tack = [x: number, y: number];

export interface Day {
  subject: string;
  tacks: Tack[];
  examples: Drawing[];
}

const isTack = (t: unknown): t is Tack =>
  Array.isArray(t) &&
  t.length === 2 &&
  t.every((v) => typeof v === 'number' && v >= REACH && v <= SIDE - REACH);

/** Checks a day's content, which an author may have uploaded. */
export function readDay(c: any): Day {
  if (!c || typeof c !== 'object' || typeof c.subject !== 'string')
    throw new Error('Content needs a subject and three tacks');
  const subject = c.subject.trim();
  if (!subject || subject.length > 60) throw new Error('A subject has 1 to 60 characters');
  if (!Array.isArray(c.tacks) || c.tacks.length !== COUNT || !c.tacks.every(isTack))
    throw new Error(`Content needs three tacks inside the ${SIDE} by ${SIDE} board`);
  const tacks: Tack[] = c.tacks.map(([x, y]: Tack) => [x, y]);
  const examples = c.examples ?? [];
  if (!Array.isArray(examples) || examples.length > 10)
    throw new Error('Content holds up to 10 examples');
  examples.forEach((e: unknown, i: number) => {
    const why = problem(e, tacks);
    if (why) throw new Error(`Example ${i + 1}: ${why}`);
  });
  return { subject, tacks, examples: examples.slice() };
}

export const caught = (d: Drawing | readonly number[], tacks: Tack[], reach = REACH) =>
  tacks.map(([x, y]) => inkGap(d, x, y) <= reach);

export function lengthOf(p: readonly number[]): number {
  let n = 0;
  for (let i = 2; i + 1 < p.length; i += 2) {
    const dx = p[i] - p[i - 2];
    const dy = p[i + 1] - p[i - 1];
    n += Math.sqrt(dx * dx + dy * dy);
  }
  return n;
}

/** Why a drawing can't be entered, or null. */
export function problem(d: unknown, tacks: Tack[]): string | null {
  if (!isDrawing(d, LIMITS)) return 'Draw it in one line';
  const { width, height, strokes } = decodeDrawing(d);
  if (width !== SIDE || height !== SIDE) return 'That drawing is the wrong shape';
  if (!strokes.length) return 'Draw something first';
  const missed = caught(d, tacks).filter((c) => !c).length;
  if (missed)
    return missed === 1 ? 'Your line misses one tack' : `Your line misses ${missed} tacks`;
  if (lengthOf(strokes[0].points) < SHORTEST) return 'That line is too short';
  return null;
}

/** A tack seen from above. */
export const tackShapes = ([x, y]: Tack): SceneShape[] => [
  { circle: [x, y, 8], fill: 'accent', line: 'ink', width: 3 },
  { circle: [x - 2.5, y - 2.5, 2.2], fill: 'paper' },
];

/** A finished drawing. Unless `still`, its line redraws itself. */
export const sceneOf = (d: Drawing, tacks: Tack[], label: string, still = false): Scene => ({
  width: SIDE,
  height: SIDE,
  accent: ACCENT,
  label: label.slice(0, 120),
  ...(still ? {} : { time: REDRAW }),
  shapes: [
    { drawing: d, width: TWINE, ...(still ? {} : { trace: [0, REDRAW] as [number, number] }) },
    ...tacks.flatMap(tackShapes),
  ],
});

export const entryOf = (d: Drawing, day: Pick<Day, 'subject' | 'tacks'>): Entry => ({
  scene: sceneOf(d, day.tacks, `Drawing: ${day.subject}`),
});

/** A looping scribble through every tack, for computer players. */
export function scribble(tacks: Tack[], random: Random): Drawing {
  const [a, b, c] = random.shuffle(tacks);
  const stops: Tack[] = [a, b, c, a];
  const points: number[] = [a[0], a[1]];
  for (let i = 0; i < 3; i++) {
    const [x0, y0] = stops[i];
    const [x1, y1] = stops[i + 1];
    const bend = (random.int(0, 1) ? 1 : -1) * (0.15 + random.next() * 0.2);
    const mx = (x0 + x1) / 2 - (y1 - y0) * bend;
    const my = (y0 + y1) / 2 + (x1 - x0) * bend;
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const u = 1 - t;
      points.push(
        u * u * x0 + 2 * u * t * mx + t * t * x1,
        u * u * y0 + 2 * u * t * my + t * t * y1,
      );
    }
  }
  // Close tacks leave a short line, so wander on until it is long enough.
  for (let i = 0; lengthOf(points) < SHORTEST * 1.5; i++)
    points.push(i % 2 ? 60 : 260, 60 + ((i * 70) % 200));
  return encodeDrawing({ width: SIDE, height: SIDE, strokes: [{ points }] });
}

export const packLine = (points: number[]): Drawing =>
  encodeDrawing({ width: SIDE, height: SIDE, strokes: [{ points }] });

/** A smooth line through points pinned one by one. */
export function throughPins(pins: readonly Tack[]): number[] {
  const out: number[] = [];
  const n = pins.length;
  if (!n) return out;
  out.push(pins[0][0], pins[0][1]);
  for (let i = 0; i < n - 1; i++) {
    const a = pins[Math.max(0, i - 1)];
    const b = pins[i];
    const c = pins[i + 1];
    const d = pins[Math.min(n - 1, i + 2)];
    const steps = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 8));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      for (const k of [0, 1]) {
        const m1 = (c[k] - a[k]) / 2;
        const m2 = (d[k] - b[k]) / 2;
        out.push(
          (2 * t ** 3 - 3 * t ** 2 + 1) * b[k] +
            (t ** 3 - 2 * t ** 2 + t) * m1 +
            (3 * t ** 2 - 2 * t ** 3) * c[k] +
            (t ** 3 - t ** 2) * m2,
        );
      }
    }
  }
  return out;
}
