// Plays Hop by looking a little way ahead. Used to check that courses can be run.
import { type Input, type State, step } from './course';
import { BUBBLE, BUG, GAP, LEDGE, PAD, ROCK } from './level';

const AHEAD = 110;

function copy(s: State): State {
  return {
    ...s,
    used: s.used.slice(),
    got: s.got.slice(),
    open: s.open.map((o) => [o[0], o[1]]),
    now: [],
  };
}

/** Plans as [wait, hold, hopAfter, glide]. hopAfter 0 means no second hop. */
type Plan = readonly [number, number, number, number];
const GROUND: Plan[] = [
  [-1, 0, 0, 0],
  [0, 20, 0, 0],
  [0, 4, 0, 0],
  [0, 20, 20, 0],
  [0, 20, 28, 0],
  [0, 20, 20, 1],
  [0, 12, 14, 0],
  [0, 20, 34, 1],
];
const AIR: Plan[] = [
  [-1, 0, 0, 0],
  [-1, 0, 0, 1],
  [0, 0, 0, 0],
  [0, 0, 0, 1],
  [6, 0, 0, 0],
  [12, 0, 0, 0],
  [12, 0, 0, 1],
];

/** Whether the button is down `i` steps into a plan. */
function wants(p: Plan, i: number, air: boolean): boolean {
  const [wait, hold, hop, glide] = p;
  if (air) {
    if (wait < 0) return glide === 1;
    if (i < wait) return false;
    return glide === 1 || i < wait + 16;
  }
  if (wait < 0) return false;
  if (hop && i >= hop) return glide === 1 || i < hop + 16;
  return i < Math.min(hold, hop ? hop - 1 : hold);
}

let gain = 0;

function trial(s: State, p: Plan, air: boolean, horizon: number): number {
  const c = copy(s);
  let landed = 0;
  let flew = air;
  for (let i = 0; i < horizon; i++) {
    const down = landed ? false : wants(p, i, air);
    const input: Input[] = down === c.held ? [] : [down ? 'down' : 'up'];
    step(c, input);
    if (c.hearts < s.hearts) return i;
    if (c.over) break;
    if (!c.ground) flew = true;
    else if (flew) {
      landed++;
      // Safely down with a moment to spare.
      if (landed > 14) break;
    }
  }
  gain = c.count - s.count + 2 * (c.bounces - s.bounces);
  return horizon;
}

function tempting(s: State) {
  const stars = s.level.stars;
  const far = s.x + s.speed * 40;
  for (let i = s.si; i < stars.length && stars[i][0] < far; i++)
    if (stars[i][0] > s.x && stars[i][1] > s.y + 50 && !s.got.includes(i)) return true;
  const things = s.level.things;
  for (let i = s.ti; i < things.length && things[i][1] < far; i++)
    if (things[i][0] === BUG && things[i][1] > s.x) return true;
  return false;
}

function busy(s: State) {
  const things = s.level.things;
  const far = s.x + s.speed * AHEAD;
  for (let i = s.ti; i < things.length; i++) {
    const o = things[i];
    if (o[1] > far) return false;
    if (o[1] + o[3] < s.x - 10 || o[0] === LEDGE || o[0] === BUBBLE || o[0] === PAD) continue;
    if (o[0] === ROCK && o[2] + o[4] <= s.y) continue;
    if (o[0] === GAP || !s.used.includes(i)) return true;
  }
  return false;
}

export function pilot(s: State): Input | null {
  const say = (down: boolean): Input | null => (down === s.held ? null : down ? 'down' : 'up');
  if (s.ground) {
    if (s.held) return 'up';
    if (s.t % 2) return null;
    if (s.t % 4 === 0 && tempting(s)) {
      const worth = (c: State, k: number) => (trial(c, GROUND[k], false, 60) >= 60 ? gain : -1);
      const base = worth(s, 0);
      let top = base;
      for (const k of [1, 2, 3]) top = Math.max(top, worth(s, k));
      if (top > base && top > 0) {
        const later = copy(s);
        for (let i = 0; i < 4; i++) step(later, []);
        let wait = -1;
        if (later.ground && later.hearts === s.hearts)
          for (const k of [1, 2, 3]) wait = Math.max(wait, worth(later, k));
        if (wait < top) return 'down';
      }
    }
    if (!busy(s)) return null;
    // Keep running while waiting a little longer is still safe.
    const idle = trial(s, GROUND[0], false, 40);
    if (idle >= 40) return null;
    const later = copy(s);
    later.si = later.level.stars.length;
    for (let i = 0; i < 6; i++) step(later, []);
    if (later.hearts === s.hearts && later.ground) {
      for (let k = 1; k < 6; k++) if (trial(later, GROUND[k], false, AHEAD) >= AHEAD) return null;
    }
    for (let k = 1; k < GROUND.length; k++)
      if (trial(s, GROUND[k], false, AHEAD) >= AHEAD) return 'down';
    return null;
  }
  if (s.coyote > 0 && busy(s)) {
    if (trial(s, GROUND[0], false, 50) < 50) return say(true);
  }
  if (s.t % 3) return null;
  // Prefer carrying on as is.
  const keep = s.held ? 1 : 0;
  const order = s.air > 0 ? [keep, 1 - keep, 2, 3, 4, 5, 6] : [keep, 1 - keep];
  let best = -1;
  let pick = keep;
  for (const k of order) {
    if (!s.air && k === 1 && !s.wings) continue;
    if (s.air && k === 1 && !s.cut && !s.wings) continue;
    gain = 0;
    const got = trial(s, AIR[k], true, AHEAD) + gain * 2;
    if (got > best + (best >= AHEAD ? 1 : 0)) {
      best = got;
      pick = k;
    }
  }
  if (pick === 2 || pick === 3) return s.held ? 'up' : 'down';
  return say(pick === 1);
}
