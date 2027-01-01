import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import {
  beamSearch,
  explorePuzzle,
  type PuzzleSpace,
  puzzleMaker,
  setbacks,
  solvePuzzle,
  trialWins,
} from './explore';

const random = () => chance('ab'.repeat(32));
// Count up to 10 by ones and threes.
const count: PuzzleSpace<number, number> = {
  moves: (n) => [1, 3].filter((m) => n + m <= 10),
  apply: (n, m) => n + m,
  key: String,
  solved: (n) => n === 10,
};

describe('exploring puzzles', () => {
  it('finds the shortest solution', () => {
    const s = solvePuzzle(0, count);
    expect(s.moves).toHaveLength(4);
    expect(s.end).toBe(10);
    expect(solvePuzzle(0, count, { nodes: 3 })).toMatchObject({ moves: null, cut: true });
    expect(solvePuzzle(0, count, { depth: 2 })).toMatchObject({ moves: null, cut: false });
  });
  it('lists every reachable position', () => {
    const e = explorePuzzle(0, count);
    expect(e.states).toHaveLength(11);
    const i = e.find(7);
    expect(e.depth[i]).toBe(3);
    expect(e.line(i)).toHaveLength(4);
    expect(e.path(i).reduce((a, b) => a + b)).toBe(7);
  });
  it('follows the best lines', () => {
    expect(beamSearch(0, count, { score: (n) => n, width: 1 }).moves).toHaveLength(4);
    const open = { ...count, solved: undefined };
    expect(beamSearch(0, open, { score: (n) => -Math.abs(n - 5) }).end).toBe(5);
  });
  it('measures careless play', () => {
    expect(trialWins(0, count, { random: random(), depth: 20 })).toBe(1);
    expect(trialWins(0, count, { random: random(), depth: 3 })).toBe(0);
    expect(trialWins(0, count, { random: random(), depth: 4, score: (n) => n })).toBe(1);
    expect(trialWins(0, count, { random: random(), depth: 20, most: 0.1 })).toBeLessThan(0.2);
    expect(setbacks([1, 3, 2, 5, 4], (n) => n)).toBe(2);
  });
  it('makes the same puzzle from the same seed', () => {
    const make = puzzleMaker((level, r) => (r.next() < 0.5 ? `${level}${r.int(0, 1e9)}` : null));
    expect(make('a', 'easy')).toBe(make('a', 'easy'));
    expect(make('a', 'easy')).not.toBe(make('b', 'easy'));
    expect(puzzleMaker(() => null, 3)('a', 'hard')).toBeNull();
  });
});
