import {
  after,
  BEE,
  creatureOf,
  type Garden,
  groundOf,
  HAPPY,
  LINES,
  NEAR,
  NONE,
  offersAt,
  patches,
  patchWorth,
  progress,
  suits,
  TOAD,
  TURNS,
  type Turn,
} from './garden';

/** Every way to play this turn. */
export function turns(now: Garden, offers: readonly number[]): Turn[] {
  const out: Turn[] = [];
  const ground = now.ground.slice();
  for (let k = 0; k < offers.length; k++) {
    if (offers.indexOf(offers[k]) < k) continue;
    const c = creatureOf(offers[k]);
    for (let i = 0; i < 16; i++) {
      if (now.ground[i] >= 0) continue;
      ground[i] = groundOf(offers[k]);
      let any = false;
      for (let j = 0; j < 16; j++)
        if (now.life[j] < 0 && suits(c, ground[j])) {
          out.push([k, i, j]);
          any = true;
        }
      if (!any) out.push([k, i, NONE]);
      ground[i] = NONE;
    }
  }
  return out;
}

/** The score, plus hope for what is half built when `hope` is above 0. */
export function judge(ground: number[], life: number[], hope = 0): number {
  const p = patches(ground);
  let s = patchWorth(p[0]) + patchWorth(p[1]) + patchWorth(p[2]);
  if (hope) for (let k = 0; k < 3; k++) if (p[k] < 3) s += hope * p[k] * 1.5;
  for (let i = 0; i < 16; i++) {
    const c = life[i];
    if (c < 0) continue;
    const n = progress(ground, life, i);
    if (n >= 3) {
      s += HAPPY;
      continue;
    }
    if (!hope) continue;
    let room = false;
    const near = c === BEE ? LINES[i] : NEAR[i];
    for (let k = 0; k < near.length && !room; k++) {
      const j = near[k];
      room = c === TOAD ? ground[j] < 0 : life[j] < 0 && (ground[j] < 0 || suits(c, ground[j]));
    }
    if (room) s += hope * HAPPY * (n === 2 ? 0.6 : 0.3);
  }
  return s;
}

const hopeAt = (t: number) => Math.min(1, (TURNS - t) / 5);

/** The turn that looks best at once. `hope` false takes only points in hand. */
export function quick(now: Garden, offers: readonly number[], t: number, hope = true): Turn {
  const h = hope ? hopeAt(t + 1) : 0;
  const ground = now.ground.slice();
  const life = now.life.slice();
  let best: Turn = [0, 0, NONE];
  let top = -1;
  for (const m of turns(now, offers)) {
    const pair = offers[m[0]];
    ground[m[1]] = groundOf(pair);
    if (m[2] >= 0) life[m[2]] = creatureOf(pair);
    const s = judge(ground, life, h);
    if (s > top) {
      top = s;
      best = m;
    }
    ground[m[1]] = NONE;
    if (m[2] >= 0) life[m[2]] = NONE;
  }
  return best;
}

interface Line {
  now: Garden;
  path: Turn[];
}

/** Looks `depth` turns ahead, keeping the `width` best gardens. */
export function plan(
  now: Garden,
  deck: readonly number[],
  t: number,
  depth: number,
  width: number,
  each = 6,
): Turn[] {
  let beam: Line[] = [{ now, path: [] }];
  const end = Math.min(TURNS, t + depth);
  for (let u = t; u < end; u++) {
    const offers = offersAt(deck, u);
    const h = hopeAt(u + 1);
    const next: { s: number; from: Line; m: Turn }[] = [];
    for (const from of beam) {
      const ground = from.now.ground.slice();
      const life = from.now.life.slice();
      const mine: { s: number; from: Line; m: Turn }[] = [];
      for (const m of turns(from.now, offers)) {
        const pair = offers[m[0]];
        ground[m[1]] = groundOf(pair);
        if (m[2] >= 0) life[m[2]] = creatureOf(pair);
        mine.push({ s: judge(ground, life, h), from, m });
        ground[m[1]] = NONE;
        if (m[2] >= 0) life[m[2]] = NONE;
      }
      mine.sort((a, b) => b.s - a.s);
      const kept = [0, 0, 0];
      for (const x of mine) if (kept[x.m[0]]++ < each) next.push(x);
    }
    next.sort((a, b) => b.s - a.s);
    const seen = new Set<string>();
    beam = [];
    for (const x of next) {
      const n = after(x.from.now, offers[x.m[0]], x.m[1], x.m[2]);
      const key = `${n.ground.join()}|${n.life.join()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      beam.push({ now: n, path: [...x.from.path, x.m] });
      if (beam.length >= width) break;
    }
  }
  return beam[0].path;
}
