import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { puzzleBank, readSteps, type Strength, solvePuzzle } from 'zolvery';
import { board, pen } from '../../games/just-enough-grass/field';
import { LEVELS, make } from '../puzzles/just-enough-grass/make';

const bank = readFileSync('games/just-enough-grass/puzzles.txt', 'utf8');
const puzzles = puzzleBank(bank);
const rules = board.rules(bank);

it.each<Strength>(['easy', 'medium', 'hard'])('stores sound %s fields', (level) => {
  const L = LEVELS[level];
  const seen = new Set<string>();
  for (let i = 0; i < puzzles.count(level); i++) {
    const line = puzzles.get(level, i);
    seen.add(board.same(line));
    const [text, way] = line.split('=');
    const f = board.room(text);
    const steps = readSteps(way);
    const all = board.replay({ board: text }, steps);
    expect(all).toHaveLength(steps.length + 1);
    expect(board.won(f, all[all.length - 1])).toBe(true);
    expect(pen(f, f.start).cells.length).toBeGreaterThan(f.extra.size);
    const pushes = all.filter((p, k) => k > 0 && board.shifted(f, all[k - 1], p)).length;
    expect(pushes).toBeGreaterThanOrEqual(L.pushes[0]);
    expect(pushes).toBeLessThanOrEqual(L.pushes[1]);
    if (i % 40 === 0) {
      expect(solvePuzzle(f.start, board.space(f), { nodes: L.nodes[1] }).moves).toHaveLength(
        pushes,
      );
      // Hints lead home from anywhere the dog wanders.
      for (const c of board.reach(f, f.start).filter((_, k) => k % 9 === 4)) {
        let mine = board.walkTo(f, f.start, c)!;
        for (let h = 0; h <= pushes && !board.won(f, board.now({ board: text }, mine)); h++)
          mine = rules.help({ board: text, steps: mine, solution: steps } as any);
        expect(board.won(f, board.now({ board: text }, mine))).toBe(true);
      }
    }
  }
  expect(seen.size).toBe(puzzles.count(level));
});

it('makes the same field from the same seed', () => {
  const a = make('seed', 'easy');
  expect(a).toBeTruthy();
  expect(make('seed', 'easy')).toBe(a);
  expect(board.rules().read(a!)).toBeTruthy();
});
