import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { bank, game } from './game';

describe('watch me draw', () => {
  it('has plenty of short prompts at every level of every deck', () => {
    expect(bank.size).toBeGreaterThanOrEqual(900);
    expect(bank.decks.length).toBeGreaterThanOrEqual(5);
    for (const d of bank.decks) {
      expect(d.hint).toBeTruthy();
      for (const level of [1, 2, 3]) expect(bank.count(d.id, { level })).toBeGreaterThanOrEqual(40);
    }
    const odd = bank.mix.ids.map(bank.text).filter((t) => t.length > 32 || /[0-9]/.test(t));
    expect(odd).toEqual([]);
  });

  it('scores a drawing by its level and a steal for one point', async () => {
    const m = await play(game);
    await m.move(['deal', { deck: 'mix' }]);
    expect(m.state.stack.map(bank.level)).toEqual([1, 2, 3]);
    await m.move(['record', { marks: '1', pick: 2 }]);
    expect(m.state.roster.scores).toEqual([3, 0]);
    await m.move(['deal', { deck: 'food' }]);
    await m.move(['record', { marks: 's', pick: 1 }]);
    expect(m.state.roster.scores).toEqual([4, 0]);
  });

  it('deals quicker prompts for a turn of many', async () => {
    const m = await play(game);
    await m.move(['deal', { deck: 'animals', choices: { mode: 'many', pen: 'line' } }]);
    expect(m.state.stack.length).toBe(20);
    expect(m.state.stack.every((p) => bank.level(p) <= 2)).toBe(true);
    await m.move(['record', '1101']);
    expect(m.state.roster.scores).toEqual([3, 0]);
    await m.move(['deal', { deck: 'animals', choices: { pen: 'free' } }]);
    expect(m.state.choices.pen).toBe('free');
  });

  it('keeps one shared score together, without steals', async () => {
    const m = await play(game);
    await m.move([
      'deal',
      { deck: 'mix', roster: { kind: 'together', count: 1 }, choices: { rounds: 2 } },
    ]);
    await m.refused(['record', { marks: 's', pick: 0 }]);
    await m.move(['record', { marks: '1', pick: 1 }]);
    await m.move(['deal', { deck: 'mix' }]);
    await m.move(['record', { marks: '1', pick: 0 }]);
    await m.move(['finish']);
    expect(m.result?.label).toBe('3 points');
  });

  it('plays to the end by itself', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.state.turns.length).toBe(6);
    expect(m.result).toBeTruthy();
  });
});
