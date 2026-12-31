import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { after, board, choices, type Field, GOAL, g, over } from './rules';

const N = g.size;

/** How many color changes `seat` needs to reach each tile. */
function distance(f: Field, seat: number): Int8Array {
  const d = new Int8Array(N).fill(99);
  // Tiles bucketed by distance.
  const buckets: number[][] = [[]];
  for (let i = 0; i < N; i++)
    if (f.owner[i] === seat) {
      d[i] = 0;
      buckets[0].push(i);
    }
  for (let k = 0; k < buckets.length; k++) {
    const list = buckets[k];
    if (!list) continue;
    for (let n = 0; n < list.length; n++) {
      const i = list[n];
      if (d[i] < k) continue;
      for (const j of board.neighbors(i)) {
        if (f.owner[j] >= 0) continue;
        const step = k > 0 && f.tiles[j] === f.tiles[i] ? 0 : 1;
        const e = k + step;
        if (e < d[j]) {
          d[j] = e;
          if (!buckets[e]) buckets[e] = [];
          buckets[e].push(j);
        }
      }
    }
  }
  return d;
}

function value(f: Field, me: number) {
  if (f.counts[me] >= GOAL) return WIN;
  if (f.counts[1 - me] >= GOAL) return -WIN;
  const a = distance(f, me);
  const b = distance(f, 1 - me);
  const edge = f.turn === me ? 0.5 : -0.5;
  let v = (f.counts[me] - f.counts[1 - me]) * 1.0;
  for (let i = 0; i < N; i++) {
    if (f.owner[i] >= 0) continue;
    const lead = b[i] - a[i] + edge;
    v += lead > 1 ? 0.8 : lead < -1 ? -0.8 : lead * 0.5;
  }
  return v;
}

export function choose(f: Field, strength: Strength, random: Random): number {
  const me = f.turn;
  const list = choices(f);
  const won = (c: number) => after(f, c).counts[me] - f.counts[me];
  if (strength === 'easy') return bestOf(list, (c) => won(c) + random.next() * 4, random)!;
  if (strength === 'medium')
    return bestOf(list, (c) => value(after(f, c), me) + random.next() * 6, random)!;
  const root: Field = { tiles: f.tiles, owner: f.owner, held: f.held, counts: f.counts, turn: me };
  return search(root, {
    moves: choices,
    apply: after,
    score: (x) => value(x, me),
    over,
    seat: me,
    nodes: 300,
    depth: 6,
    random,
  }).move!;
}
