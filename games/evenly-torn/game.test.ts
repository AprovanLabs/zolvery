import { describe, expect, it } from 'vitest';
import { textProblem, wordKey } from 'zolvery';
import { checkEntry } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  advice,
  hunch,
  LIMITS,
  nudge,
  numberIn,
  type Pair,
  pairProblem,
  splitWhole,
  step,
  tidy,
  withCatch,
} from './pair';
import { readTheme, themeAt, themeCount, themeFor } from './themes';

const MINE: Pair = ['Live in a windmill', 'Live on a raft'];
const DAY = '2027-01-05';

describe('bank', () => {
  const all = Array.from({ length: themeCount }, (_, i) => themeAt(i));

  it('holds many valid, distinct pairs that read as even', () => {
    expect(new Set(all.map((t) => t.theme)).size).toBe(themeCount);
    const seen = new Set<string>();
    const flagged: string[] = [];
    let count = 0;
    for (const t of all) {
      expect(readTheme(t, DAY)).toEqual(t);
      expect(t.examples.length).toBeGreaterThanOrEqual(8);
      expect(t.starters.length).toBeGreaterThanOrEqual(4);
      for (const p of t.examples) {
        count++;
        expect(p.map(tidy)).toEqual(p);
        checkEntry({ choices: p }, 'split');
        const h = hunch(...p);
        if (h) flagged.push(`${p.join(' | ')}: ${h.say}`);
      }
      for (const c of [...t.examples.flat(), ...t.starters]) {
        expect(tidy(c)).toBe(c);
        expect(textProblem(c, LIMITS)).toBeNull();
        expect(seen.has(wordKey(c)), c).toBe(false);
        seen.add(wordKey(c));
      }
    }
    expect(themeCount).toBeGreaterThanOrEqual(60);
    expect(count).toBeGreaterThanOrEqual(500);
    expect(flagged).toEqual([]);
  });

  it('rotates themes by day', () => {
    const two = (n: number) => String(n).padStart(2, '0');
    const days = [31, 28, 31, 30, 31, 30]
      .flatMap((len, m) =>
        Array.from({ length: len }, (_, d) => `2027-${two(m + 1)}-${two(d + 1)}`),
      )
      .slice(0, themeCount);
    expect(new Set(days.map((d) => themeFor(d).theme)).size).toBe(themeCount);
  });

  it('reads uploaded content', () => {
    expect(readTheme('Food', DAY)).toEqual(themeAt(0));
    expect(readTheme('Kites', DAY).examples).toEqual(themeFor(DAY).examples);
    const own = readTheme({ theme: 'Kites', examples: ['fly a kite? | build a kite'] }, DAY);
    expect(own).toEqual({
      theme: 'Kites',
      examples: [['Fly a kite', 'Build a kite']],
      starters: [],
    });
    expect(() => readTheme(4, DAY)).toThrow(/Content/);
    expect(() => readTheme({ title: 'x' }, DAY)).toThrow(/Content/);
    expect(() => readTheme({ theme: 'x', examples: [['a', 'A']] }, DAY)).toThrow(/Example 1/);
  });
});

