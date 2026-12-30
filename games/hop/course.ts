// Hop's simulation. Distances are in course units, heights rise from the
// ground, and time is counted in steps. Only + - * / so every engine agrees.
import type { Random } from 'zolvery';

export const RATE = 60;
/** A full run lasts two minutes. */
export const LENGTH = 120 * RATE;
export const SIZE = 30;
export const FINISH_BONUS = 500;
export const STAR = 25;
export const CLOSE = 10;
export const TOP_COMBO = 5;

export const GRAVITY = 0.95;
const FLOAT = 0.5;
const JUMP = 12;
const HOP = 11;
const HOLD = 14;
/** Even a tap floats this long. */
const TAP = 4;
export const FALL = 16;
const COYOTE = 6;
const BUFFER = 8;
const AHEAD = 900;
const BEHIND = 300;

/** Total length of the course. */
export const COURSE = 5 * LENGTH + (4.5 * (LENGTH + 1)) / 2;

export type Input = 'down' | 'up';

export type Kind = 'block' | 'spikes' | 'ledge' | 'flyer' | 'gap';

export interface Thing {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Star {
  id: number;
  x: number;
  y: number;
  /** Stars of one group build a combo together. */
  group: number;
}

export type Moment = 'jump' | 'hop' | 'land' | 'star' | 'combo' | 'close' | 'crash' | 'finish';

export interface State {
  x: number;
  y: number;
  vy: number;
  speed: number;
  t: number;
  ground: boolean;
  /** Air hops left. */
  air: number;
  held: boolean;
  hold: number;
  coyote: number;
  buffer: number;
  things: Thing[];
  stars: Star[];
  /** Where the next piece of the course starts. */
  next: number;
  id: number;
  group: number;
  /** The group of stars being collected, and whether one was missed. */
  at: number;
  missed: boolean;
  combo: number;
  count: number;
  bonus: number;
  /** Nearest clearance over the thing being passed. */
  clear: number;
  over: '' | 'crash' | 'fall' | 'finish';
  /** What happened on the latest step, for the view. */
  now: Moment[];
  /** Points won on the latest step. */
  won: number;
}

export const speedAt = (t: number) => 5 + 4.5 * Math.min(1, t / LENGTH);
export const metres = (s: State) => Math.floor(s.x / 40);
export const score = (s: State) => metres(s) + s.bonus;

function add(s: State, kind: Kind, x: number, y: number, w: number, h: number) {
  s.things.push({ id: s.id++, kind, x, y, w, h });
}

function arc(s: State, cx: number, top: number, n: number, spread: number, drop: number) {
  const group = s.group++;
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    s.stars.push({ id: s.id++, x: cx + u * spread, y: top - drop * u * u, group });
  }
}

function line(s: State, x: number, y: number, n: number, gap: number) {
  const group = s.group++;
  for (let i = 0; i < n; i++) s.stars.push({ id: s.id++, x: x + i * gap, y, group });
}

