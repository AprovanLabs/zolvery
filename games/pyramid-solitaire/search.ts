// Finds a way to clear a pyramid with every card known.
import { COVERS, DRAW, GONE, SIZE, STOCK, type Step, type Table, value, WASTE } from './rules';

const MASK = COVERS.map((c) => c.reduce((m, j) => m | (1 << j), 0));

/** A winning line, or null when none turns up within `limit` positions. */
export function solve(t: Table, limit: number): Step[] | null {
  // The talon in the order it is drawn.
  const talon = t.waste.concat(t.stock.slice().reverse());
  const tv = talon.map(value);
  const pv = t.cards.map((c) => (c === GONE ? 0 : value(c)));
  const len = talon.length;
  let mask0 = 0;
  for (let i = 0; i < SIZE; i++) if (pv[i]) mask0 |= 1 << i;

  const seen = new Set<string>();
  const path: Step[] = [];
  let nodes = 0;

  const stockAt = (gone: number, at: number) => {
    while (at < len && gone & (1 << at)) at++;
    return at;
  };
  const wasteAt = (gone: number, at: number) => {
    let i = at - 1;
    while (i >= 0 && gone & (1 << i)) i--;
    return i;
  };

  const walk = (mask: number, gone: number, at: number, passes: number): boolean => {
    if (!mask) return true;
    const st = stockAt(gone, at);
    const key = `${mask},${gone},${st},${passes}`;
    if (seen.has(key) || ++nodes > limit) return false;
    seen.add(key);

    const free: number[] = [];
    for (let i = 0; i < SIZE; i++) if (mask & (1 << i) && !(mask & MASK[i])) free.push(i);
    const w = wasteAt(gone, st);
    const here = path.length;

    // Kings always go.
    for (const i of free)
      if (pv[i] === 13) {
        path.push([i]);
        if (walk(mask & ~(1 << i), gone, st, passes)) return true;
        path.length = here;
        return false;
      }
    if (st < len && tv[st] === 13) {
      path.push([STOCK]);
      if (walk(mask, gone | (1 << st), st, passes)) return true;
      path.length = here;
      return false;
    }
    if (w >= 0 && tv[w] === 13) {
      path.push([WASTE]);
      if (walk(mask, gone | (1 << w), st, passes)) return true;
      path.length = here;
      return false;
    }

    // Every card left in the pyramid needs a partner somewhere.
    if (passes === 0) {
      const have = new Array(14).fill(0);
      for (let m = mask; m; m &= m - 1) have[pv[31 - Math.clz32(m & -m)]]++;
      const spare = new Array(14).fill(0);
      for (let i = w < 0 ? st : w; i < len; i++) if (!(gone & (1 << i))) spare[tv[i]]++;
      for (let v = 1; v < 13; v++) if (have[v] > have[13 - v] + spare[13 - v]) return false;
    }

    for (let a = 0; a < free.length; a++) {
      const i = free[a];
      const want = 13 - pv[i];
      for (let b = a + 1; b < free.length; b++) {
        const j = free[b];
        if (pv[j] !== want) continue;
        path.push([i, j]);
        if (walk(mask & ~(1 << i) & ~(1 << j), gone, st, passes)) return true;
        path.length = here;
      }
    }
    for (const i of free) {
      const want = 13 - pv[i];
      if (w >= 0 && tv[w] === want) {
        path.push([i, WASTE]);
        if (walk(mask & ~(1 << i), gone | (1 << w), st, passes)) return true;
        path.length = here;
      }
      if (st < len && tv[st] === want) {
        path.push([i, STOCK]);
        if (walk(mask & ~(1 << i), gone | (1 << st), st, passes)) return true;
        path.length = here;
      }
    }
    if (w >= 0 && st < len && tv[w] + tv[st] === 13) {
      path.push([STOCK, WASTE]);
      if (walk(mask, gone | (1 << w) | (1 << st), st, passes)) return true;
      path.length = here;
    }
    if (st < len) {
      path.push([DRAW]);
      if (walk(mask, gone, st + 1, passes)) return true;
      path.length = here;
    } else if (passes > 0 && w >= 0) {
      path.push([DRAW]);
      if (walk(mask, gone, 0, passes - 1)) return true;
      path.length = here;
    }
    return false;
  };

  return walk(mask0, 0, t.waste.length, t.passes) ? path : null;
}
