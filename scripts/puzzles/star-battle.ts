import { find, type Sky, STAR, spell, tidy, vary } from '../../games/star-battle/stars';
import type { Random, Strength } from '../../packages/kit/src/api';
import { fill } from './bank';

const SIZE: Record<Strength, number> = { easy: 6, medium: 8, hard: 9 };

const around = (n: number, i: number) => {
  const c = i % n;
  return [i - n, i + n, c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1].filter(
    (j) => j >= 0 && j < n * n,
  );
};

function place(n: number, random: Random): number[] | null {
  const cols: number[] = [];
  const go = (r: number): boolean => {
    if (r === n) return true;
    for (const c of random.shuffle([...Array(n).keys()])) {
      if (cols.includes(c) || (r && Math.abs(cols[r - 1] - c) < 2)) continue;
      cols.push(c);
      if (go(r + 1)) return true;
      cols.pop();
    }
    return false;
  };
  return go(0) ? cols.map((c, r) => r * n + c) : null;
}

function grow(n: number, stars: number[], random: Random): number[] {
  const regions = Array<number>(n * n).fill(-1);
  stars.forEach((i, k) => {
    regions[i] = k;
  });
  // Uneven appetites give small and large regions.
  const weight = stars.map(() => 0.3 + random.next() * 2);
  let left = n * n - n;
  while (left) {
    let pick = random.next() * weight.reduce((a, b) => a + b, 0);
    let k = 0;
    while (k < n - 1 && pick > weight[k]) pick -= weight[k++];
    const edge: number[] = [];
    for (let i = 0; i < n * n; i++) {
      if (regions[i] === k) for (const j of around(n, i)) if (regions[j] < 0) edge.push(j);
    }
    if (!edge.length) {
      weight[k] = 0;
      continue;
    }
    // Cells listed twice touch the region twice, which keeps regions compact.
    regions[random.pick(edge)] = k;
    left--;
  }
  return regions;
}

function joined(n: number, regions: number[], k: number) {
  const all = regions.flatMap((x, i) => (x === k ? [i] : []));
  if (!all.length) return false;
  const seen = new Set([all[0]]);
  for (const i of seen) for (const j of around(n, i)) if (regions[j] === k) seen.add(j);
  return seen.size === all.length;
}

/** Moves cells between regions until only `stars` fits. */
function repair(n: number, regions: number[], stars: number[], random: Random): boolean {
  const home = new Set(stars);
  for (let t = 0; t < 400; t++) {
    const found = find({ size: n, regions }, 2, 1500);
    if (found.cut || !found.found) return false;
    if (found.found === 1) return true;
    const other = found.list.find((s) => stars.some((i) => s[i] !== STAR))!;
    const strays = random.shuffle(other.flatMap((v, i) => (v && !home.has(i) ? [i] : [])));
    let moved = false;
    for (const i of strays) {
      const from = regions[i];
      for (const j of random.shuffle(around(n, i))) {
        const to = regions[j];
        if (to === from) continue;
        regions[i] = to;
        if (joined(n, regions, from)) {
          moved = true;
          break;
        }
        regions[i] = from;
      }
      if (moved) break;
    }
    if (!moved) {
      // Nudge any border cell.
      const i = random.int(0, n * n - 1);
      const from = regions[i];
      const j = random.pick(around(n, i));
      if (home.has(i) || regions[j] === from) continue;
      regions[i] = regions[j];
      if (!joined(n, regions, from)) regions[i] = from;
    }
  }
  return false;
}

/**
 * Solves the way a person does. Returns how often each harder technique was
 * needed, or null when these techniques get stuck.
 */
