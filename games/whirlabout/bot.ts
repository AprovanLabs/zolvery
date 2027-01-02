import {
  clampTo,
  freePad,
  gapBetween as gap,
  gapToLine,
  type PadInput,
  type Seat,
  type SportSpot,
  type Strength,
} from 'zolvery';
import { CX, clear, H, MID, route, stand, W } from './arenas';
import {
  action,
  armed,
  BUBBLE,
  BURST_R,
  CALM,
  chance,
  creep,
  GIANT,
  groundOf,
  hitOf,
  incoming,
  live,
  type State,
  SWAT,
  sees,
  sport,
  threat,
  ZIP_FAR,
} from './play';

interface Skill {
  speed: number;
  /** Steps before throwing after a catch. */
  think: number;
  /** Steps a throw flies before it is noticed. */
  react: number;
  dodge: number;
  block: number;
  /** How readily it swats a rival up close. */
  grab: number;
  /** How far it likes to throw from. */
  far: number;
  /** Chance of recalling early and of a quick throw. */
  smart: number;
  greed: number;
  /** How readily it dashes through a rival. */
  zip: number;
}

const SKILL: Record<Strength, Skill> = {
  easy: {
    speed: 0.84,
    think: 90,
    react: 13,
    dodge: 0.62,
    block: 0.12,
    grab: 0.03,
    far: 310,
    smart: 0.3,
    greed: 0.5,
    zip: 0.12,
  },
  medium: {
    speed: 0.89,
    think: 72,
    react: 12,
    dodge: 0.68,
    block: 0.2,
    grab: 0.05,
    far: 300,
    smart: 0.5,
    greed: 0.7,
    zip: 0.28,
  },
  hard: {
    speed: 0.94,
    think: 52,
    react: 11,
    dodge: 0.74,
    block: 0.3,
    grab: 0.08,
    far: 270,
    smart: 0.7,
    greed: 0.85,
    zip: 0.45,
  },
};

function inside(s: State, x: number, y: number): SportSpot {
  const [cx, cy] = creep(s);
  const room = s.rt > CALM - 120 ? 70 : 40;
  const ix = Math.min(CX - 20, cx + room);
  const iy = Math.min(MID - 20, cy + room);
  return stand(groundOf(s), clampTo(x, ix, W - ix), clampTo(y, iy, H - iy));
}

/** The rival a computer player goes after. */
function quarry(s: State, i: number, k: Skill) {
  const p = s.p[i];
  let best = -1;
  let top = Infinity;
  for (const j of sport.foes(s, i)) {
    let v = gap(p, s.p[j]) + chance(s.h[i].l, j + 3) * 120;
    if (!armed(s, j)) v -= 120 * k.smart;
    if (s.h[j].b) v += 100 * k.smart;
    if (v < top) {
      top = v;
      best = j;
    }
  }
  return best;
}

