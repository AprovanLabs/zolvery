import {
  chart,
  groups,
  narrow,
  openSea,
  pack,
  read,
  type Sea,
  search,
  spell,
  together,
  unpack,
} from '../../games/island-bridges/islands';
import type { Random, Strength } from '../../packages/kit/src/api';
import { fill, sameBoard } from './bank';

const PLAN: Record<
  Strength,
  { size: number; isles: [number, number]; reach: number; ahead: [number, number]; loops: number }
> = {
  easy: { size: 7, isles: [8, 11], reach: 4, ahead: [0, 0], loops: 0.2 },
  medium: { size: 9, isles: [15, 18], reach: 4, ahead: [0, 1], loops: 0.3 },
  hard: { size: 11, isles: [22, 28], reach: 6, ahead: [2, 6], loops: 0.35 },
};

const DIRS = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

function grow(n: number, want: number, reach: number, r: Random): Sea | null {
  const isle = new Array<boolean>(n * n).fill(false);
  const wet = new Array<boolean>(n * n).fill(false);
  const inside = (y: number, x: number) => y >= 0 && x >= 0 && y < n && x < n;
  const free = (y: number, x: number) =>
    inside(y, x) &&
    !isle[y * n + x] &&
    !wet[y * n + x] &&
    DIRS.every(([dy, dx]) => !inside(y + dy, x + dx) || !isle[(y + dy) * n + x + dx]);
  const first = r.int(0, n * n - 1);
  isle[first] = true;
  const list = [first];
  for (let t = 0; t < want * 40 && list.length < want; t++) {
    const a = r.pick(list);
    const [dy, dx] = r.pick(DIRS);
    let y = Math.floor(a / n) + dy;
    let x = (a % n) + dx;
    const path: number[] = [];
    const ends: number[] = [];
    while (inside(y, x) && !isle[y * n + x] && !wet[y * n + x] && path.length < reach) {
      if (path.length && free(y, x)) ends.push(path.length);
      path.push(y * n + x);
      y += dy;
      x += dx;
    }
    if (!ends.length) continue;
    const k = r.pick(ends);
    const b = path[k];
    for (let j = 0; j < k; j++) wet[path[j]] = true;
    isle[b] = true;
    list.push(b);
  }
  if (list.length < want) return null;
  list.sort((p, q) => p - q);
  return { size: n, at: list, need: list.map(() => 0) };
}

function grade(sea: Sea, most: number) {
  const c = chart(sea);
  const { lo, hi } = openSea(sea, c);
  for (let ahead = 0; ; ) {
    if (!narrow(sea, c, lo, hi)) return -1;
    if (lo.every((v, e) => v === hi[e])) return ahead;
    if (ahead >= most) return -1;
    let found = false;
    for (let e = 0; e < lo.length && !found; e++) {
      if (lo[e] === hi[e]) continue;
      for (const v of [lo[e], hi[e]]) {
        const l = lo.slice();
        const h = hi.slice();
        l[e] = h[e] = v;
        if (narrow(sea, c, l, h)) continue;
        if (v === lo[e]) lo[e]++;
        else hi[e]--;
        found = true;
        break;
      }
    }
    if (!found) return -1;
    ahead++;
  }
}

function make(level: Strength, r: Random): string | null {
  const { size, isles, reach, ahead, loops } = PLAN[level];
  const sea = grow(size, r.int(isles[0], isles[1]), reach, r);
  if (!sea) return null;
  // Islands should spread over the whole sea.
  const rows = sea.at.map((i) => Math.floor(i / size));
  const cols = sea.at.map((i) => i % size);
  if (Math.max(...rows) - Math.min(...rows) < size - 2) return null;
  if (Math.max(...cols) - Math.min(...cols) < size - 2) return null;
  // Each quarter of the sea gets its share.
  const half = size / 2;
  for (const q of [0, 1, 2, 3]) {
    const inside = sea.at.filter(
      (_, k) => (rows[k] < half ? 0 : 1) + (cols[k] < half ? 0 : 2) === q,
    );
    if (inside.length < sea.at.length / 6) return null;
  }
  // Join every island, then add a few loops.
  const c = chart(sea);
  const built = c.spans.map(() => 0);
  const order = r.shuffle(c.spans.map((_, e) => e));
  for (const e of order) {
    const sp = c.spans[e];
    if (sp.crosses.some((x) => built[x])) continue;
    const g = groups(c, (x) => built[x] > 0);
    if (g[sp.a] !== g[sp.b] || r.next() < loops) built[e] = r.next() < 0.45 ? 2 : 1;
  }
  if (!together(groups(c, (x) => built[x] > 0))) return null;
  c.spans.forEach((sp, e) => {
    sea.need[sp.a] += built[e];
    sea.need[sp.b] += built[e];
  });
  const res = grade(sea, ahead[1]);
  if (res < ahead[0]) return null;
  const found = search(sea, 2, 100);
  if (found.found !== 1 || found.cut || found.list[0].join() !== built.join()) return null;
  return pack(read(spell(sea)));
}

await fill('island-bridges', { make, same: (p) => sameBoard(spell(unpack(p))) });