/** Lays one piece of the course. Its shape depends only on chance and distance. */
function build(s: State, r: Random) {
  // Difficulty follows distance, which every player covers at the same pace.
  // Speed grows steadily with time, so distance gives the speed there.
  const v = Math.sqrt(25 + (9 * s.next) / LENGTH);
  const level = Math.min(1, (v - 5) / 4.5);
  const pick = r.int(0, level < 0.06 ? 3 : level < 0.2 ? 6 : 9);
  // Harder pieces get a run-up, so a long jump before them can land first.
  const lead = pick === 2 || pick === 4 || pick === 7 || pick === 8 ? 16 : pick === 5 ? 22 : 0;
  const x = s.next + Math.round(v * lead);
  // The last stretch before the finish is clear.
  if (x > COURSE - 900) {
    s.next = COURSE + AHEAD * 2;
    return;
  }
  let len = 0;
  let room = 0;
  switch (pick) {
    case 0: {
      // A crate.
      const h = r.int(34, 48);
      add(s, 'block', x, 0, 40, h);
      arc(s, x + 20, h + 62, 3, 50, 22);
      len = 40;
      break;
    }
    case 1: {
      // A row of spikes.
      const w = r.int(2, level < 0.3 ? 3 : 4) * 24;
      add(s, 'spikes', x, 0, w, 24);
      arc(s, x + w / 2, 100, 3, 60, 24);
      len = w;
      break;
    }
    case 2: {
      // A gap.
      const w = Math.round(v * r.int(13, 20));
      add(s, 'gap', x, 0, w, 0);
      arc(s, x + w / 2, 105, 3, w / 2, 26);
      len = w;
      room = 14;
      break;
    }
    case 3: {
      // A ledge with stars on top.
      const w = r.int(120, 170);
      const y = r.int(64, 80);
      add(s, 'ledge', x, y - 16, w, 16);
      line(s, x + 25, y + 26, 3, (w - 50) / 2);
      len = w;
      break;
    }
    case 4: {
      // A tall stack needs a long jump.
      const h = r.int(72, 88);
      add(s, 'block', x, 0, 44, h);
      arc(s, x + 22, h + 60, 3, 55, 26);
      len = 44;
      room = 14;
      break;
    }
    case 5: {
      // A flyer overhead: stay low. Extra room lets the runner land first.
      add(s, 'flyer', x, 70, 40, 28);
      line(s, x - 30, 18, 3, 50);
      len = 40;
      break;
    }
    case 6: {
      // Two crates, one after the other.
      const d = Math.round(v * 50);
      add(s, 'block', x, 0, 36, 40);
      add(s, 'block', x + d, 0, 36, 40);
      arc(s, x + 18, 105, 1, 0, 0);
      arc(s, x + d + 18, 105, 1, 0, 0);
      len = d + 36;
      break;
    }
    case 7: {
      // A wide chasm that takes both hops.
      const w = Math.round(v * r.int(32, 37));
      add(s, 'gap', x, 0, w, 0);
      arc(s, x + w / 2, 165, 5, w / 2 - 20, 60);
      len = w;
      room = 24;
      break;
    }
    case 8: {
      // A ledge over spikes.
      const w = Math.round(v * 30);
      add(s, 'spikes', x + 30, 0, w - 60, 24);
      add(s, 'ledge', x, 54, w, 16);
      line(s, x + 40, 96, 4, (w - 80) / 3);
      len = w;
      room = 14;
      break;
    }
    default: {
      // A low flyer: jump it.
      add(s, 'flyer', x, 14, 40, 28);
      arc(s, x + 20, 120, 3, 60, 26);
      len = 40;
    }
  }
  const rest = r.int(44, 64) - Math.round(level * 6) + room;
  s.next = x + len + Math.round(v * rest);
}

export function create(r: Random): State {
  const s: State = {
    x: 0,
    y: 0,
    vy: 0,
    speed: speedAt(0),
    t: 0,
    ground: true,
    air: 1,
    held: false,
    hold: 0,
    coyote: 0,
    buffer: 0,
    things: [],
    stars: [],
    next: 460,
    id: 1,
    group: 0,
    at: 0,
    missed: false,
    combo: 0,
    count: 0,
    bonus: 0,
    clear: 999,
    over: '',
    now: [],
    won: 0,
  };
  line(s, 180, 20, 3, 50);
  while (s.next < AHEAD) build(s, r);
  return s;
}

/** Whether there is ground under the runner at `x`. */
function floored(s: State, x: number) {
  for (const o of s.things) if (o.kind === 'gap' && x - 8 > o.x && x + 8 < o.x + o.w) return false;
  return true;
}

function win(s: State, points: number) {
  s.bonus += points;
  s.won += points;
}

function jump(s: State) {
  s.vy = JUMP;
  s.ground = false;
  s.coyote = 0;
  s.buffer = 0;
  s.hold = HOLD;
  s.now.push('jump');
}

function hop(s: State) {
  s.vy = HOP;
  s.air--;
  s.buffer = 0;
  s.hold = HOLD;
  s.now.push('hop');
}

function crash(s: State, how: 'crash' | 'fall') {
  s.over = how;
  s.now.push('crash');
}

