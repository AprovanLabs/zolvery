import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { puzzleBank, solvePuzzle } from 'zolvery';
import {
  answers,
  blocksOf,
  done,
  help,
  layoutOf,
  now,
  pack,
  readBars,
  readWay,
  track,
  unpack,
  writeBars,
} from '../../games/out-the-back-gate/yard';
import { LEVELS, make, mapYard, retreats, same, usedBy } from '../puzzles/out-the-back-gate/make';

const text = readFileSync('games/out-the-back-gate/puzzles.txt', 'utf8');
const bank = puzzleBank(text);
const stored = answers(text);
const LEVEL = ['easy', 'medium', 'hard'] as const;
const yards = (level: (typeof LEVEL)[number]) =>
  Array.from({ length: bank.count(level) }, (_, i) => {
    const line = bank.get(level, i);
    const [board, way] = line.split('=');
    return { line, board, bars: readBars(board), way: readWay(way) };
  });

describe('out the back gate bank', () => {
  it('holds more than a year of dailies and no repeats', () => {
    expect(bank.count('medium')).toBeGreaterThanOrEqual(366);
    const all = LEVEL.flatMap(yards).map((y) => same(y.line));
    expect(new Set(all).size).toBe(all.length);
  });

  for (const level of LEVEL)
    it(`grades ${level} yards by moves and retreats`, () => {
      const L = LEVELS[level];
      for (const { line, board, bars, way } of yards(level)) {
        expect(writeBars(bars)).toBe(board);
        const y = stored.read(line);
        expect(done({ ...y, steps: way })).toBe(true);
        expect(way.length).toBeGreaterThanOrEqual(L.moves[0]);
        expect(way.length).toBeLessThanOrEqual(L.moves[1]);
        expect(usedBy(way)).toBeGreaterThanOrEqual(L.used);
        const back = retreats(bars, way);
        expect(back).toBeGreaterThanOrEqual(L.retreats[0]);
        expect(back).toBeLessThanOrEqual(L.retreats[1]);
      }
    });

  it('stores a shortest way out', () => {
    for (const level of LEVEL) {
      const list = yards(level);
      for (let i = 0; i < list.length; i += 10) {
        const { bars, way } = list[i];
        expect(mapYard(bars, 20000)!.far[0]).toBe(way.length);
      }
    }
    const { bars, way } = yards('medium')[3];
    const found = solvePuzzle(
      bars.map((b) => b.at),
      track(bars).space,
      { nodes: 20000 },
    );
    expect(found.moves).toHaveLength(way.length);
  });

  it('agrees with the shared block rules', () => {
    for (const { bars, way } of yards('hard').slice(0, 20)) {
      const layout = layoutOf(bars);
      const t = track(bars);
      let b = blocksOf(bars);
      for (const m of way) {
        const order = (l: number[]) => l.sort((x, y) => x - y);
        expect(order(t.moves(b.map((x) => x.at)))).toEqual(order(layout.moves(b).map(pack)));
        b = layout.apply(b, unpack(m));
      }
    }
  });

  it('makes the same yard from the same seed', () => {
    for (const level of ['easy', 'medium'] as const) {
      const a = make('seed', level)!;
      expect(make('seed', level)).toBe(a);
      const y = stored.read(a);
      expect(y.par).toBeGreaterThanOrEqual(LEVELS[level].moves[0]);
    }
  });

  it('finishes with hints alone after wandering off', () => {
    for (const level of LEVEL) {
      const list = yards(level);
      for (let i = 0; i < list.length; i += 15) {
        const { line, bars, way } = list[i];
        const y = stored.read(line);
        const t = track(bars);
        let steps: number[] = [];
        for (let k = 0; k < 6; k++) {
          const open = t.moves(now(y, steps).map((b) => b.at)).filter((m) => m !== 0);
          steps.push(open[(i * 7 + k * 13) % open.length]);
        }
        for (let k = 0; k < way.length + 10 && !done({ ...y, steps }); k++)
          steps = help({ ...y, steps, solution: way });
        expect(done({ ...y, steps })).toBe(true);
      }
    }
  });
});
