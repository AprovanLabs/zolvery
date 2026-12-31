// Generates Kakuro puzzles: draw a small symmetric layout, fill it with
// digits, and nudge digits until reasoning alone solves it.
import { onlySolution, type Random, type Strength } from 'zolvery';
import {
  deducer,
  flip,
  open,
  type Puzzle,
  type Run,
  runsOf,
  search,
  sets,
  spell,
} from '../../games/kakuro/runs';
import { fill } from './bank';

// Sizes count the inner grid. `left` bounds cells open after the plainest
// steps, and `sure` the runs that only one set of digits fits.
const LEVELS = {
  easy: { rows: 4, cols: 4, longest: 3, least: 10, blocks: 2, sure: 3, left: [0, 0] },
  medium: { rows: 5, cols: 5, longest: 4, least: 16, blocks: 4, sure: 2, left: [2, 8] },
  hard: { rows: 6, cols: 6, longest: 4, least: 22, blocks: 6, sure: 1, left: [8, 36] },
};

type Level = (typeof LEVELS)['easy'];

function layout(o: Level, random: Random): number[] | null {
  const rows = o.rows + 1;
  const cols = o.cols + 1;
  const cells = Array.from({ length: rows * cols }, (_, i) => (i >= cols && i % cols ? 1 : 0));
  const at = (r: number, c: number) => (r + 1) * cols + c + 1;
  const block = (r: number, c: number) => {
    cells[at(r, c)] = 0;
    cells[at(o.rows - 1 - r, o.cols - 1 - c)] = 0;
  };
  const sound = () => {
    const runs = runsOf(cols, cells)!;
    return runs.every((r) => r.cells.length >= 2);
  };
  const tryBlock = (i: number) => {
    const r = Math.floor(i / cols) - 1;
    const c = (i % cols) - 1;
    const before = cells.slice();
    block(r, c);
    if (sound()) return true;
    cells.splice(0, cells.length, ...before);
    return false;
  };
  for (let k = 0; k < random.int(0, o.blocks); k++)
    tryBlock(at(random.int(0, o.rows - 1), random.int(0, o.cols - 1)));
  for (let guard = 0; guard < 20; guard++) {
    const long = runsOf(cols, cells)!.find((r) => r.cells.length > o.longest);
    if (!long) break;
    const spots = random.shuffle(
      long.cells.filter((_, j) => j !== 1 && j !== long.cells.length - 2),
    );
    if (!spots.some(tryBlock)) return null;
  }
  const live = cells.flatMap((v, i) => (v ? [i] : []));
  if (live.length < o.least) return null;
  // One connected grid.
  const seen = new Set([live[0]]);
  for (const i of seen)
    for (const j of [i - 1, i + 1, i - cols, i + cols])
      if (cells[j] && !(j === i + 1 && j % cols === 0)) seen.add(j);
  return seen.size === live.length ? cells : null;
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const cells = layout(o, random);
  if (!cells) return null;
  const rows = o.rows + 1;
  const cols = o.cols + 1;
  const shape = runsOf(cols, cells)!;
  const through = new Map<number, Run[]>();
  for (const r of shape) for (const i of r.cells) through.set(i, [...(through.get(i) ?? []), r]);
  const live = [...through.keys()].sort((a, b) => a - b);
  const free = (i: number) =>
    [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) =>
      through.get(i)!.every((r) => r.cells.every((j) => j === i || cells[j] !== d)),
    );

  // Each run leans low or high, which makes its clue tell more.
  const lean = new Map(shape.map((r) => [r, random.next() < 0.5 ? -1 : 1]));
  for (const i of live) cells[i] = 0;
  for (const i of random.shuffle(live)) {
    const pull = through.get(i)!.reduce((a, r) => a + lean.get(r)!, 0);
    const opts = free(i).map((d) => ({ d, w: (d - 5) * pull + random.next() * 6 }));
    if (!opts.length) return null;
    opts.sort((a, b) => b.w - a.w);
    cells[i] = opts[0].d;
  }

  const puzzle = (): Puzzle => ({ rows, cols, runs: runsOf(cols, cells)! });
  const cost = () => {
    const p = puzzle();
    const sure = p.runs.filter((r) => sets(r.cells.length, r.sum).length === 1).length;
    const d = deducer(p);
    const can = d.start();
    d.settle(can, false);
    const plain = open(can);
    if (plain) d.settle(can, true);
    const miss = Math.max(0, o.left[0] - plain, plain - o.left[1], o.sure - sure);
    return open(can) * 4 + miss;
  };

  let now = cost();
  for (let k = 0; k < 400 && now > 0; k++) {
    const i = random.pick(live);
    const was = cells[i];
    const opts = free(i).filter((d) => d !== was);
    if (!opts.length) continue;
    cells[i] = random.pick(opts);
    const c = cost();
    if (c <= now) now = c;
    else cells[i] = was;
  }
  if (now > 0) return null;
  const found = onlySolution(search(puzzle(), 2, 1));
  return found && found.join() === cells.join() ? spell(rows, cols, cells) : null;
}

await fill('kakuro', { make, same: (p) => [p, flip(p)].sort()[0] });
