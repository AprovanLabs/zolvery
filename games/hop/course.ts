// Hop's simulation, one step at a time.
import type { Random } from 'zolvery';
import {
  BOUNCE,
  type Flight,
  flight,
  fly,
  HOLD,
  HOP,
  JUMP,
  LENGTH,
  launch,
  SIZE,
  SPRING,
  speedAt,
  ZONE,
} from './body';
import {
  BEE,
  BUBBLE,
  BUG,
  GAP,
  glideOf,
  LEDGE,
  type Level,
  makeLevel,
  PAD,
  PAD_REACH,
  ROCK,
  THORN,
  type Thing,
  TWISTS,
  type Twist,
} from './level';

export const HEARTS = 3;
export const POINTS = { star: 20, bounce: 50, bubble: 20, close: 10, heart: 250, finish: 500 };
export const TOP_COMBO = 5;
/** Steps of safety after a hit. */
export const SAFE = 100;
const COYOTE = 7;
const BUFFER = 8;
const DEEP = -90;
export const CATCH = 32;
export const BUBBLE_R = 40;

export type Input = 'down' | 'up';
export type Moment =
  | 'jump'
  | 'hop'
  | 'land'
  | 'spring'
  | 'bounce'
  | 'bubble'
  | 'star'
  | 'combo'
  | 'close'
  | 'hurt'
  | 'drop'
  | 'zone'
  | 'finish';

export interface State extends Flight {
  level: Level;
  twist: Twist;
  x: number;
  speed: number;
  t: number;
  ground: boolean;
  air: number;
  held: boolean;
  coyote: number;
  buffer: number;
  hearts: number;
  safe: number;
  /** First thing and first star still in play. */
  ti: number;
  si: number;
  /** Things used up and stars caught, among those near the runner. */
  used: number[];
  got: number[];
  /** Progress in the groups of stars being collected: [group, missed]. */
  open: [number, number][];
  combo: number;
  count: number;
  bounces: number;
  bonus: number;
  clear: number;
  over: '' | 'crash' | 'fall' | 'finish';
  /** What happened on the latest step, for the view. */
  now: Moment[];
  won: number;
  /** The thing last touched, for the view. */
  hit: number;
}

export const metres = (s: State) => Math.floor(s.x / 40);
export const score = (s: State) => metres(s) + s.bonus;
export const zoneOf = (s: State) => Math.min(s.level.lands.length - 1, Math.floor(s.t / ZONE));

export function begin(level: Level, twist: Twist = 'none'): State {
  return {
    ...flight(0, glideOf(twist)),
    level,
    twist,
    x: 0,
    speed: speedAt(0),
    t: 0,
    ground: true,
    air: 1,
    held: false,
    coyote: 0,
    buffer: 0,
    hearts: HEARTS,
    safe: 0,
    ti: 0,
    si: 0,
    used: [],
    got: [],
    open: [],
    combo: 0,
    count: 0,
    bounces: 0,
    bonus: 0,
    clear: 999,
    over: '',
    now: [],
    won: 0,
    hit: -1,
  };
}

export function create(r: Random, daily = false): State {
  const twist = daily ? r.pick(TWISTS) : 'none';
  return begin(makeLevel(r, twist), twist);
}

const right = (t: Thing) => t[1] + t[3];

/** The highest footing under `x` that feet at `low` can stand on. */
export function floorAt(things: Thing[], from: number, x: number, low: number) {
  let floor = low >= -16 ? 0 : -1e9;
  for (let i = from; i < things.length; i++) {
    const o = things[i];
    if (o[1] > x + 10) break;
    if (o[0] === GAP && x - 8 > o[1] && x + 8 < o[1] + o[3]) floor = -1e9;
  }
  for (let i = from; i < things.length; i++) {
    const o = things[i];
    if (o[1] > x + 10) break;
    if (o[0] !== ROCK && o[0] !== LEDGE) continue;
    const inset = o[0] === LEDGE ? 6 : 8;
    if (x + inset <= o[1] || x - inset >= o[1] + o[3]) continue;
    const top = o[2] + o[4];
    const slack = o[0] === LEDGE ? 0.5 : 10;
    if (low >= top - slack && top > floor) floor = top;
  }
  return floor;
}