export function choose(s: State, seat: Seat, strength: Strength): PadInput | null {
  const t = s.seats[seat];
  const p = s.p[seat];
  const h = s.h[seat];
  if (s.phase !== 'play' || s.over || p.out) return freePad(t, 0, 0);
  const k = SKILL[strength] ?? SKILL.medium;
  const g = groundOf(s);
  const go = (to: SportSpot, speed = k.speed, act?: 'main' | 'alt') => {
    const via = route(g, p, to);
    const d = gap(p, via);
    if (d < 6) return freePad(t, 0, 0, act);
    const m = (Math.min(1, d / 40) * speed) / d;
    return freePad(t, (via.x - p.x) * m, (via.y - p.y) * m, act);
  };

  // Step out of the way.
  const danger = threat(s, seat, 14);
  if (danger && danger.soon < 30) {
    const b = danger.ball;
    const seen = b.leg !== 1 || b.n >= k.react;
    if (seen && chance(b.l, seat) < k.dodge) {
      const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      let nx = -b.vy / v;
      let ny = b.vx / v;
      const side = (p.x - b.x) * nx + (p.y - b.y) * ny;
      if (side < 0) {
        nx = -nx;
        ny = -ny;
      }
      let to = inside(s, p.x + nx * 120, p.y + ny * 120);
      if (gap(p, to) < 60 || !clear(g, p, to)) to = inside(s, p.x - nx * 120, p.y - ny * 120);
      const dx = to.x - p.x;
      const dy = to.y - p.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (
        armed(s, seat) &&
        h.w === 0 &&
        p.cool === 0 &&
        b.k !== GIANT &&
        danger.soon < 12 &&
        chance(b.l, seat + 20) < k.block &&
        action(s, seat) === 'Swat'
      )
        return freePad(t, 0, 0, 'main');
      const dash = p.rest === 0 && danger.soon < 14 && chance(b.l, seat + 40) < 0.4 + k.smart * 0.6;
      return freePad(t, dx / d, dy / d, dash ? 'alt' : null);
    }
  }
  for (const [x, y, o, left] of s.boom) {
    if (o === seat || left <= 0) continue;
    const d = gap(p, { x, y });
    if (d < BURST_R + 30 && chance(x + y, seat) < k.dodge + 0.2) {
      const to = inside(s, p.x + ((p.x - x) / (d || 1)) * 140, p.y + ((p.y - y) / (d || 1)) * 140);
      return go(to, 1, p.rest === 0 && k.smart > 0.4 ? 'alt' : undefined);
    }
  }

  const j = quarry(s, seat, k);
  if (j < 0) return freePad(t, 0, 0);
  const q = s.p[j];
  const d = gap(p, q) || 1;
  const ux = (q.x - p.x) / d;
  const uy = (q.y - p.y) / d;
  const beat = Math.floor((s.rt + seat * 23) / 80);
  const turn = chance(h.l + beat * 7, seat) < 0.5 ? -1 : 1;

  // Meet a dash coming this way.
  const dasher = incoming(s, seat);
  if (dasher >= 0) {
    const o = s.p[dasher];
    const e = gap(p, o) || 1;
    if (chance(s.h[dasher].l + Math.floor(s.t / 40), seat + 90) < k.dodge * 0.6) {
      if (h.w === 0 && h.a === 0 && p.cool === 0 && action(s, seat) === 'Swat')
        return freePad(t, 0, 0, 'main');
      if (p.rest === 0) return freePad(t, (o.x - p.x) / e, (o.y - p.y) / e, 'alt');
    }
  }

  // The opening of a round gets a breath, longer in a crowd.
  const opening = s.rt < k.think * 0.6 + s.p.length * 18 + chance(h.l, 61) * 50 && h.c >= s.rt - 1;

  // Dash through a rival in reach, likelier when they can't answer.
  const weak = !armed(s, j) || s.h[j].w < 0 || s.h[j].a > 0;
  const wants =
    p.rest === 0 &&
    p.dash === 0 &&
    !opening &&
    q.dash === 0 &&
    chance(h.l + beat * 31, seat + 50) < k.zip * (weak ? 1.1 : 0.25) * (s.p.length > 2 ? 1 : 0.9);
  if (wants && d < ZIP_FAR - 10 && d > 60 && (s.rt + seat) % 10 === 0 && clear(g, p, q, 10))
    return freePad(t, ux, uy, 'alt');

  // Up close, swat.
  if (armed(s, seat) && h.w === 0 && p.cool === 0 && action(s, seat) === 'Swat') {
    const near = sport.nearest(s, seat);
    if (gap(p, s.p[near]) < SWAT && chance(s.rt * 13 + h.l, seat) < k.grab * 2)
      return freePad(t, ux, uy, 'main');
  }

  // Fetch a power-up.
  let gift: SportSpot | null = null;
  let near = 420 * k.greed + 60;
  for (const a of s.gifts.at) {
    if (a.k < 0 || (a.k === BUBBLE ? h.b : h.k >= 0)) continue;
    const e = gap(p, a);
    if (e < near) {
      near = e;
      gift = a;
    }
  }

  if (!armed(s, seat)) {
    const b = s.f[seat];
    let act: 'main' | undefined;
    if (live(b) && (b.leg === 2 || (b.leg === 1 && b.n > 12)) && chance(b.l, 77) < k.smart) {
      const passed = (q.x - b.x) * b.vx + (q.y - b.y) * b.vy < 0;
      const crosses = sport.foes(s, seat).some((n) => gapToLine(s.p[n], b, p) < hitOf(b) + 10);
      if ((b.leg === 2 || passed) && (crosses || (b.leg === 2 && b.n > 4))) act = 'main';
    }
    if (gift && d > 200) return go(gift, k.speed, act);
    // Swing wide so the way back crosses the rival, and keep away while empty-handed.
    const back = d < 220 ? -90 : 0;
    const swing = 110 * turn * (0.4 + k.smart);
    return go(inside(s, p.x + ux * back - uy * swing, p.y + uy * back + ux * swing), k.speed, act);
  }

  const ready = h.w === 0 && h.a === 0 && p.cool === 0;
  const wait = k.think * (0.6 + chance(h.l, 5) * 0.8);
  const quick = h.q > 0 && h.c > 6 && chance(h.l, 9) < k.smart * 0.6;
  const open = !armed(s, j) && h.c > wait * (1 - k.smart * 0.6);
  const pressed = d < 170 && h.c > wait * (1 - k.smart * 0.7);
  if (
    ready &&
    !opening &&
    d < k.far + 60 &&
    (h.c > wait || quick || open || pressed) &&
    sees(s, seat, j)
  ) {
    if (action(s, seat) === 'Throw') {
      // Pushing toward the rival picks them out.
      return freePad(t, ux, uy, 'main');
    }
  }

  if (gift)
    return go(
      gift,
      k.speed,
      p.rest === 0 && near > 200 && near < 260 && k.smart > 0.6 && s.rt % 30 === 0
        ? 'alt'
        : undefined,
    );

  if (!sees(s, seat, j) || d > k.far) return go(inside(s, q.x, q.y));
  const want =
    wants && d < 240
      ? 112
      : armed(s, j) || (k.smart < 0.4 && chance(h.l, 13) < 0.5)
        ? k.far * 0.75
        : 120;
  const along = clampTo(d - want, -80, 80);
  return go(inside(s, p.x + ux * along - uy * 90 * turn, p.y + uy * along + ux * 90 * turn));
}
