import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import { distinctDays, forDay, readPuzzle, solves, writePuzzle } from './rules';

const PUZZLE = '6k1/q1rb1r2/1p2p1pR/pP1pP3/P2P4/2B3P1/5PK1/7R w - - h7g6=h6h8 g8g7 h1h7';

it('reads puzzles and refuses broken ones', () => {
  const p = readPuzzle(PUZZLE.split('=')[0]);
  expect(writePuzzle(p)).toBe(PUZZLE.split('=')[0]);
  expect(solves(p, ['h6h8', 'g8g7', 'h1h7'])).toBe(true);
  expect(solves(p, ['h6h8', 'g8g7', 'h1h6'])).toBe(false);
  expect(() => readPuzzle('8/8/8 w - -')).toThrow(/legal/);
});

it('refuses bad moves and hides the answer', async () => {
  const m = await play(game, { content: PUZZLE });
  expect((await m.view(0)).line).toBeNull();
  expect(await m.refused(['play', 'nope'])).toMatch(/e2e4/);
  expect(await m.refused(['play', 'h6h1'])).toMatch(/allowed/);
});

it('answers the right move and ranks the solve', async () => {
  const m = await play(game, { content: PUZZLE, daily: true });
  await m.move(['play', 'g3g4']);
  expect(m.state).toMatchObject({ spent: 1, miss: 'g3g4', played: [] });
  expect(await m.refused(['play', 'g3g4'])).toMatch(/already/);
  await m.move(['play', 'h6h8']);
  expect(m.state).toMatchObject({ played: ['h6h8', 'g8g7'], miss: null, missed: [] });
  await m.move(['play', 'h1h7']);
  expect(m.result).toEqual({ winners: [0], label: 'Solved in 2 tries' });
  expect(await m.entries()).toMatchObject([{ board: 'today' }]);
});

it('charges a try for a hint and keeps the last try', async () => {
  const m = await play(game, { content: PUZZLE });
  await m.move(['hint']);
  expect(m.state).toMatchObject({ spent: 1, hint: 'h6' });
  expect(await m.refused(['hint'])).toMatch(/already/);
  await m.move(['play', 'g3g4']);
  await m.move(['play', 'h6h8']);
  expect(await m.refused(['hint'])).toMatch(/last/);
});

it('shows the solution when tries run out', async () => {
  const m = await play(game, { content: PUZZLE, daily: true });
  for (const miss of ['g3g4', 'f2f3', 'f2f4']) await m.move(['play', miss]);
  expect(m.result).toEqual({ winners: [], label: 'Out of tries' });
  expect((await m.view(0)).line).toEqual(['h6h8', 'g8g7', 'h1h7']);
  expect(await m.entries()).toHaveLength(0);
});

it('lets the player give up', async () => {
  const m = await play(game, { content: PUZZLE });
  await m.move(['quit']);
  expect(m.result).toEqual({ winners: [], label: 'Gave up' });
  expect((await m.view(0)).line).toHaveLength(3);
});

it('keeps a long supply of daily puzzles', () => {
  expect(distinctDays(puzzles)).toBeGreaterThanOrEqual(700);
  expect(forDay(puzzles, '2027-01-04')).not.toBe(forDay(puzzles, '2027-01-05'));
});

it('lets a bot finish', async () => {
  const m = await play(game, { daily: false });
  await m.autoplay();
  expect(m.result?.winners).toEqual([0]);
});

it('finds the answer to a small uploaded puzzle', async () => {
  const m = await play(game, { content: '7k/8/5K2/8/8/8/8/6R1 w - -' });
  await m.autoplay();
  expect(m.result?.winners).toEqual([0]);
  const busy = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - -';
  await expect(play(game, { content: busy })).rejects.toThrow(/No answer/);
});