function grade({ size: n, regions }: Sky): number[] | null {
  const groups: number[][] = Array.from({ length: 3 * n }, () => []);
  const of = (i: number) => [Math.floor(i / n), n + (i % n), 2 * n + regions[i]];
  for (let i = 0; i < n * n; i++) for (const g of of(i)) groups[g].push(i);
  const hits = (a: number, b: number) =>
    a !== b &&
    (of(a).some((g, k) => g === of(b)[k]) ||
      Math.max(Math.abs(Math.floor(a / n) - Math.floor(b / n)), Math.abs((a % n) - (b % n))) <= 1);
  const free = Array<boolean>(n * n).fill(true);
  const done = Array<boolean>(3 * n).fill(false);
  const used = [0, 0, 0, 0];
  let placed = 0;
  const put = (i: number) => {
    placed++;
    for (const g of of(i)) done[g] = true;
    for (let j = 0; j < n * n; j++) if (j === i || hits(i, j)) free[j] = false;
  };
  const left = (g: number) => groups[g].filter((i) => free[i]);
  const open = () => [...groups.keys()].filter((g) => !done[g]);
  const drop = (list: Iterable<number>) => {
    let any = false;
    for (const i of list) {
      if (free[i]) {
        free[i] = false;
        any = true;
      }
    }
    return any;
  };

  // k groups of one kind confined to k groups of another.
  const confine = (k: number) => {
    for (const [a, b] of [
      [2, 0],
      [2, 1],
      [0, 2],
      [1, 2],
    ]) {
      const src = open().filter((g) => Math.floor(g / n) === a);
      const spans = src.map((g) => new Set(left(g).map((i) => of(i)[b])));
      const walk = (from: number, chosen: number[], span: Set<number>): boolean => {
        if (span.size > k) return false;
        if (chosen.length === k) {
          if (span.size !== k) return false;
          const inside = new Set(chosen.flatMap((g) => groups[g]));
          return drop([...span].flatMap((g) => groups[g]).filter((i) => !inside.has(i)));
        }
        for (let m = from; m < src.length; m++) {
          if (walk(m + 1, [...chosen, src[m]], new Set([...span, ...spans[m]]))) return true;
        }
        return false;
      };
      if (walk(0, [], new Set())) return true;
    }
    return false;
  };
  // A cell that would rule out every place left for some group.
  const starve = () => {
    for (const g of open()) {
      const list = left(g);
      if (list.length > 6) continue;
      const out: number[] = [];
      for (let i = 0; i < n * n; i++) {
        if (free[i] && !list.includes(i) && list.every((j) => hits(i, j))) out.push(i);
      }
      if (drop(out)) return true;
    }
    return false;
  };
  const steps = [() => confine(1), () => confine(2) || starve(), () => confine(3) || confine(4)];

  while (placed < n) {
    const one = open().find((g) => left(g).length === 1);
    if (one !== undefined) {
      put(left(one)[0]);
      used[0]++;
      continue;
    }
    const k = steps.findIndex((s) => s());
    if (k < 0) return null;
    used[k + 1]++;
  }
  return used;
}

function make(level: Strength, random: Random): string | null {
  const n = SIZE[level];
  const stars = place(n, random);
  if (!stars) return null;
  const regions = grow(n, stars, random);
  if (!repair(n, regions, stars, random)) return null;
  const area = Array<number>(n).fill(0);
  for (const k of regions) area[k]++;
  const ones = area.filter((a) => a === 1).length;
  if (ones > (level === 'hard' ? 0 : 1) || Math.max(...area) > n * 2.6) return null;
  if (level === 'hard' && Math.min(...area) < 2) return null;
  const sky = { size: n, regions: tidy(regions) };
  const g = grade(sky);
  if (!g) return null;
  const [, , mid, hard] = g;
  if (level === 'easy' && (hard || mid > 1)) return null;
  if (level === 'medium' && (hard > 1 || mid + hard < 1)) return null;
  if (level === 'hard' && hard < 1 && mid < 5) return null;
  return spell(sky);
}

const same = (p: string) => [0, 1, 2, 3, 4, 5, 6, 7].map((w) => vary(p, w)).sort()[0];

await fill('star-battle', { make, same });
