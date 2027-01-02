// Ten-pin scoring for any number of frames. The last frame earns bonus balls
// the way the tenth does in a full game.

export interface Frame {
  /** Pins knocked down by each ball of this frame. */
  rolls: number[];
  /** What the card shows for each ball: `X`, `/`, `–`, or a count. */
  marks: string[];
  /** Running total, or null while a bonus is still to come. */
  total: number | null;
  done: boolean;
}

/** Where the next ball falls. */
export interface Next {
  frame: number;
  /** Which ball of the frame, from 0. */
  ball: number;
  /** Pins standing for this ball. */
  standing: number;
  /** Whether this ball faces a full rack. */
  fresh: boolean;
}

const mark = (n: number, fresh: boolean, standing: number) =>
  n === standing ? (fresh ? 'X' : '/') : n === 0 ? '–' : String(n);

/** Whether a last frame with these balls has more to come. */
function lastGoesOn(r: readonly number[]) {
  if (r.length < 2) return true;
  if (r.length === 2) return r[0] === 10 || r[0] + r[1] === 10;
  return false;
}

/** Pins standing for ball `k` of a last frame. */
function lastStanding(r: readonly number[], k: number) {
  if (k === 0) return 10;
  if (k === 1) return r[0] === 10 ? 10 : 10 - r[0];
  if (r[0] === 10) return r[1] === 10 ? 10 : 10 - r[1];
  return 10;
}

/** Splits one player's balls into frames and scores them. */
export function frames(rolls: readonly number[], count: number): Frame[] {
  const out: Frame[] = [];
  let i = 0;
  let sum = 0;
  let known = true;
  for (let f = 0; f < count; f++) {
    const last = f === count - 1;
    const frame: Frame = { rolls: [], marks: [], total: null, done: false };
    let worth = -1;
    if (last) {
      while (i < rolls.length && lastGoesOn(frame.rolls)) {
        const k = frame.rolls.length;
        const standing = lastStanding(frame.rolls, k);
        const fresh = k === 0 || (k === 1 ? frame.rolls[0] === 10 : standing === 10);
        frame.marks.push(mark(rolls[i], fresh, standing));
        frame.rolls.push(rolls[i++]);
      }
      frame.done = !lastGoesOn(frame.rolls);
      if (frame.done) worth = frame.rolls.reduce((a, b) => a + b, 0);
    } else if (i < rolls.length) {
      const a = rolls[i];
      frame.rolls.push(a);
      frame.marks.push(mark(a, true, 10));
      if (a === 10) {
        frame.done = true;
        if (i + 2 < rolls.length) worth = 10 + rolls[i + 1] + rolls[i + 2];
        i++;
      } else {
        if (i + 1 < rolls.length) {
          const b = rolls[i + 1];
          frame.rolls.push(b);
          frame.marks.push(mark(b, false, 10 - a));
          frame.done = true;
          if (a + b < 10) worth = a + b;
          else if (i + 2 < rolls.length) worth = 10 + rolls[i + 2];
        }
        i += 2;
      }
    }
    if (known && worth >= 0) {
      sum += worth;
      frame.total = sum;
    } else known = false;
    out.push(frame);
  }
  return out;
}

/** The next ball, or null when the card is full. */
export function nextBall(rolls: readonly number[], count: number): Next | null {
  let i = 0;
  for (let f = 0; f < count; f++) {
    if (f === count - 1) {
      const r = rolls.slice(i);
      if (!lastGoesOn(r)) return null;
      const standing = lastStanding(r, r.length);
      return { frame: f, ball: r.length, standing, fresh: standing === 10 };
    }
    if (i >= rolls.length) return { frame: f, ball: 0, standing: 10, fresh: true };
    if (rolls[i] === 10) i++;
    else {
      if (i + 1 >= rolls.length)
        return { frame: f, ball: 1, standing: 10 - rolls[i], fresh: false };
      i += 2;
    }
  }
  return null;
}

/**
 * The score so far. Balls in frames still waiting on a bonus count for what
 * they knocked down, so the total never hides pins.
 */
export function total(rolls: readonly number[], count: number): number {
  let sum = 0;
  for (const f of frames(rolls, count)) {
    if (f.total !== null) sum = f.total;
    else for (const r of f.rolls) sum += r;
  }
  return sum;
}

/** Strikes in a row up to the latest ball. */
export function streak(rolls: readonly number[], count: number): number {
  const marks = frames(rolls, count).flatMap((f) => f.marks);
  let n = 0;
  for (let i = marks.length - 1; i >= 0 && marks[i] === 'X'; i--) n++;
  return n;
}
