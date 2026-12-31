import { touch } from './flipper';
import { LAUNCH, type State, TAP_LEFT, TAP_RIGHT } from './play';
import { FLIPPERS, MID, R } from './table';

/** Plays by flipping whenever the ball comes down onto a flipper. */
export function pilot(s: State): number | null {
  if (s.mode === 'ready') return s.age > 10 ? LAUNCH : null;
  if (s.mode !== 'live') return null;
  const b = s.ball;
  if (b.y < 470 || b.vy < -100) return null;
  const i = b.x < MID ? 0 : 1;
  if (s.swing[i] > 0) return null;
  const k = touch(FLIPPERS[i], 0, b.x + b.vx * 0.03, b.y + b.vy * 0.03, R);
  const spot = 0.2 + ((s.t * 7) % 13) / 20;
  if (k.gap < 14 && k.along > spot) return i ? TAP_RIGHT : TAP_LEFT;
  return null;
}
