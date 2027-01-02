import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import { RULES, ruleOf, sayRule, score } from './grammar';
import { checked, read } from './rules';

const content = puzzles.get('medium', 0);
const p = read(content);
const answers = p.tests.map((d) => score(ruleOf(p.rule)!, d));

describe('which pips', () => {
  it('scores rows', () => {
    const d = [2, 5, 3, 3, 6];
    expect(score(ruleOf('add.even')!, d)).toBe(8);
    expect(score(ruleOf('count.odd')!, d)).toBe(3);
    expect(score(ruleOf('add.up-l')!, d)).toBe(11);
    expect(score(ruleOf('gap.ends')!, d)).toBe(4);
    expect(score(ruleOf('add.r-lo')!, d)).toBe(17);
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
    expect(sayRule(ruleOf('add.up-l')!)).toBe('Add up the dice higher than their left neighbor.');
  });

  it('hides the rule and wins after three rows', async () => {
    const m = await play(game, { content, daily: true });
    const v = await m.view(0);
    expect(v.rule).toBeNull();
    expect(v.tests).toEqual([{ dice: p.tests[0], score: null }]);
    await m.refused(['guess', -1]);
    await m.refused(['guess', 'x' as any]);
    await m.move(['guess', 99]);
    await m.move(['hint']);
    expect((await m.view(0)).family).toBe(ruleOf(p.rule)!.which.family);
    await m.move(['hint']);
    expect((await m.view(0)).how).toBe(ruleOf(p.rule)!.how);
    await m.refused(['hint']);
    for (const a of answers) await m.move(['guess', a]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved with 1 miss and 2 hints' });
    expect((await m.view(0)).rule).toBe(p.rule);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 3 }]);
  });

  it('ends after three misses', async () => {
    const m = await play(game, { content, daily: true });
    for (const n of [97, 98, 99]) await m.move(['guess', n]);
    expect(m.result).toEqual({ winners: [], label: 'Scored 0 of 3' });
    expect((await m.view(0)).tests.map((t) => t.score)).toEqual(answers);
  });

  it('refuses unclear puzzles and lets the bot solve', async () => {
    expect(() => read('12345 / 12345 = add.even')).toThrow();
    expect(() => checked(read('11111 11111 11111 / 12345 12345 12345 = add.even'))).toThrow();
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    expect((await m.view(0)).level).toBe('easy');
    await m.autoplay();
    expect(m.result?.label).toBe('Solved without a miss');
  });
});
