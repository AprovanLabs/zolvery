import { describe, expect, it } from 'vitest';
import { LONGEST_PROMPT } from 'zolvery';
import { play } from 'zolvery/test';
import { bank, game } from './game';

describe('charades', () => {
  it('has full decks of short prompts', () => {
    expect(bank.size).toBeGreaterThan(1500);
    expect(bank.decks.length).toBeGreaterThanOrEqual(12);
    for (const d of bank.decks) {
      expect(d.ids.length).toBeGreaterThanOrEqual(60);
      expect(d.hint).toBeTruthy();
      for (const p of d.ids) expect(bank.text(p).length).toBeLessThanOrEqual(LONGEST_PROMPT);
    }
  });

  it('plays one chosen prompt a turn', async () => {
    const m = await play(game, { settings: { rounds: '3' } });
    expect(m.group.players).toEqual([]);
    await m.move(['deal', 'animals']);
    expect(m.state.stack).toHaveLength(3);
    const chosen = m.state.stack[1];
    await m.move(['record', { marks: '1', pick: 1 }]);
    expect(m.state.turns[0].prompts).toEqual([chosen]);
    expect(m.state.roster.scores).toEqual([1, 0]);
    await m.move(['deal', 'animals']);
    expect(m.state.stack).not.toContain(chosen);
    await m.move(['record', { marks: '', pick: 0 }]);
    await m.move(['fix', 0]);
    expect(m.state.roster.scores).toEqual([1, 1]);
    await m.autoplay();
    expect(m.state.turns).toHaveLength(6);
    expect(m.result).not.toBeNull();
  });

  it('plays many prompts in one turn', async () => {
    const m = await play(game, { settings: { mode: 'many' } });
    await m.move(['deal', 'mix']);
    expect(m.state.stack.length).toBeGreaterThan(20);
    await m.move(['record', '1101']);
    expect(m.state.roster.scores).toEqual([3, 0]);
    await m.move(['fix', 4]);
    expect(m.state.roster.scores).toEqual([4, 0]);
    await m.move(['finish']);
    expect(m.result?.label).toBe('Blue wins with 4 points');
  });
});
