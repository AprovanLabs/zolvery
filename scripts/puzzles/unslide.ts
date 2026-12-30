// Generates Unslide puzzles: slides every stone once, then marks as few
// starting squares as it takes to leave one answer.
import { grid, ORTHO, type Random, type Strength } from 'zolvery';
import { finished, type Ice, options, type Pond, search } from '../../games/unslide/ice';
import { fill, sameBoard } from './bank';

const LEVELS = {
  easy: {
    n: 5,
    k: 4,
    rocks: 2,
    marks: 1,
    ties: 1,
    least: 8,
    cap: 80,
    open: 4,
    far: 1.75,
    luck: 0.3,
  },
  medium: {
    n: 6,
    k: 6,
    rocks: 3,
    marks: 2,
    ties: 2,
    least: 40,
    cap: 300,
    open: 5,
    far: 2.2,
    luck: 0.08,
  },
  hard: {
    n: 7,
    k: 8,
    rocks: 4,
    marks: 2,
    ties: 3,
    least: 150,
    cap: 900,
    open: 6,
    far: 2.5,
    luck: 0.03,
  },
};

/** How often random play solves a pond, out of `tries`. */
function lucky(ice: Ice, tries: number, most: number, random: Random): boolean {
  let wins = 0;
  for (let t = 0; t < tries; t++) {
    const now = { ...ice, steps: [] as Ice['steps'] };
    for (let o = options(now); o.length; o = options(now)) now.steps.push(random.pick(o));
    if (finished(now) && ++wins > most * tries) return true;
  }
  return false;
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const g = grid(o.n);
  const cells = random.shuffle(g.cells);
  const rocks = cells.slice(0, o.rocks);
  const start = cells.slice(o.rocks, o.rocks + o.k);
  const pos = start.slice();
  const far = start.map(() => 0);
  const blocked = (i: number) => i < 0 || rocks.includes(i) || pos.includes(i);
  // How often one stone's slide depends on another's.
  let ties = 0;
  for (const k of random.shuffle(start.map((_, i) => i))) {
    const ways: { to: number; s: number; d: number; over: number[] }[] = [];
    for (let d = 0; d < 4; d++) {
      let to = pos[k];
      let s = 0;
      const over: number[] = [];
      while (!blocked(g.step(to, ORTHO[d]))) {
        over.push(to);
        to = g.step(to, ORTHO[d]);
        s++;
      }
      if (!s) continue;
      const weight = (pos.includes(g.step(to, ORTHO[d])) ? 3 : 1) + (s > 1 ? 2 : 0);
      for (let w = 0; w < weight; w++) ways.push({ to, s, d, over });
    }
    if (!ways.length) return null;
    const { to, s, d, over } = random.pick(ways);
    if (pos.includes(g.step(to, ORTHO[d]))) ties++;
    for (const c of over) if (c !== pos[k] && start.includes(c)) ties += 0.5;
    pos[k] = to;
    far[k] = s;
  }
  if (ties < o.ties || far.reduce((a, b) => a + b, 0) / o.k < o.far) return null;

  const pond: Pond = { size: o.n, rocks, stops: pos, far, marks: [] };
  const look = () => search({ ...pond, steps: [] }, 2, Math.min(o.cap * 3, 2000));
  const one = () => {
    const r = look();
    return !r.cut && r.found === 1;
  };
  if (options({ ...pond, steps: [] }).length < o.open) return null;
  if (!one()) {
    const spots = random.shuffle(start.filter((c) => !pos.includes(c)));
    const tries: number[][] = spots.map((c) => [c]);
    if (o.marks > 1) {
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) tries.push([spots[i], spots[j]]);
      }
    }
    const fit = tries.find((m) => {
      pond.marks = m;
      return one();
    });
    if (!fit) return null;
  }
  const { tried } = look();
  if (tried < o.least || tried > o.cap) return null;
  if (lucky({ ...pond, steps: [] }, 60, o.luck, random)) return null;
  const text = g.fill('.');
  for (const c of rocks) text[c] = '#';
  for (const c of pond.marks) text[c] = 'o';
  pos.forEach((c, k) => {
    text[c] = String(far[k]);
  });
  return text.join('');
}

await fill('unslide', { make, same: sameBoard });
