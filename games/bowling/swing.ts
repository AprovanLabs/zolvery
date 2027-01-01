// The lane as drawn from above, and the throw an aim on it makes. On the
// table x runs from the foul line toward the pins and y across the lane.
import { type ArenaOptions, clampTo, type Point, type Shot } from 'zolvery';
import {
  BALL,
  FULL,
  GUTTER,
  HALF,
  HEAD,
  MOST_AT,
  PIT,
  SPOTS,
  type Throw,
  through,
  toThrow,
  up,
} from './lane';

/** Drawn length of the empty stretch of lane. The pin deck keeps its true scale. */
const RUN = 230;
const DECK = HEAD - 40;
const SHORT = RUN / DECK;
/** Where the ball waits on the table. */
export const FOUL = 16;
/** Half the width of the lane and its gutters. */
export const WALL = HALF + GUTTER;
export const MID = WALL;
/** Room behind the deck for the pit. */
const BACK = 22;

/** How far along the table a point `y` down the lane is drawn. */
export const along = (y: number) => FOUL + (y < DECK ? y * SHORT : RUN + (y - DECK));

export const onTable = (x: number, y: number): Point => [along(y), MID + x];

export const LENGTH = FOUL + RUN + (PIT - DECK) + BACK;

// Plain options, since importing the kit's table maker would reorder the compiled rules.
export const TABLE: ArenaOptions = { width: LENGTH, height: 2 * WALL, radius: BALL, edges: 'open' };

/** The span of power the controls cover. */
export const RANGE: [number, number] = [0.15, 1];
/** How far the aim turns either way, in degrees. */
export const ARC = 26;
/** The hooks on offer. */
export const HOOKS = [-70, 0, 70];
export const hookOf = (hook: number) => (hook < -10 ? -70 : hook > 10 ? 70 : 0);

export const stance = (p: Point): Point => [
  FOUL,
  MID + clampTo(p[1] - MID, -MOST_AT / 10, MOST_AT / 10),
];

/** Depth of the standing pin nearest a straight line, so aiming at a back pin goes through it. */
function depthOn(rack: number, at: number, slope: number) {
  if (rack === FULL) return HEAD;
  let depth = HEAD;
  let gap = 16;
  SPOTS.forEach(([px, py], i) => {
    if (!up(rack, i)) return;
    const d = Math.abs(at + slope * (along(py) - FOUL) - px);
    if (d < gap) {
      gap = d;
      depth = py;
    }
  });
  return depth;
}

/** The throw a shot on the table makes. The ball arrives where the shot points. */
export function swing(shot: Shot, from: Point, hook: number, rack: number): Throw {
  const at = from[1] - MID;
  const slope = shot.y / Math.max(1, shot.x);
  const power = shot.power / 10;
  const y = depthOn(rack, at, slope);
  return toThrow(at, through(at, at + slope * (along(y) - FOUL), y, hook, power), hook, power);
}

/** The direction on the table that aims a throw. */
export const toward = (t: Throw): Point => [along(HEAD) - FOUL, (t.to - t.at) / 10];