function win(s: State, points: number) {
  s.bonus += points;
  s.won += points;
}

function take(s: State, vy: number, hold: number, cut: boolean, wings: boolean) {
  launch(s, vy, hold, cut, wings);
  s.ground = false;
  s.coyote = 0;
  s.buffer = 0;
}

function jump(s: State) {
  take(s, JUMP, HOLD, true, false);
  s.now.push('jump');
}

function refill(s: State) {
  s.air = 1;
  s.glide = glideOf(s.twist);
}

function hurt(s: State, i: number, fell: boolean) {
  s.hearts--;
  s.combo = 0;
  s.hit = i;
  s.clear = 999;
  if (s.hearts <= 0) {
    s.over = fell ? 'fall' : 'crash';
    s.now.push(fell ? 'drop' : 'hurt');
    return;
  }
  s.safe = SAFE;
  refill(s);
  if (fell) {
    // Carried back up out of the gap.
    s.y = -40;
    take(s, 17, 0, false, false);
    s.now.push('drop');
  } else {
    take(s, 9, 0, false, false);
    s.now.push('hurt');
  }
}

function settle(s: State, group: number, i: number, caught: boolean) {
  let g = s.open.find((o) => o[0] === group);
  if (!g) {
    g = [group, 0];
    s.open.push(g);
  }
  if (caught) {
    s.count++;
    win(s, POINTS.star);
    s.now.push('star');
  } else {
    g[1] = 1;
    s.combo = 0;
  }
  const stars = s.level.stars;
  for (let j = s.si; j < stars.length && stars[j][0] < s.x + 1500; j++)
    if (j !== i && stars[j][2] === group && !s.got.includes(j)) return;
  s.open.splice(s.open.indexOf(g), 1);
  if (g[1]) return;
  s.combo = Math.min(TOP_COMBO, s.combo + 1);
  win(s, POINTS.star * s.combo * (s.twist === 'starry' ? 2 : 1));
  s.now.push('combo');
}

