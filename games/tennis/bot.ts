import { type Seat, type Strength, toPad } from 'zolvery';
import {
  arrival,
  at,
  depth,
  FRONT,
  HOME,
  INSIDE,
  MID,
  RATE,
  REACH,
  RUN,
  type State,
  side,
  WIDE,
} from './court';

const SKILL = {
  easy: { speed: 0.7, miss: 46, react: 22, power: 0.1, sharp: 0.35 },
  medium: { speed: 0.86, miss: 34, react: 15, power: 0.3, sharp: 0.6 },
  hard: { speed: 0.96, miss: 28, react: 11, power: 0.45, sharp: 0.8 },
};

export function choose(s: State, seat: Seat, strength: Strength) {
  const k = SKILL[strength];
  const p = s.p[seat];
  const o = s.p[1 - seat];
  const [miss, pick, push] = s.luck;
  // Points no further than one step away, to run at less than full speed.
  const toward = (x: number, y: number, speed = k.speed) => {
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const f = d < 0.5 ? 0 : Math.min(1, ((RUN / RATE) * speed) / d);
    return toPad({ x: p.x + dx * f, y: p.y + dy * f, pointing: true });
  };

  if (s.phase === 'pause') return toward(p.x, p.y);
  if (s.phase === 'serve') {
    if (seat !== s.server) return toward(p.x, p.y);
    return toward(p.x, MID + side(s) * (30 + pick * (WIDE - 60)), 0.6);
  }
  if (s.by === seat || !s.good)
    return toward(at(seat, HOME), MID + (s.spot[1] - MID) * 0.2, k.speed * 0.6);
  if (o.hit < k.react) return toward(p.x, p.y);

  let gx = at(seat, depth(seat, s.meet[0]) + FRONT);
  let gy = s.meet[1];
  if (push < k.power && s.hits > 1 && Math.abs(gy - p.y) < 120) {
    gx = at(seat, INSIDE - 30);
    gy = arrival(s, seat);
  }
  const open = Math.abs(o.y - MID) < 20 ? (miss < 0 ? -1 : 1) : o.y < MID ? 1 : -1;
  const dir = pick < k.sharp ? open : 0;
  const tired = 1 + Math.min(1.4, s.hits / 7) + (s.hard ? 0.4 : 0);
  return toward(gx, gy - dir * REACH * 0.5 + miss * k.miss * tired);
}
