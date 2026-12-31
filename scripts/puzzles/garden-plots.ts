import {
  areaOf,
  type Garden,
  options,
  type Plot,
  pack,
  search,
  spell,
  spotsOf,
  squaresOf,
  unpack,
} from '../../games/garden-plots/plots';
import type { Random, Strength } from '../../packages/kit/src/api';
import { turnBoard } from '../../packages/kit/src/play/sheet';
import { fill } from './bank';

/** `ahead` bounds how often a solver must rule out a plot by looking one step further. */
const PLAN: Record<
  Strength,
  { size: number; most: number; least: number; ahead: [number, number]; openings: number }
> = {
  easy: { size: 6, most: 9, least: 3, ahead: [0, 0], openings: 2 },
  medium: { size: 8, most: 10, least: 4, ahead: [0, 2], openings: 1 },
  hard: { size: 10, most: 12, least: 4.5, ahead: [2, 8], openings: 1 },
};

function divide(n: number, most: number, r: Random): Plot[] {
  const out: Plot[] = [];
  const split = (p: Plot) => {
    const a = areaOf(p);
    if (a <= most && (a <= 4 || r.next() < (a <= most * 0.6 ? 0.8 : 0.5))) {
      out.push(p);
      return;
    }
    const across =
      p.rows === 1
        ? false
        : p.cols === 1
          ? true
          : p.rows > p.cols + 1
            ? true
            : p.cols > p.rows + 1
              ? false
              : r.next() < 0.5;
    const len = across ? p.rows : p.cols;
    const edge = len >= 4 ? 2 : 1;
    const cut = r.next() < 0.8 ? r.int(edge, len - edge) : r.int(1, len - 1);
    if (across) {
      split({ ...p, rows: cut });
      split({ ...p, top: p.top + cut, rows: p.rows - cut });
    } else {
      split({ ...p, cols: cut });
      split({ ...p, left: p.left + cut, cols: p.cols - cut });
    }
  };
  split({ top: 0, left: 0, rows: n, cols: n });
  return out;
}

interface Way {
  sq: number[];
  has: Uint8Array;
}
type Ways = Way[][];

/** Applies the steps a person takes. Returns false at a dead end. */
function settle(ways: Ways, n: number): boolean {
  for (let moved = true; moved; ) {
    moved = false;
    const owner = new Int16Array(n * n).fill(-1);
    for (let k = 0; k < ways.length; k++)
      for (const i of ways[k][0].sq) {
        if (!ways[k].every((o) => o.has[i])) continue;
        if (owner[i] >= 0) return false;
        owner[i] = k;
      }
    for (let k = 0; k < ways.length; k++) {
      const kept = ways[k].filter((o) => o.sq.every((i) => owner[i] < 0 || owner[i] === k));
      if (!kept.length) return false;
      if (kept.length < ways[k].length) {
        ways[k] = kept;
        moved = true;
      }
    }
    if (moved) continue;
    // Who can reach each square: -1 nobody, -2 several.
    const reach = new Int16Array(n * n).fill(-1);
    for (let k = 0; k < ways.length; k++)
      for (const o of ways[k])
        for (const i of o.sq) reach[i] = reach[i] === -1 || reach[i] === k ? k : -2;
    for (let i = 0; i < n * n; i++) {
      const k = reach[i];
      if (k === -1) return false;
      if (k < 0 || owner[i] >= 0) continue;
      ways[k] = ways[k].filter((o) => o.has[i]);
      if (!ways[k].length) return false;
      moved = true;
    }
  }
  return true;
}

function grade(g: Garden, most: number) {
  const ways: Ways = spotsOf(g).map((at) =>
    options(g, at).map((p) => {
      const sq = squaresOf(g.size, p);
      const has = new Uint8Array(g.size * g.size);
      for (const i of sq) has[i] = 1;
      return { sq, has };
    }),
  );
  if (ways.some((w) => !w.length)) return null;
  const openings = ways.filter((w) => w.length === 1).length;
  for (let ahead = 0; ; ) {
    if (!settle(ways, g.size)) return null;
    if (ways.every((w) => w.length === 1)) return { ahead, openings };
    if (ahead >= most) return null;
    let found = false;
    outer: for (let k = 0; k < ways.length; k++) {
      if (ways[k].length < 2 || ways[k].length > 4) continue;
      for (const o of ways[k]) {
        const trial = ways.slice();
        trial[k] = [o];
        if (!settle(trial, g.size)) {
          ways[k] = ways[k].filter((x) => x !== o);
          found = true;
          break outer;
        }
      }
    }
    if (!found) return null;
    ahead++;
  }
}

function make(level: Strength, r: Random): string | null {
  const { size, most, least, ahead, openings } = PLAN[level];
  const plots = divide(size, most, r);
  if (plots.some((p) => areaOf(p) < 2 || Math.max(p.rows, p.cols) > 7)) return null;
  if ((size * size) / plots.length < least) return null;
  const g: Garden = { size, clues: new Array(size * size).fill(0) };
  const at = plots.map((p) => r.pick(squaresOf(size, p)));
  at.forEach((i, k) => {
    g.clues[i] = areaOf(plots[k]);
  });
  // Moving numbers around finds a unique layout sooner than starting over.
  for (let t = 0; t < 30; t++) {
    const quick = search(g, 2, 150);
    const unique = quick.found === 1 && !quick.cut;
    if (unique) {
      const res = grade(g, ahead[1]);
      if (res && res.ahead >= ahead[0] && res.openings >= openings) return pack(g);
    }
    const k = r.int(0, plots.length - 1);
    g.clues[at[k]] = 0;
    at[k] = r.pick(squaresOf(size, plots[k]));
    g.clues[at[k]] = areaOf(plots[k]);
  }
  return null;
}

const same = (text: string) => {
  const g = unpack(text);
  return [0, 1, 2, 3, 4, 5, 6, 7]
    .map((w) => spell({ size: g.size, clues: turnBoard(g.clues, g.size, g.size, w) }))
    .sort()[0];
};

await fill('garden-plots', { make, same });
