// Reads an upward flick from the path of a finger or mouse. No DOM.

/** Where the pointer was, in pixels, at `t` milliseconds. */
export interface Trace {
  t: number;
  x: number;
  y: number;
}

export interface Flick {
  /** Sideways travel per unit upward. */
  lean: number;
  /** From 0 to 1. */
  power: number;
}

export interface FlickFeel {
  /** Pixels that stand for one unit of reach, usually about the height of the play area. */
  reach: number;
  /** Speed of the weakest and strongest flick, in reaches a second. */
  slow: number;
  fast: number;
  /** Length of a full-strength stroke, in reaches. */
  long: number;
  /** Share of the power that comes from speed. The rest comes from length. */
  weight: number;
}

export const FEEL: Omit<FlickFeel, 'reach'> = { slow: 0.7, fast: 6, long: 0.6, weight: 0.65 };

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const gap = (a: Trace, b: Trace) => Math.hypot(b.x - a.x, b.y - a.y);

/** Index where the upward stroke ending at `end` began. */
function startOf(trace: readonly Trace[], end: number) {
  let from = end;
  for (let i = end - 1; i >= 0; i--) {
    if (trace[i].y > trace[from].y) from = i;
    else if (trace[i].y < trace[from].y - 6) break;
  }
  return from;
}

/** Lean of a stroke still under way, or null while it is too short to tell. */
export function leanSoFar(trace: readonly Trace[]): number | null {
  const end = trace[trace.length - 1];
  if (!end) return null;
  const begin = trace[startOf(trace, trace.length - 1)];
  const rise = begin.y - end.y;
  return rise < 16 ? null : (end.x - begin.x) / rise;
}

/** The flick a stroke makes if let go at `now`, or null when it isn't one. */
export function readFlick(trace: readonly Trace[], now: number, feel: FlickFeel): Flick | null {
  if (trace.length < 2) return null;
  // Fingers often hook back a little as they lift.
  let last = trace.length - 1;
  for (let i = last - 1; i >= 0 && trace[trace.length - 1].t - trace[i].t < 80; i--)
    if (trace[i].y < trace[last].y) last = i;
  if (trace[trace.length - 1].y - trace[last].y > 16) return null;
  const end = trace[last];
  // A pointer that stopped before letting go has changed its mind.
  if (now - end.t > 160) return null;

  // The stroke starts at its lowest point, so drawing back first is fine.
  const from = startOf(trace, last);
  const begin = trace[from];
  const rise = begin.y - end.y;
  if (rise < Math.max(24, feel.reach * 0.06)) return null;
  const length = gap(begin, end);

  // The quickest stretch near the end, since strokes slow as they let go.
  let speed = 0;
  for (let j = last; j > from && end.t - trace[j].t < 120; j--) {
    let i = j - 1;
    while (i > from && trace[j].t - trace[i].t < 80) i--;
    // A pause at the bottom before the stroke doesn't slow it.
    const idle = i === from ? Math.max(0, trace[i + 1].t - begin.t - 34) : 0;
    const span = Math.max(24, trace[j].t - trace[i].t - idle);
    speed = Math.max(speed, (gap(trace[i], trace[j]) / feel.reach / span) * 1000);
  }
  if (speed < feel.slow * 0.5) return null;

  const lo = Math.sqrt(feel.slow);
  const quick = clamp((Math.sqrt(speed) - lo) / (Math.sqrt(feel.fast) - lo));
  const far = clamp(length / feel.reach / feel.long);
  return {
    lean: (end.x - begin.x) / rise,
    power: clamp(feel.weight * quick + (1 - feel.weight) * far),
  };
}

/** Power of a meter that sweeps up and down, `t` seconds after it started. */
export function sweepPower(t: number, period = 1.2): number {
  const k = (Math.max(0, t) / period) % 2;
  return k <= 1 ? k : 2 - k;
}