/** A group collected whole raises the combo and pays a bonus. */
function settle(s: State, group: number, missed: boolean) {
  if (group !== s.at) {
    s.at = group;
    s.missed = false;
  }
  if (missed) {
    s.missed = true;
    s.combo = 0;
    return;
  }
  s.count++;
  win(s, STAR);
  s.now.push('star');
  for (const o of s.stars) if (o.group === group) return;
  if (s.missed) return;
  s.combo = Math.min(TOP_COMBO, s.combo + 1);
  win(s, STAR * s.combo);
  s.now.push('combo');
}

export function step(s: State, inputs: readonly unknown[], r: Random) {
  s.now = [];
  s.won = 0;
  s.t++;
  s.speed = speedAt(s.t);

  for (const i of inputs) {
    if (i === 'down') {
      s.held = true;
      if (s.ground || s.coyote > 0) jump(s);
      else if (s.air > 0) hop(s);
      else s.buffer = BUFFER;
    } else if (i === 'up') s.held = false;
  }

  const was = s.x;
  const low = s.y;
  s.x += s.speed;

  if (!s.ground) {
    if (!s.held && s.hold < HOLD - TAP) s.hold = 0;
    s.vy -= s.hold > 0 && s.vy > 0 ? FLOAT : GRAVITY;
    if (s.hold > 0) s.hold--;
    if (s.vy < -FALL) s.vy = -FALL;
    s.y += s.vy;
    if (s.coyote > 0) s.coyote--;
    if (s.buffer > 0) s.buffer--;
  }

  // Landing and support.
  // Clipping the far edge of a gap still counts as a landing.
  let floor = floored(s, s.x) && low >= -14 ? 0 : -1e9;
  for (const o of s.things) {
    if (o.kind !== 'ledge' && o.kind !== 'block') continue;
    const top = o.y + o.h;
    const inset = o.kind === 'ledge' ? 6 : 8;
    if (s.x + inset > o.x && s.x - inset < o.x + o.w && low >= top - (o.kind === 'block' ? 8 : 0.5))
      if (top > floor) floor = top;
  }
  if (s.ground) {
    if (floor < s.y - 0.5) {
      s.ground = false;
      s.vy = 0;
      s.coyote = COYOTE;
    }
  } else if (s.vy <= 0 && s.y <= floor) {
    s.y = floor;
    s.vy = 0;
    s.ground = true;
    s.air = 1;
    s.hold = 0;
    s.now.push('land');
    if (s.buffer > 0) jump(s);
  }
  if (s.y < -70) return crash(s, 'fall');

  // Collisions, with a forgiving box.
  const l = s.x - 10;
  const rt = s.x + 10;
  const b = s.y + 3;
  const tp = s.y + SIZE - 4;
  for (const o of s.things) {
    if (o.kind === 'gap' || o.kind === 'ledge') continue;
    const pad = o.kind === 'spikes' ? 7 : o.kind === 'flyer' ? 5 : 3;
    const ol = o.x + pad;
    const or = o.x + o.w - pad;
    const ob = o.y + (o.kind === 'flyer' ? 4 : 0);
    const ot = o.y + o.h - (o.kind === 'spikes' ? 8 : 4);
    if (rt > ol && l < or) {
      if (tp > ob && b < ot) return crash(s, 'crash');
      const gap = b >= ot ? b - ot : ob - tp;
      if (gap < s.clear) s.clear = gap;
    }
    if (was <= or && s.x > or) {
      if (s.clear < 14 && !s.ground) {
        win(s, CLOSE);
        s.now.push('close');
      }
      s.clear = 999;
    }
  }

  // Stars.
  const cy = s.y + SIZE / 2;
  for (let i = 0; i < s.stars.length; i++) {
    const st = s.stars[i];
    const dx = st.x - s.x;
    const dy = st.y - cy;
    const got = dx * dx + dy * dy < 30 * 30;
    if (!got && dx >= -40) continue;
    s.stars.splice(i--, 1);
    settle(s, st.group, !got);
  }

  while (s.things.length && s.things[0].x + s.things[0].w < s.x - BEHIND) s.things.shift();
  while (s.next < s.x + AHEAD) build(s, r);

  if (s.t >= LENGTH) {
    s.over = 'finish';
    win(s, FINISH_BONUS);
    s.now.push('finish');
  }
}
