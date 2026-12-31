import { clampTo, type Seat, type Strength, toPad } from 'zolvery';
import { crossing, faceOf, H, HALF, R, type State, W, way } from './court';

const SKILL = {
  easy: { speed: 0.5, miss: 105, see: 0.45, aim: 0.2 },
  medium: { speed: 0.66, miss: 78, see: 0.62, aim: 0.45 },
  hard: { speed: 0.86, miss: 52, see: 0.85, aim: 0.65 },
};

export function choose(s: State, seat: Seat, strength: Strength) {
  const k = SKILL[strength];
  const b = s.ball;
  const y = s.pads[seat];
  let goal = H / 2 + (b.y - H / 2) * 0.3;
  const coming = b.vx * way(seat) < 0;
  const far = Math.abs(b.x - faceOf(seat)) / W;
  if (coming && far < k.see) {
    const at = crossing(b, faceOf(seat) + way(seat) * R);
    // Hit with an edge to send the ball away from the other paddle.
    const lean = s.pads[1 - seat] < H / 2 ? -1 : 1;
    // Long, fast rallies wear anyone down.
    const tired = 1 + Math.min(1, s.hits / 14);
    goal = at + lean * k.aim * HALF + s.miss * k.miss * tired;
  } else if (coming) goal = b.y;
  const most = coming ? k.speed : k.speed * 0.6;
  return toPad({ y: clampTo((goal - y) / 30, -most, most) });
}
