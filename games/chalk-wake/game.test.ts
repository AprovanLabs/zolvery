import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import {
  explained,
  fault,
  finished,
  g,
  help,
  hourOf,
  lanternAt,
  lit,
  onEdge,
  options,
  read,
  search,
  skiffAt,
  turn,
  unfit,
  write,
} from './wake';

const NIGHT = '4@c3 b4@3 d2@1 a3 c4 d4 f2f1e1e2';
const cells = (text: string) => text.split(' ').map(g.parse);
const WAY = cells('b3 b2 c2 c1');
const at = () => play(game, { content: NIGHT });

describe('harbor thief', () => {
  it('keeps a bank of distinct nights', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) read(l);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one wake through %s nights', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 40) {
      const n = read(turn(puzzles.get(level, i), 5));
      const steps = onlySolution(search(n))!;
      expect(steps).toHaveLength(n.hours);
      expect(onEdge(steps[steps.length - 1])).toBe(true);
      expect(finished({ ...n, steps })).toBe(true);
      expect(n.thefts.length).toBeGreaterThan(1);
      expect(n.loops.length).toBeGreaterThan(0);
    }
  });

  it('reads, writes, and turns nights', () => {
    const n = read(NIGHT);
    expect(n.hours).toBe(4);
    expect(n.thefts.map((t) => t.hour)).toEqual([3, 1]);
    expect(read(write(n))).toEqual(n);
    for (let w = 0; w < 8; w++) {
      const t = read(turn(NIGHT, w));
      const steps = onlySolution(search(t))!;
      expect(finished({ ...t, steps })).toBe(true);
    }
    expect(turn(NIGHT, 0)).toBe(write(n));
  });

  it('rotates the daily night and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(write(a.state)).toBe(write(b.state));
    expect(write(c.state)).not.toBe(write(a.state));
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.hours).toBeLessThanOrEqual(8);
    expect(await easy.view(0)).not.toHaveProperty('solution');
  });

  it('moves lanterns around their loops', () => {
    const n = read(NIGHT);
    expect(lanternAt(n.loops[0], 0)).toBe(g.parse('f2'));
    expect(lanternAt(n.loops[0], 5)).toBe(g.parse('f1'));
    expect(lit(n.loops, g.parse('g3'), 0)).toBe(true);
    expect(lit(n.loops, g.parse('d2'), 0)).toBe(false);
    expect(lit(n.loops, g.parse('d2'), 2)).toBe(true);
  });

  it('draws back and forth', async () => {
    const m = await at();
    await m.move(['step', [[0, WAY.slice(0, 2)]]]);
    expect(hourOf(m.state)).toBe(2);
    expect(skiffAt(m.state, 3)).toBe(WAY[0]);
    expect(skiffAt(m.state, 1)).toBe(-1);
    expect(explained(m.state, m.state.thefts[0])).toBe(true);
    expect(explained(m.state, m.state.thefts[1])).toBe(false);
    await m.move(['step', [[1, []]]]);
    expect(m.state.steps).toEqual([WAY[0]]);
  });

  it('refuses impossible steps and nights', async () => {
    const m = await at();
    expect(await m.refused(['step', [[0, [g.parse('b2')]]]])).toMatch(/beside the skiff/);
    expect(await m.refused(['step', [[0, [49]]]])).toMatch(/no such/);
    expect(await m.refused(['step', [[0, [g.parse('c4')]]]])).toMatch(/barge/);
    expect(await m.refused(['step', [[0, [WAY[0], g.parse('c3')]]]])).toMatch(/own wake/);
    await expect(play(game, { content: 'abc' })).rejects.toThrow(/Write a night/);
    await expect(play(game, { content: '4@c3' })).rejects.toThrow(/exactly one/);
    expect(() => read('4@c3 c3')).toThrow(/taken/);
    expect(() => read('4@c3 a1@5')).toThrow(/after hour/);
    expect(() => read('4@c3 a1@2 b1@2')).toThrow(/two thefts/);
    expect(() => read('4@c3 a1a2a3b3')).toThrow(/close/);
  });

  it('stops at a mistake until it is undone', async () => {
    const m = await at();
    const miss = g.parse('c2');
    await m.move(['step', [[0, [miss]]]]);
    expect(fault(m.state)).toMatch(/beside barge 3/);
    expect(options(m.state)).toEqual([]);
    expect(await m.refused(['step', [[1, [g.parse('c1')]]]])).toMatch(/beside barge 3/);
    const n = read(NIGHT);
    expect(unfit(n, g.parse('f2'), 2)).toMatch(/light/);
    expect(unfit(n, g.parse('b2'), 0)).toMatch(/edge/);
    expect(finished({ ...n, steps: cells('b3 b2 b1 a1') })).toBe(false);
  });

  it('wins on reaching the edge', async () => {
    const m = await at();
    await m.move(['step', [[0, WAY]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('helps and lets the bot finish', async () => {
    expect(help({ ...read(NIGHT), steps: [g.parse('c2')], solution: WAY })).toEqual(
      WAY.slice(0, 3),
    );
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    expect(m.state.steps.length).toBeGreaterThan(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
    expect(await m.entries()).toEqual([]);
  });
});
