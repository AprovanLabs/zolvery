// Generates Roomy Camp puzzles: scatter tents, give each a tree, and keep the
// boards that reasoning alone solves.
import { onlySolution, type Random, type Strength } from 'zolvery';
import { deducer, read, search, shapeOf } from '../../games/roomy-camp/camp';
import { fill, sameBoard } from './bank';

// `least` and `most` bound how many squares stay open after the plainest steps.
const LEVELS = {
  easy: { size: 6, tents: 7, zeros: 3, least: 0, most: 0 },
  medium: { size: 8, tents: 13, zeros: 2, least: 0, most: 8 },
  hard: { size: 10, tents: 19, zeros: 2, least: 10, most: 100 },
};

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const g = shapeOf(o.size);
  const board = g.fill('.');
  const tents: number[] = [];
  for (const i of random.shuffle(g.cells)) {
    if (tents.length === o.tents) break;
    if (g.around[i].some((j) => board[j] === 'A')) continue;
    board[i] = 'A';
    tents.push(i);
  }
  if (tents.length < o.tents) return null;
  for (const t of tents) {
    const free = g.side[t].filter((j) => board[j] === '.');
    if (!free.length) return null;
    board[random.pick(free)] = 'T';
  }
  const text = board.join('');
  const camp = read(text);
  if ([...camp.rows, ...camp.cols].filter((n) => !n).length > o.zeros) return null;

  const left = (deep: boolean) => {
    const d = deducer(camp, deep);
    const s = d.start();
    return d.settle(s) ? d.left(s) : 99;
  };
  const plain = left(false);
  if (plain < o.least || plain > o.most || (plain > 0 && left(true) > 0)) return null;
  return onlySolution(search(camp)) ? text : null;
}

await fill('roomy-camp', { make, same: sameBoard });
