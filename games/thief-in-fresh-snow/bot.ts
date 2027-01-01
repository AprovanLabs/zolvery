import { bestOf, ORTHO, type Random, routes, type Strength } from 'zolvery';
import {
  deduce,
  hides,
  lastChance,
  printAt,
  printDir,
  printsOf,
  REACH,
  ROUNDS,
  type View,
  ways,
} from './rules';
import { g } from './terrain';

const LEVEL = {
  easy: { noise: 12, care: 0.25, hunt: 0.5, think: false },
  medium: { noise: 5, care: 0.6, hunt: 0.9, think: false },
  hard: { noise: 0.8, care: 1, hunt: 1, think: true },
};

/** How likely the rival is on each cell, from what this seat has seen. */
export function belief(v: View, sharp = true): number[] {
  const foe = 1 - v.me;
  const p = g.fill(0);
  const cells = v.held[v.me] > 0 ? v.guess[foe].filter((i) => i !== v.at[v.me]) : v.guess[foe];
  const near = v.eggs.length ? routes(g, v.eggs).steps : null;
  const trails = v.trails[foe];
  const last = trails[trails.length - 1];
  const tip = last?.prints.length ? last.prints[last.prints.length - 1] : -1;
  let sum = 0;
  for (const i of cells) {
    let w = 1;
    if (sharp) {
      // Foxes head for eggs, keep going the way they went, and like cover.
      if (near) w /= 1 + 0.5 * near[i];
      if (hides(v.ground, i)) w *= 1.3;
      if (tip >= 0) {
        const t = printAt(tip);
        const [dr, dc] = ORTHO[printDir(tip)];
        if (dr * (g.row(i) - g.row(t)) + dc * (g.col(i) - g.col(t)) > 0) w *= 1.5;
      }
    }
    p[i] = w;
    sum += w;
  }
  for (const i of cells) p[i] /= sum;
  return p;
}

/** For each cell, the chance that the rival stands within `r` steps. */
function around(p: number[], r: number) {
  const out = g.fill(0);
  for (const i of g.cells) {
    if (!p[i]) continue;
    const row = g.row(i);
    const col = g.col(i);
    for (let dr = -r; dr <= r; dr++) {
      const span = r - Math.abs(dr);
      for (let dc = -span; dc <= span; dc++) {
        const j = g.at(row + dr, col + dc);
        if (j >= 0) out[j] += p[i];
      }
    }
  }
  return out;
}

const turnsTo = (d: number) => Math.ceil(d / REACH);
const final = (diff: number) => (diff > 0 ? 500 : diff === 0 ? 0 : -500) + diff;
const EGG = 10;
const SWAP = 18;
const RISK = 20;

export function choose(v: View, strength: Strength, random: Random): number[] {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const me = v.me;
  const foe = 1 - me;
  const from = v.at[me];
  const mine = v.held[me];
  const theirs = v.held[foe];
  const p = belief(v, L.think);
  const after = ROUNDS * 2 - v.n - 1;
  const foeLeft = Math.ceil(after / 2);
  const left = Math.floor(after / 2);
  const threat = around(p, REACH);
  const stalk = around(p, REACH + 1);
  const dist = v.eggs.map((e) => routes(g, e).steps);

  // An egg the rival is likely to reach first is a poorer goal.
  const worth = dist.map((d) => {
    let first = 0;
    for (const i of g.cells) if (p[i] && turnsTo(d[i]) < turnsTo(d[from])) first += p[i];
    return 1 - 0.5 * first * L.care;
  });

  const options: number[][] = [[]];
  for (const path of ways(v.ground, from).values()) options.push(path);

  const score = (path: number[]) => {
    const to = path.length ? path[path.length - 1] : from;
    const egg = v.eggs.indexOf(to);
    const prints = printsOf(v.ground, from, path);
    const hit = path.length && theirs > 0 ? p[to] : 0;
    let carry = mine;
    let s = random.next() * L.noise;

    if (egg >= 0) {
      carry++;
      if (v.eggs.length === 1 && carry - theirs === 1 && foeLeft > 0) {
        // Winning now, unless the rival is close enough to steal it back.
        return 40 * (1 - 2 * threat[to] * L.care) + s;
      }
      if (v.eggs.length === 1 || foeLeft === 0)
        // Even a losing last egg beats wandering about.
        return carry > theirs ? final(carry - theirs) : left < 2 || !theirs ? 50 : -5 + s;
      s += EGG;
    } else if (foeLeft === 0 || lastChance(v)) {
      return (1 - hit) * final(mine - theirs) + hit * final(mine - theirs + 2) + s;
    } else s += hit * SWAP * L.hunt;

    if (carry > 0 && threat[to] > 0.02) {
      let found: number;
      if (egg >= 0) found = 1;
      else if (L.think && threat[to] > 0.1)
        found = 1 / Math.max(1, deduce(v.ground, v.guess[me], prints, v.eggs).length);
      else found = hides(v.ground, to) ? 0.25 : 0.8;
      s -= threat[to] * Math.min(1, found * 1.3) * RISK * L.care;
    }

    let best = 0;
    let second = 0;
    for (let k = 0; k < v.eggs.length; k++) {
      if (k === egg) continue;
      const d = dist[k][to];
      const turns = turnsTo(d);
      if (turns > left) continue;
      const val = worth[k] * Math.max(0.5, 9 - 1.6 * (turns - 1) - 0.3 * d);
      if (val > best) [best, second] = [val, best];
      else if (val > second) second = val;
    }
    s += best + 0.25 * second;

    if (theirs > 0 && left > 0) {
      const need = mine < theirs || v.eggs.length <= 1 ? 4 : 1;
      s += stalk[to] * need * L.hunt;
    }
    s -= prints.length * 0.3 * L.care;
    if (!path.length) s -= 0.4;
    return s;
  };
  return bestOf(options, score, random)!;
}