export function step(s: State, inputs: readonly unknown[]) {
  if (s.over) return;
  if (s.now.length) s.now = [];
  s.won = 0;
  s.t++;
  s.speed = speedAt(s.t);
  if (s.t % ZONE === 0 && s.t < LENGTH) s.now.push('zone');
  if (s.safe > 0) s.safe--;
  const things = s.level.things;

  for (const i of inputs) {
    if (i === 'down') {
      s.held = true;
      if (s.ground || s.coyote > 0) jump(s);
      else if (s.air > 0) {
        s.air--;
        take(s, HOP, HOLD, true, true);
        s.now.push('hop');
      } else {
        // Just above the ground a press is an early jump; higher up it glides.
        const under = floorAt(things, s.ti, s.x, s.y);
        if (s.vy < 0 && s.y - under < 50) s.buffer = BUFFER;
        else s.wings = true;
      }
    } else if (i === 'up') s.held = false;
  }

  const was = s.x;
  const low = s.y;
  s.x += s.speed;

  if (!s.ground) {
    fly(s, s.held);
    if (s.coyote > 0) s.coyote--;
    if (s.buffer > 0) s.buffer--;
  }

  const floor = floorAt(things, s.ti, s.x, low);
  if (s.ground) {
    if (floor < s.y - 0.5) {
      take(s, 0, 0, false, false);
      s.coyote = COYOTE;
    } else s.y = floor;
  } else if (s.vy <= 0 && s.y <= floor) {
    const soon = s.buffer > 0;
    s.y = floor;
    take(s, 0, 0, false, false);
    s.ground = true;
    refill(s);
    s.now.push('land');
    if (soon) jump(s);
  }
  if (s.y < DEEP) {
    hurt(s, -1, true);
    if (s.over) return;
  }

  const l = s.x - 11;
  const r = s.x + 11;
  const b = s.y + 3;
  const tp = s.y + SIZE - 6;
  const cy = s.y + SIZE / 2;
  for (let i = s.ti; i < things.length; i++) {
    const o = things[i];
    const kind = o[0];
    const ox = o[1];
    if (ox > s.x + 60) break;
    if (kind === GAP || kind === LEDGE || ox + o[3] < s.x - 60) continue;
    const oy = o[2];
    const top = oy + o[4];

    if (kind === BUBBLE) {
      const dx = ox - s.x;
      const dy = oy - cy;
      if (dx * dx + dy * dy < BUBBLE_R * BUBBLE_R && !s.used.includes(i)) {
        s.used.push(i);
        s.hit = i;
        refill(s);
        take(s, Math.max(s.vy, 8), 0, false, true);
        win(s, POINTS.bubble * (s.twist === 'breezy' ? 3 : 1));
        s.now.push('bubble');
      }
      continue;
    }
    if (kind === PAD) {
      if (s.x >= ox + 6 && s.x <= ox + o[3] && s.y < oy + PAD_REACH && !s.used.includes(i)) {
        s.used.push(i);
        s.hit = i;
        refill(s);
        take(s, SPRING, 0, false, true);
        if (s.twist === 'bouncy') win(s, POINTS.bounce);
        s.now.push('spring');
      }
      continue;
    }
    if (kind === BUG) {
      if (s.used.includes(i)) continue;
      if (s.vy < 0 && r + 6 > ox && l - 6 < ox + o[3] && low >= top - 14 && s.y <= top + 2) {
        s.used.push(i);
        s.hit = i;
        s.y = Math.max(s.y, top - 6);
        refill(s);
        s.bounces++;
        take(s, BOUNCE, 10, false, true);
        if (!s.held) s.hold = 0;
        win(s, POINTS.bounce * (s.twist === 'buggy' ? 2 : 1));
        s.now.push('bounce');
        continue;
      }
    }

    const pad = kind === THORN ? 7 : kind === ROCK ? 3 : 6;
    const ol = ox + pad;
    const or = ox + o[3] - pad;
    const ob = kind === BEE ? oy + 5 : oy;
    const ot = top - (kind === THORN ? 8 : kind === ROCK ? 10 : 6);
    if (r > ol && l < or) {
      if (tp > ob && b < ot) {
        if (s.safe > 0) {
          // Lifted onto a wall met while recovering.
          if (kind === ROCK) {
            s.y = Math.min(top, s.y + 14);
            if (s.vy < 2 && s.y < top) s.vy = 2;
            if (s.y >= top) s.vy = 0;
            s.ground = false;
          }
          continue;
        }
        if (kind === BUG) s.used.push(i);
        hurt(s, i, false);
        if (s.over) return;
        continue;
      }
      if (kind !== ROCK) {
        const gap = b >= ot ? b - ot : ob - tp;
        if (gap < s.clear) s.clear = gap;
      }
    }
    if (kind !== ROCK && was <= or && s.x > or) {
      if (s.clear < 12 && !s.ground && s.safe === 0) {
        win(s, POINTS.close);
        s.now.push('close');
      }
      s.clear = 999;
    }
  }

  const stars = s.level.stars;
  for (let i = s.si; i < stars.length; i++) {
    const st = stars[i];
    const dx = st[0] - s.x;
    if (dx > CATCH) break;
    if (s.got.includes(i)) continue;
    const dy = st[1] - (s.y + SIZE / 2);
    const caught = dx * dx + dy * dy < CATCH * CATCH;
    if (!caught && dx >= -CATCH) continue;
    s.got.push(i);
    settle(s, st[2], i, caught);
  }
  while (s.si < stars.length && s.got.includes(s.si)) {
    s.got.splice(s.got.indexOf(s.si), 1);
    s.si++;
  }
  while (s.ti < things.length && right(things[s.ti]) < s.x - 400) s.ti++;
  if (s.used.length && s.used[0] < s.ti) s.used = s.used.filter((i) => i >= s.ti);

  if (s.t >= LENGTH) {
    s.over = 'finish';
    win(s, POINTS.finish + POINTS.heart * s.hearts);
    s.now.push('finish');
  }
}
