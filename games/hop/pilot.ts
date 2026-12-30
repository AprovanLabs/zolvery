import { FALL, GRAVITY, type Input, type State, type Thing } from './course';

const danger = (o: Thing) => o.kind !== 'ledge' && !(o.kind === 'flyer' && o.y > 40);

/** Plays Hop by simple rules. Used to check that courses can be finished. */
export function pilot(s: State): Input | null {
  let o: Thing | undefined;
  for (const t of s.things) if (danger(t) && t.x + t.w > s.x - 6 && (!o || t.x < o.x)) o = t;
  if (!o) return s.held ? 'up' : null;
  const near = o;
  // A ledge over spikes is the way across.
  const ledge = s.things.find((t) => t.kind === 'ledge' && t.x === near.x - 30);
  const target = ledge ?? near;
  const d = target.x - s.x;
  const left = target.x + target.w - s.x;
  const top = target.kind === 'gap' ? 0 : target.y + target.h;

  if (s.ground) {
    if (s.held) return 'up';
    if (target.kind !== 'gap' && s.y >= top) return null;
    const lead = target.kind === 'gap' ? 2 : top > 60 ? 11 : 8;
    return d < s.speed * lead ? 'down' : null;
  }
  if (s.held) return s.vy > 0 ? null : 'up';
  if (s.air > 0 && s.vy < 0 && d < 60) {
    // Steps until falling back to the top of the obstacle.
    let y = s.y;
    let vy = s.vy;
    let fall = 0;
    while (y > top && fall < 60) {
      vy = Math.max(-FALL, vy - GRAVITY);
      y += vy;
      fall++;
    }
    if (left > fall * s.speed - 12) return 'down';
  }
  return null;
}
