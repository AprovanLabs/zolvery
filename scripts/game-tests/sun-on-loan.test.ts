import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { puzzleBank, readSteps, type Shove, solvePuzzle } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from '../../games/sun-on-loan/game';
import mini from '../../games/sun-on-loan/mini';
import { beam, board } from '../../games/sun-on-loan/rules';
import { effort, FLOWERS, LEVELS, make, same } from '../puzzles/sun-on-loan/generate';

const text = readFileSync('games/sun-on-loan/puzzles.txt', 'utf8');
const bank = puzzleBank(text);
const rules = board.rules(text);
const LEVEL = ['easy', 'medium', 'hard'] as const;

function garden(line: string) {
  const p = rules.read(line);
  const way = readSteps(line.split('=')[1]);
  const room = board.room(p);
  const all = board.replay(p, way);
  const path: Shove[] = [];
  for (let i = 1; i < all.length; i++) {
    const block = all[i].blocks.findIndex((c, k) => c !== all[i - 1].blocks[k]);
    if (block >= 0) path.push({ steps: [way[i - 1]], block, way: way[i - 1], to: all[i] });
  }
  return { line, p, way, room, all, path, end: all[all.length - 1] };
}

const gardens = (level: (typeof LEVEL)[number]) =>
  Array.from({ length: bank.count(level) }, (_, i) => garden(bank.get(level, i)));

function fits(level: (typeof LEVEL)[number], g: ReturnType<typeof garden>) {
  const L = LEVELS[level];
  expect(g.room.extra.flowers).toHaveLength(FLOWERS);
  expect(g.all).toHaveLength(g.way.length + 1);
  expect(board.won(g.room, g.end)).toBe(true);
  expect(beam(g.room, g.room.start).lit.length).toBeLessThanOrEqual(1);
  expect(beam(g.room, g.end).used.length).toBeGreaterThanOrEqual(L.bends);
  expect(g.path.length).toBeGreaterThanOrEqual(L.pushes[0]);
  expect(g.path.length).toBeLessThanOrEqual(L.pushes[1]);
  expect(g.way.length).toBeLessThanOrEqual(L.steps);
  const e = effort(g.path);
  expect(e.moved).toBeGreaterThanOrEqual(L.moved);
  expect(e.turns).toBeGreaterThanOrEqual(L.turns);
}

describe('sun on loan bank', () => {
  it('holds more than a year of distinct dailies', () => {
    expect(bank.count('medium')).toBeGreaterThanOrEqual(366);
    const lines = text.trim().split(/\n+/);
    expect(new Set(lines.map(same)).size).toBe(lines.length);
  });

  for (const level of LEVEL)
    it(`stores solvable ${level} gardens that suit the level`, () => {
      for (const g of gardens(level)) fits(level, g);
    });

  it('stores answers with the fewest pushes', () => {
    for (const level of LEVEL) {
      const list = gardens(level);
      for (let i = 0; i < list.length; i += 50) {
        const { room, path } = list[i];
        const found = solvePuzzle(room.start, board.space(room), { nodes: LEVELS[level].cap });
        expect(found.moves).toHaveLength(path.length);
      }
    }
  });

  it('makes the same garden from the same seed', () => {
    for (const level of ['easy', 'medium'] as const) {
      const line = make('sun-on-loan/0', level)!;
      expect(line).toBe(bank.get(level, 0));
      fits(level, garden(line));
    }
  });

  it('knows a mirrored garden', () => {
    expect(same('#v../.r*./@.f.')).toBe(same('..v#/.*f./.r.@'));
    expect(same('#v../.r*./@.f.')).not.toBe(same('..v#/.*r./.f.@'));
  });

  it('finishes with hints alone after wandering off', () => {
    const list = gardens('medium');
    for (let i = 0; i < list.length; i += 20) {
      const { way, room } = list[i];
      const p = { ...list[i].p, hints: 0, level: null };
      let steps: number[] = [];
      let at = room.start;
      for (let k = 0; k < 30; k++) {
        const d = (k * 7 + i + (k >> 2)) % 4;
        const q = board.step(room, at, d);
        if (q && !board.won(room, q)) {
          steps.push(d);
          at = q;
        }
      }
      for (let k = 0; k <= way.length && !rules.done({ ...p, steps }); k++)
        steps = rules.help({ ...p, steps, solution: way });
      expect(rules.done({ ...p, steps })).toBe(true);
    }
  });

  it('lets the bot finish at every level', async () => {
    for (const level of LEVEL) {
      const m = await play(game, { settings: { level } });
      await m.autoplay();
      expect(m.result?.winners).toEqual([0]);
    }
  });

  it('describes a garden in mini mode', async () => {
    const m = await play(game, { content: '...*./>.r../.@.../....r' });
    const view = await m.mini(mini, { seat: 0 });
    expect(view.score).toBe('0/1');
    expect(JSON.stringify(view)).toContain('Light from row 2, column 1 goes right, then up');
    await m.move(['step', [[0, readSteps('ur')]]]);
    expect((await m.mini(mini, { seat: 0 })).score).toBe('1/1');
  });
});
