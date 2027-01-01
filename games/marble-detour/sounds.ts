// What a marble run sounds like as it plays.
import type { Sound, SoundOptions } from 'zolvery';
import { LEAD } from './art';
import { BUMP, type Piece, RAMP, type Run } from './course';

export type Beat = { t: number; sound: Sound; how?: SoundOptions };

/** Each bell rings a step higher than the one before. */
const SCALE = [0, 4, 7];

/** The sounds of a replay, `t` seconds after it starts. */
export function soundsOf(pieces: readonly Piece[], r: Run): Beat[] {
  const out: Beat[] = [];
  const at = (t: number, sound: Sound, how?: SoundOptions) => out.push({ t: t + LEAD, sound, how });
  r.bells
    .filter((t) => t >= 0)
    .sort((a, b) => a - b)
    .forEach((t, i) => {
      at(t, 'ding', { pitch: SCALE[i % SCALE.length] });
    });
  let last = -1;
  for (let i = 0; i < r.knocks.length; i += 2) {
    const kind = pieces[r.knocks[i]][0];
    const t = r.knocks[i + 1];
    if (t - last < 0.12) continue;
    last = t;
    if (kind === RAMP) at(t, 'tok', { force: 0.5 });
    else if (kind === BUMP) at(t, 'pop', { force: 0.8 });
    else at(t, 'boing', { force: 0.6 });
  }
  at(r.time, r.end === 'cup' ? 'drop' : 'oops', { force: r.end === 'cup' ? 1 : 0.5 });
  return out.sort((a, b) => a.t - b.t);
}

/** What one edit of the pieces sounds like. */
export function editSound(was: readonly Piece[], now: readonly Piece[]): Sound | null {
  if (now.length > was.length) return 'place';
  if (now.length < was.length) return 'take';
  const i = now.findIndex((p, k) => p.join() !== was[k].join());
  if (i < 0) return null;
  return now[i][3] !== was[i][3] ? 'flip' : 'knockLight';
}