describe('pairs', () => {
  it('tidies each choice', () => {
    expect(tidy('  would you rather fly, or ')).toBe('Fly');
    expect(tidy('or swim?')).toBe('Swim');
    expect(tidy('wait for')).toBe('Wait for');
    expect(tidy('iPhones forever')).toBe('iPhones forever');
    expect(splitWhole('Would you rather fly or swim?')).toEqual(['Fly', 'Swim']);
    expect(splitWhole('Tea or coffee')).toBeNull();
  });

  it('refuses missing, unfit, and matching choices', () => {
    expect(pairProblem(MINE)).toBeNull();
    expect(pairProblem('x')?.why).toMatch(/two choices/);
    expect(pairProblem(['Fly', 3])?.why).toMatch(/two choices/);
    expect(pairProblem(['Fly', ' '])).toMatchObject({ at: 1, unfinished: true });
    expect(pairProblem(['Fly, but ', 'Swim'])?.why).toMatch(/catch/);
    expect(pairProblem(['Eat a cookie', 'eat cookies'])?.why).toMatch(/same thing/);
    expect(pairProblem(['To fly', 'fly?'])?.why).toMatch(/same thing/);
    expect(pairProblem(['Visit example.com', 'Swim'])?.why).toMatch(/links/);
    expect(pairProblem(['a'.repeat(81), 'Swim'])?.why).toMatch(/80/);
  });

  it('spots lopsided wording', () => {
    expect(hunch('Fly', 'Fly and swim')?.lean).toBe(1);
    expect(hunch('Fly, but slowly', 'Fly')?.lean).toBe(1);
    expect(hunch('Fly', 'Not fly')?.say).toMatch(/says no/);
    expect(hunch('Get $10', 'Get $100')?.say).toMatch(/number/);
    expect(hunch('Free pizza', 'Give up pizza')?.lean).toBe(0);
    expect(hunch('Swim', 'Walk along the old canal path every single evening in May')?.say).toMatch(
      /longer/,
    );
    expect(hunch(...MINE)).toBeNull();
  });

  it('helps rebalance', () => {
    expect(advice('even', MINE)).toMatch(/torn/);
    expect(advice(0, MINE)).toMatch(/Sweeten B or give A a catch/);
    expect(withCatch('fly?')).toBe('Fly, but ');
    expect(withCatch('Fly, but slowly')).toBeNull();
    expect(numberIn('Get $1,000 now')).toBe(1000);
    expect(numberIn('2 cats and 3 dogs')).toBeNull();
    expect(nudge('Get $1,000 now', true)).toBe('Get $1,500 now');
    expect(nudge('Wait 10 days', false)).toBe('Wait 9 days');
    expect([step(100, false), step(250, true), step(1, false)]).toEqual([90, 300, 1]);
  });
});

describe('evenly torn', () => {
  it('enters one pair a day on a split board', async () => {
    const m = await play(game, { day: DAY });
    const today = themeFor(DAY);
    expect(m.manifest.boards[0]).toMatchObject({
      period: 'day',
      votes: { style: 'split', showcase: 10, minimum: 4 },
    });
    const v = await m.view(0);
    expect(v).toMatchObject({ theme: today.theme, pair: null, examples: [] });
    expect([...v.starters].sort()).toEqual([...today.starters].sort());

    expect(await m.refused(['submit', ['Swim', 'swim!']])).toMatch(/same thing/);
    expect(await m.refused(['submit', [...today.examples[0]].reverse()])).toMatch(/examples/);
    await m.move(['submit', ['would you rather live in a windmill', 'or live on a raft?']]);
    expect(m.result).toEqual({ winners: [0], label: 'Question submitted' });
    expect((await m.view(0)).examples).toEqual([]);
    expect(await m.entries()).toEqual([
      {
        board: 'today',
        seat: 0,
        kind: 'votes',
        entry: { choices: MINE },
        examples: today.examples.map((choices) => ({ choices })),
      },
    ]);
  });

  it('varies starters between players', async () => {
    const orders = new Set<string>();
    for (const player of ['a', 'b', 'c', 'd'])
      orders.add((await play(game, { day: DAY, player })).state.starters.join());
    expect(orders.size).toBeGreaterThan(1);
  });

  it('finishes by bot, even when uploads copy its pairs', async () => {
    const m = await play(game, { day: DAY });
    await m.autoplay();
    const first = m.state.pair!;
    const n = await play(game, { content: { theme: 'Odd', examples: [first] } });
    await n.autoplay();
    const o = await play(game, { content: { theme: 'Odd', examples: [first, n.state.pair!] } });
    await o.autoplay();
    expect(await o.entries()).toHaveLength(1);
  });

  it('keeps practice off the board and shows examples after', async () => {
    const m = await play(game, { daily: false, seed: 'p' });
    expect((await m.view(0)).examples).toEqual([]);
    await m.move(['submit', MINE]);
    expect(m.result?.label).toBe('Practice question finished');
    expect((await m.view(0)).examples).toHaveLength(3);
    expect(await m.entries()).toEqual([]);
  });
});
