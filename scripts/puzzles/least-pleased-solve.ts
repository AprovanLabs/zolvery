// Finds the best way to share an island in Least Pleased by trying every split.
import { type Island, LOVE, value } from '../../games/least-pleased/island';

export interface Solved {
  score: number;
  best: number[];
  /** How many splits reach that score. */
  ways: number;
  /** How many splits there are in all. */
  all: number;
  /** The best score among splits that give away the most favorite parcels. */
  fond: number;
}

export function solve(s: Island): Solved {
  const n = s.land.length;
  const full = (1 << n) - 1;
  const adj = s.near.map((l) => l.reduce((m, j) => m | (1 << j), 0));
  const home = s.homes.map((h) => 1 << h);
  const homes = home[0] | home[1] | home[2];

  const grow = (from: number, within: number) => {
    let got = from;
    let edge = from;
    while (edge) {
      let next = 0;
      for (let e = edge; e; e &= e - 1) next |= adj[31 - Math.clz32(e & -e)];
      edge = next & within & ~got;
      got |= edge;
    }
    return got;
  };

  const worthOf = (who: number, mask: number) => {
    let v = 0;
    for (let e = mask; e; e &= e - 1) v += value(s, who, 31 - Math.clz32(e & -e));
    return v;
  };

  /** Every joined share that holds `who`'s home and stays within `within`. */
  const shares = (who: number, within: number, visit: (mask: number) => void) => {
    const go = (mask: number, banned: number) => {
      visit(mask);
      let edge = 0;
      for (let e = mask; e; e &= e - 1) edge |= adj[31 - Math.clz32(e & -e)];
      edge &= within & ~mask & ~banned;
      let ban = banned;
      while (edge) {
        const bit = edge & -edge;
        edge &= edge - 1;
        go(mask | bit, ban);
        ban |= bit;
      }
    };
    go(home[who], 0);
  };

  const loves = (who: number, mask: number) => {
    let v = 0;
    for (let e = mask; e; e &= e - 1) if (value(s, who, 31 - Math.clz32(e & -e)) === LOVE) v++;
    return v;
  };
  let most = -1;
  let fond = 0;
  let score = -1;
  let sum = -1;
  let ways = 0;
  let all = 0;
  let top = [0, 0, 0];
  const free = full & ~homes;
  shares(0, free | home[0], (a) => {
    const rest = full & ~a;
    if (grow(home[1] | home[2], rest) !== rest) return;
    const va = worthOf(0, a);
    const la = loves(0, a);
    shares(1, rest & ~home[2], (b) => {
      const c = rest & ~b;
      if (grow(home[2], c) !== c) return;
      all++;
      const vb = worthOf(1, b);
      const vc = worthOf(2, c);
      const low = Math.min(va, vb, vc);
      const l = la + loves(1, b) + loves(2, c);
      if (l > most || (l === most && low > fond)) [most, fond] = [l, low];
      if (low < score) return;
      if (low > score) {
        score = low;
        ways = 0;
        sum = -1;
      }
      ways++;
      if (va + vb + vc > sum) {
        sum = va + vb + vc;
        top = [a, b, c];
      }
    });
  });
  const best = s.land.map((_, i) => top.findIndex((m) => m & (1 << i)));
  return { score, best, ways, all, fond };
}
