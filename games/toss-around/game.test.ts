import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { bank, FEWEST, holder, offLimits, used } from './rules';

describe('toss around', () => {
  it('has plenty of words and sidestep cards', () => {
    expect(bank.size).toBeGreaterThan(1000);
    const cards = bank.mix.ids.filter((p) => offLimits(p).length);
    expect(cards.length).toBeGreaterThanOrEqual(500);
    for (const d of bank.decks)
      expect(bank.count(d.id, { where: (p) => offLimits(p).length > 0 })).toBeGreaterThan(FEWEST);
    for (const p of cards) {
      const off = offLimits(p).map((w) => w.toLowerCase());
      expect(new Set(off).size).toBe(4);
      const words = bank
        .text(p)
        .toLowerCase()
        .split(/[\s-]+/);
      for (const w of off) for (const part of w.split(' ')) expect(words).not.toContain(part);
    }
  });

  it('follows the screen around', () => {
    expect(holder(0, '101')).toBe(0);
    expect(used(0, '0100')).toEqual([1, 2]);
  });

  it('scores for the team not holding the screen', async () => {
    await expect(play(game, { settings: { target: '4' } })).rejects.toThrow();
    const m = await play(game, { settings: { target: '3' } });
    await m.refused(['record', '1']);
    expect(m.group.players).toEqual([]);
    await m.regroup({ players: 5 });
    expect(m.state.roster.members[0]).toHaveLength(3);
    await m.move(['deal', 'mix']);
    await expect(m.regroup({ players: 6 })).rejects.toThrow(/Finish/);
    await m.refused(['record', '0000']);
    await m.refused(['record', 'x']);
    const dealt = m.state.stack;
    await m.move(['record', '101']);
    expect(m.state.roster.scores).toEqual([0, 1]);
    expect(m.state.rounds[0].open).toBe(dealt[3]);
    await m.move(['swap']);
    expect(m.state.roster.scores).toEqual([1, 0]);
    await m.move(['deal', 'mix']);
    expect(m.state.stack.some((p) => dealt.slice(0, 4).includes(p))).toBe(false);
    await m.move(['record', '1']);
    expect(m.state.rounds[1].who).toBe(1);
    expect(m.state.roster.scores).toEqual([1, 1]);
    await m.autoplay();
    expect(Math.max(...m.state.roster.scores)).toBe(3);
    expect(m.result?.label).toMatch(/wins with 3 points/);
  });

  it('deals only sidestep cards and ends a round on a slip too many', async () => {
    const m = await play(game, { settings: { mode: 'sidestep' } });
    await m.move(['deal', 'clothes']);
    expect(m.state.stack.every((p) => offLimits(p).length === 4)).toBe(true);
    await m.refused(['record', '0xxx1']);
    await m.move(['record', '0xxx']);
    expect(m.state.rounds[0]).toMatchObject({ winner: 1, slipped: true, open: -1 });
    await m.move(['finish']);
    expect(m.result?.label).toBe('Orange wins with 1 point');
  });
});
