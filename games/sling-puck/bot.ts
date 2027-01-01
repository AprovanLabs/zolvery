import { gapToLine, type Point, type Seat, type Strength } from 'zolvery';
import { type SlingInput, toSling } from './sling';
import {
  aimAt,
  anchorFor,
  BAND,
  CX,
  canTake,
  drawn,
  field,
  MID,
  R,
  RATE,
  ROUND,
  type State,
  sideOf,
  speedOf,
} from './table';

interface Skill {
  /** Seconds between shots. */
  wait: number;
  /** Seconds spent drawing back. */
  draw: number;
  /** How far off the middle of the gap shots stray. */
  miss: number;
  power: number;
  /** Whether it looks for a clear lane. */
  smart: boolean;
}

const SKILL: Record<Strength, Skill> = {
  easy: { wait: 1.3, draw: 0.55, miss: 52, power: 0.75, smart: false },
  medium: { wait: 0.9, draw: 0.42, miss: 44, power: 0.85, smart: true },
  hard: { wait: 0.6, draw: 0.32, miss: 38, power: 0.95, smart: true },
};

/** Whether another puck lies between a launch at `y` and the gap. */
function blocked(s: State, side: number, i: number, y: number) {
  const [x0, y0] = drawn(side, y, [0, 0]);
  const a = { x: x0, y: y0 };
  const b = { x: CX, y: MID };
  for (let j = 0; j < s.p.length; j++) {
    if (j === i || sideOf(s, j) !== side || s.hands[side].on === j) continue;
    if (gapToLine(s.p[j], a, b) < R * 1.9) return true;
  }
  return false;
}

/** The puck worth taking next, or -1. */
export function choose(s: State, side: number, smart = true) {
  const h = s.hands[side];
  let best = -1;
  let low = Infinity;
  for (let i = 0; i < s.p.length; i++) {
    if (!canTake(s, side, i)) continue;
    const b = s.p[i];
    const v = speedOf(b);
    if (v > 250) continue;
    // Don't snatch back a puck just sent toward the gap.
    if (v > 60 && b.vx * field.way(side) > 0) continue;
    let cost = (field.depth(side, b.x) - BAND) * 0.5 + ((i * 37 + h.luck[1] * 100) % 60);
    if (smart && blocked(s, side, i, anchorFor(b.y))) cost += 200;
    if (cost < low) {
      low = cost;
      best = i;
    }
  }
  return best;
}

export function think(s: State, seat: Seat, strength: Strength): SlingInput | null {
  if (s.phase !== 'play' || s.over) return null;
  const k = SKILL[strength] ?? SKILL.medium;
  const h = s.hands[seat];
  const grips = s.heard.swaps[seat];
  const shots = s.heard.taps[seat];
  const base = { grips, puck: -1, pull: [0, 0] as Point, shots, shot: -1, fired: [0, 0] as Point };
  if (h.on < 0) {
    // A long round wears on, so one side or the other breaks through.
    const late = 1 - s.clock / (ROUND * RATE);
    const wait = k.wait * (0.6 + 0.8 * h.luck[2]) * (1 - 0.3 * late) * RATE;
    if (h.age < wait) return null;
    const i = choose(s, seat, k.smart);
    if (i < 0) return null;
    return toSling({ ...base, grips: grips + 1, puck: i });
  }
  const scale = s.gap / 80;
  const late = 1 - s.clock / (ROUND * RATE);
  const off = h.luck[0] * k.miss * (0.4 + 0.6 * scale) * (1 - 0.35 * late);
  const power = Math.min(1, k.power + (h.luck[1] - 0.5) * 0.15);
  const full = aimAt(seat, h.y, MID + off, power);
  const u = h.age / (k.draw * RATE);
  if (u >= 1) return toSling({ ...base, shots: shots + 1, shot: h.on, fired: full });
  const e = 1 - (1 - u) * (1 - u);
  return toSling({ ...base, puck: h.on, pull: [full[0] * e, full[1] * e] });
}
