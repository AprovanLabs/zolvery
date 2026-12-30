// Generates Parcel Miles puzzles: scatters houses, sends a parcel from each,
// and hides numbers while the rest can still be worked out.
import { grid, onlySolution, type Random, type Strength } from 'zolvery';
import {
  DIGITS,
  deducer,
  type Route,
  routes,
  search,
  type Town,
  undecided,
} from '../../games/parcel-miles/post';
import { fill, sameBoard } from './bank';

const LEVELS = {
  easy: { n: 6, k: 7, extra: 2, guess: 0, rounds: 2, deepest: 3, multi: 1, zeros: 1 },
  medium: { n: 7, k: 10, extra: 1, guess: 0, rounds: 4, deepest: 99, multi: 2, zeros: 2 },
  hard: { n: 8, k: 13, extra: 0, guess: 4, rounds: 4, deepest: 99, multi: 3, zeros: 2 },
};

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const g = grid(o.n);
  const houses = [random.pick(g.cells)];
  for (let tries = 0; houses.length < o.k && tries < 400; tries++) {
    const c = random.pick(g.cells);
    // A gap between houses leaves room for arrows.
    if (houses.includes(c) || g.neighbors(c).some((j) => houses.includes(j))) continue;
    const links = houses.filter((j) => g.row(j) === g.row(c) || g.col(j) === g.col(c)).length;
    if (links && (links > 1 || random.next() < 0.4)) houses.push(c);
  }
  if (houses.length < o.k) return null;
  houses.sort((a, b) => a - b);
  const town: Town = { size: o.n, houses, clues: houses.map(() => -1) };
  const all = routes(town);
  if (all.filter((l) => l.length === 1).length > 2) return null;

  const sent: Route[] = [];
  for (const h of random.shuffle(houses.map((_, i) => i))) {
    const fresh = all[h].filter((r) => sent[r.to]?.to !== h);
    sent[h] = random.pick(fresh.length && random.next() < 0.9 ? fresh : all[h]);
  }
  const got = houses.map(() => 0);
  const many = houses.map(() => 0);
  const clues = town.clues;
  const d = deducer(town, all);
  const grade = () => {
    const can = d.start();
    d.narrow(can);
    return { left: undecided(can), can };
  };
  const fair = () => {
    const { left } = grade();
    return left === 0 || (left <= o.guess && !!onlySolution(search(town, 2, 200)));
  };
  // Reroute a parcel in a doubtful spot until every number together settles it.
  for (let tries = 0; ; tries++) {
    got.fill(0);
    many.fill(0);
    for (const r of sent) {
      got[r.to] += r.far;
      many[r.to]++;
    }
    got.forEach((v, h) => {
      clues[h] = v;
    });
    const { left, can } = grade();
    if (!left) break;
    if (tries > 30) return null;
    const h = random.pick(houses.map((_, i) => i).filter((i) => can[i] & (can[i] - 1)));
    sent[h] = random.pick(all[h].filter((r) => r !== sent[h]));
  }
  if (many.filter((m) => m > 1).length < o.multi) return null;
  const gone: number[] = [];
  for (const h of random.shuffle(houses.map((_, i) => i))) {
    town.clues[h] = -1;
    if (fair()) gone.push(h);
    else town.clues[h] = got[h];
  }
  // Put back numbers that receive something before zeros.
  gone.sort((a, b) => Number(got[b] > 0) - Number(got[a] > 0));
  for (const h of gone.slice(0, o.extra)) town.clues[h] = got[h];

  const { left } = grade();
  // Depth: how many times a person must look over the board.
  let rounds = 0;
  const known = d.start();
  for (;;) {
    const before = known.slice();
    for (let h = 0; h < o.k; h++) {
      if (clues[h] < 0) continue;
      const one = deducer({ ...town, clues: clues.map((c, i) => (i === h ? c : -1)) }, all);
      const look = before.slice();
      one.narrow(look);
      for (let i = 0; i < o.k; i++) known[i] &= look[i];
    }
    if (known.every((m, i) => m === before[i])) break;
    rounds++;
  }
  if (rounds < o.rounds || rounds > o.deepest || (o.guess && left < 2 && rounds < o.rounds + 1))
    return null;
  if (town.clues.filter((c) => c === 0).length > o.zeros) return null;
  if (town.clues.filter((c) => c < 0).length < 2) return null;
  const text = g.fill('.');
  houses.forEach((c, h) => {
    text[c] = town.clues[h] < 0 ? '?' : DIGITS[town.clues[h]];
  });
  return text.join('');
}

await fill('parcel-miles', { make, same: sameBoard });
