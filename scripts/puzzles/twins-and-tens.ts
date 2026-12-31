// Generates Twins and Tens boards backward: put pairs back onto an empty
// board wherever they can see each other, so taking them off in reverse
// clears it. Boards are graded by how often careless play gets stuck.
import type { Random, Strength } from 'zolvery';
import {
  after,
  moves,
  type Pair,
  type Puzzle,
  pair,
  reach,
  spell,
} from '../../games/twins-and-tens/pairs';
import { fill } from './bank';

// `stuck` bounds the share of careless playouts that fail. `far` is the
// chance of choosing a pair across a gap. `kinds` counts the families of
// digits in play, such as 3 and 7; fewer leave more ways through.
const LEVELS = {
  easy: { rows: 4, cols: 5, stuck: [0, 0.5], far: 0.3, twins: 0.5, kinds: 3 },
  medium: { rows: 6, cols: 6, stuck: [0.5, 0.85], far: 0.5, twins: 0.4, kinds: 4 },
  hard: { rows: 7, cols: 6, stuck: [0.85, 1], far: 0.7, twins: 0.35, kinds: 5 },
};

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const size = o.rows * o.cols;
  const p: Puzzle = { rows: o.rows, cols: o.cols, nums: Array(size).fill(0) };
  const back: Pair[] = [];
  const side = [0, 1, 2, 3, 4, 5].map((d) => (random.next() < 0.5 ? d : 10 - d));
  const kinds = random.shuffle([1, 2, 3, 4]).slice(0, o.kinds);
  if (o.kinds > 4) kinds.push(5);
  const deck = random.shuffle(Array.from({ length: size / 2 }, (_, k) => kinds[k % kinds.length]));
  const gap = ([a, b]: Pair) =>
    Math.max(
      Math.abs(Math.floor(a / o.cols) - Math.floor(b / o.cols)),
      Math.abs((a % o.cols) - (b % o.cols)),
    ) > 1;
  while (back.length * 2 < size) {
    const options: Pair[] = [];
    const degree = Array<number>(size).fill(0);
    for (let i = 0; i < size; i++) {
      if (p.nums[i]) continue;
      for (let d = 0; d < 4; d++) {
        const [dr, dc] = [
          [0, 1],
          [1, 0],
          [1, 1],
          [1, -1],
        ][d];
        let r = Math.floor(i / o.cols) + dr;
        let c = (i % o.cols) + dc;
        while (r < o.rows && c >= 0 && c < o.cols && !p.nums[r * o.cols + c]) {
          const j = r * o.cols + c;
          options.push(pair(i, j));
          degree[i]++;
          degree[j]++;
          r += dr;
          c += dc;
        }
      }
    }
    if (!options.length) return null;
    // Serve the loneliest empty cell so none is stranded.
    const low = Math.min(...degree.filter(Boolean));
    let pool = options.filter(([a, b]) => degree[a] === low || degree[b] === low);
    const far = random.next() < o.far;
    const liked = pool.filter((m) => gap(m) === far);
    if (liked.length) pool = liked;
    // Leave no empty cell walled in.
    const safe = ([a, b]: Pair) => {
      p.nums[a] = p.nums[b] = 1;
      const walled = p.nums.some((v, i) => !v && reach(p, p.nums, i).length === 8);
      p.nums[a] = p.nums[b] = 0;
      return !walled;
    };
    const m = [...random.shuffle(pool), ...random.shuffle(options)].slice(0, 60).find(safe);
    if (!m) return null;
    const f = deck[back.length];
    const twin = random.next() < o.twins;
    // Twins of one family share a digit, so any two of them pair up.
    const x = twin || random.next() < 0.5 ? side[f] : 10 - side[f];
    const y = twin ? x : 10 - x;
    p.nums[m[0]] = x;
    p.nums[m[1]] = y;
    if (!reach(p, p.nums, m[0]).includes(m[1])) return null;
    back.push(m);
  }
  const way = back.reverse();
  if (moves(p, p.nums).length < 3) return null;

  let stuck = 0;
  const runs = 20;
  for (let k = 0; k < runs; k++) {
    const board = after(p, []);
    let left = size;
    while (left) {
      const list = moves(p, board);
      if (!list.length) break;
      const [a, b] = random.pick(list);
      board[a] = board[b] = 0;
      left -= 2;
    }
    if (left) stuck++;
  }
  const share = stuck / runs;
  return share >= o.stuck[0] && share <= o.stuck[1] ? spell(p, way) : null;
}

await fill('twins-and-tens', { make, same: (p) => p.split('=')[0] });
