import { describe, expect, it } from 'vitest';
import { puzzleBank, type Random, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { generateDeal } from './make';
import {
  after,
  apply,
  cardOf,
  type Deal,
  help,
  joined,
  links,
  moves,
  read,
  readWay,
  search,
  spell,
  spellWay,
  step,
  wants,
  why,
  won,
} from './maze';
import bank from './puzzles.txt';

// Hearts are 0-2 and spades 3-5.
const TEXT = 'AH--3H2H/AS2S--3S';

const parse = (line: string) => {
  const [deal, way] = line.split('=');
  return { d: read(deal), way: readWay(way) };
};

function dice(seed: number): Random {
  let x = seed;
  const next = () => {
    x = (x * 48271) % 2147483647;
    return x / 2147483647;
  };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  return {
    next,
    int,
    die: (n = 6) => int(1, n),
    pick: (l) => l[int(0, l.length - 1)],
    shuffle: (l) => {
      const out = [...l];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

describe('maze solitaire', () => {
  it('keeps a bank of distinct deals that can be won', () => {
    const lines = bank.trim().split(/\n+/);
    expect(new Set(lines.map((l) => l.split('=')[0])).size).toBe(lines.length);
    for (const line of lines) {
      const { d, way } = parse(line);
      const end = after(d, way);
      if (!won(d, end) || `${spell(d)}=${spellWay(way)}` !== line) throw new Error(line);
    }
  });

  it.each<[Strength, number]>([
    ['easy', 20],
    ['medium', 24],
    ['hard', 30],
  ])('deals %s boards', async (level, size) => {
    expect(parse(puzzleBank(bank).get(level, 0)).d.cells).toHaveLength(size);
    const m = await play(game, { daily: false, settings: { level } });
    expect(m.state.cells).toHaveLength(size);
    expect(await m.view(0)).not.toHaveProperty('solution');
  });

  it('generates the same winnable deal from the same seed', () => {
    const a = generateDeal('easy', dice(7))!;
    expect(generateDeal('easy', dice(7))).toBe(a);
    const { d, way } = parse(a);
    expect(won(d, after(d, way))).toBe(true);
  });

  it('fills gaps beside neighbors', () => {
    const d = read(TEXT);
    expect(cardOf(d, d.cells[0])).toBe('AH');
    expect(moves(d, d.cells)).toEqual([step(3, 1), step(7, 6), step(5, 6)]);
    expect(wants(d, d.cells, 1)).toBe('This gap takes the 2♥');
    expect(why(d, d.cells, 5, 1)).toMatch(/2♥/);
    expect(links(d, d.cells)).toBe(2);
    expect(joined(d, d.cells).flatMap((j, i) => (j ? [i] : []))).toEqual([4, 5]);
    expect(won(d, apply(d.cells, step(3, 1)))).toBe(true);
  });

  it('lets any ace follow the top card and wraps around', () => {
    // 3S -- 2H | AH 3H 2S | AS -- --
    const d: Deal = read('3S--2H/AH3H2S/AS----');
    // The last gap sits before the 3 of spades at the start.
    expect(moves(d, d.cells).sort()).toEqual(
      [step(3, 1), step(6, 1), step(5, 7), step(5, 8)].sort(),
    );
    const e = read('2H--AH3H/AS2S3S--/--------');
    expect(why(e, e.cells, 3, 1)).toBe('Nothing goes in front of an ace');
    expect(wants(e, e.cells, 9)).toBe('A gap between two gaps takes nothing yet');
  });

  it('rejects broken deals', async () => {
    expect(() => read('abc')).toThrow(/rows of cards/);
    expect(() => read('AHAH3H2S/AS3S----')).toThrow(/once/);
    expect(() => read('AH2H3H/AS2S3S')).toThrow(/gaps/);
    expect(() => read('--AH2H3H/AS2S--3S')).toThrow(/already solved/);
    await expect(play(game, { content: `${TEXT}=HB` })).rejects.toThrow(/doesn't solve/);
  });

  it('refuses bad moves and wins when every suit is in order', async () => {
    const m = await play(game, { content: TEXT });
    expect(await m.refused(['step', [[0, [step(5, 1)]]]])).toMatch(/2♥/);
    expect(await m.refused(['step', [[0, [step(5, 4)]]]])).toMatch(/into a gap/);
    await m.refused(['step', [[0, [9999]]]]);
    await m.refused(['step', [[0, ['x']]]]);
    await m.move(['step', [[0, [step(3, 1)]]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('gives hints from any position', async () => {
    const { d, way } = parse(puzzleBank(bank).get('medium', 0));
    expect(help({ ...d, steps: [way[0]], solution: way })).toEqual(way.slice(0, 2));
    const stray = moves(d, d.cells).find((m) => m !== way[0])!;
    const next = help({ ...d, steps: [stray], solution: way });
    expect(after(d, next)).toEqual(next.reduce(apply, d.cells));
    expect(next.length).toBeGreaterThan(0);
    expect(search(d)).not.toBeNull();

    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    await m.move(['hint']);
    expect(m.state.steps).toHaveLength(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved easy Maze Solitaire with 1 hint');
  });
});
