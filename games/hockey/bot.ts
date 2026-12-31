import { clampTo, type Seat, type Strength, toPad } from 'zolvery';
import {
  at,
  depth,
  dist,
  H,
  isQuick,
  LINE,
  lane,
  MID,
  meet,
  type State,
  space,
  target,
  teamOf,
  W,
  way,
} from './rink';

const SKILL = {
  easy: {
    speed: 0.8,
    chase: 0.7,
    think: 45,
    range: 380,
    check: 0.15,
    quick: 0.4,
    smart: 0.5,
    guard: 60,
  },
  medium: {
    speed: 0.88,
    chase: 0.8,
    think: 30,
    range: 340,
    check: 0.25,
    quick: 0.65,
    smart: 0.7,
    guard: 40,
  },
  hard: {
    speed: 0.96,
    chase: 0.92,
    think: 20,
    range: 310,
    check: 0.5,
    quick: 0.85,
    smart: 0.9,
    guard: 25,
  },
};

export function choose(s: State, seat: Seat, strength: Strength) {
  const k = SKILL[strength];
  const t = s.team[seat];
  const p = s.p[t.on];
  const [miss, pick, push] = s.luck;
  const taps = s.taps[seat];
  const altTaps = s.alts[seat];
  const go = (x: number, y: number, speed = k.speed, act = 0) => {
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const f = d < 4 ? 0 : (speed * Math.min(1, d / 30)) / d;
    return toPad({
      x: dx * f,
      y: dy * f,
      taps: act === 1 ? taps + 1 : taps,
      altTaps: act === 2 ? altTaps + 1 : altTaps,
    });
  };
  // Pointing at a place and pressing aims a shot or a pass there.
  const aimAt = (x: number, y: number, act: number) =>
    toPad({
      x,
      y,
      pointing: true,
      taps: act === 1 ? taps + 1 : taps,
      altTaps: act === 2 ? altTaps + 1 : altTaps,
    });

  if (s.phase !== 'play') return go(p.x, p.y);
  const gx = target(seat);

  if (s.has === t.on) {
    const far = dist(p.x, p.y, gx, MID);
    const out = W - LINE - depth(seat, p.x);
    const angle = Math.abs(p.y - MID) / Math.max(60, out);
    const open = lane(s, seat, p.x, p.y, gx, MID);
    const room = space(s, seat, p.x, p.y);
    const keeper = s.k[1 - seat];
    const smart = pick < k.smart;
    // Weaker players sometimes shoot at the goalie's side.
    const fire = () =>
      smart ? go(p.x, p.y, 0, 1) : aimAt(gx, MID + (keeper.y < MID ? -50 : 50), 1);

    if (isQuick(s) && s.age >= 4 && far < k.range + 40 && angle < 1.6 && push < k.quick)
      return fire();

    // Look for a better placed teammate.
    let mate = -1;
    let top = 0;
    for (let i = seat * 3; i < seat * 3 + 3; i++) {
      if (i === s.has) continue;
      const q = s.p[i];
      const clear = lane(s, seat, p.x, p.y, q.x, q.y);
      if (clear < (smart ? 45 : 25)) continue;
      const gain = (q.x - p.x) * way(seat);
      const v =
        gain * 0.6 +
        Math.min(200, space(s, seat, q.x, q.y)) -
        Math.min(200, room) +
        (Math.abs(q.y - p.y) > 150 && far < 450 ? 90 : 0);
      if (v > top) {
        top = v;
        mate = i;
      }
    }
    const ready = s.age >= k.think;
    const inRange = far < k.range && angle < 1.5 && out > 90;
    if (ready && inRange && (open > 30 || !smart || s.age > 150)) return fire();
    if (ready && mate >= 0 && s.age % 10 === 0) {
      const want = room < 100 ? 20 : s.age > 90 ? 40 : 140;
      if (top > want) return aimAt(s.p[mate].x, s.p[mate].y, 2);
    }
    if (s.age > 240 && far < 600) return fire();

    // Carry toward the slot, bending around the nearest defender.
    let x = at(1 - seat, LINE + 170);
    let y = MID + miss * 90;
    let near = 160;
    for (let i = (1 - seat) * 3; i < (1 - seat) * 3 + 3; i++) {
      const q = s.p[i];
      const d = dist(p.x, p.y, q.x, q.y);
      if (d < near && (q.x - p.x) * way(seat) > -20) {
        near = d;
        const away = p.y < q.y ? -1 : 1;
        const flip = p.y < 110 ? 1 : p.y > H - 110 ? -1 : away;
        y = p.y + flip * 140;
        x = p.x + way(seat) * 120;
      }
    }
    return go(x, clampTo(y, 60, H - 60));
  }

  if (s.has >= 0 && teamOf(s.has) !== seat) {
    const c = s.p[s.has];
    const d = dist(p.x, p.y, c.x, c.y);
    if (s.age < k.think / 2) return go(p.x, p.y);
    if (d < 100 && p.rest === 0 && s.safe === 0 && s.age % 30 === 0 && push < k.check)
      return go(c.x, c.y, k.speed, 1);
    const home = at(seat, LINE);
    const e = dist(c.x, c.y, home, MID) || 1;
    const back = d > 140 ? k.guard + 30 : 0;
    return go(
      c.x + c.vx * 0.25 + ((home - c.x) / e) * back,
      c.y + c.vy * 0.25 + ((MID - c.y) / e) * back + miss * k.guard * 0.5,
      k.chase,
    );
  }

  if (s.flight === 'pass' && s.side !== seat) {
    const q = s.p[s.recv];
    return go(q.x + (at(seat, LINE) - q.x) * 0.1, q.y);
  }
  if (s.flight && s.flight !== 'pass') return go(at(1 - seat, LINE + 200), MID + miss * 80);
  const [x, y] = meet(s, p);
  return go(x, y);
}
