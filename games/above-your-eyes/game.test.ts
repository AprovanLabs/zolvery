import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { cardKey, LONGEST, readBank, writeDecks } from './decks';
import { game } from './game';
import { bank, FEWEST, homeOf, leftIn, MIX, STACK, score, seenIn } from './session';

const round = (deck: string): ['deal', string] => ['deal', deck];

describe('above your eyes', () => {
  it('has many full decks of readable, distinct cards', () => {
    const { decks, cards } = bank();
    expect(decks.length).toBeGreaterThanOrEqual(20);
    expect(cards.length).toBeGreaterThan(5000);
    expect(new Set(cards.map(cardKey)).size).toBe(cards.length);
    expect(cards.filter((c) => c.length > LONGEST || c !== c.trim() || !c)).toEqual([]);
    for (const d of decks) {
      expect(d.ids.length).toBeGreaterThanOrEqual(150);
      expect(new Set(d.ids).size).toBe(d.ids.length);
      expect(d.hint).toBeTruthy();
    }
  });

  it('gives a card in two decks one number', () => {
    const b = readBank(
      writeDecks([
        { id: 'a', name: 'A', hint: 'x', cards: ['The Lion King', 'Up'] },
        { id: 'b', name: 'B', hint: 'y', cards: ['Lion king', 'Coco'] },
      ]),
    );
    expect(b.cards).toEqual(['The Lion King', 'Up', 'Coco']);
    expect(b.decks[1].ids).toEqual([0, 2]);
  });

  it('scores a round and lets answers be fixed', async () => {
    const m = await play(game);
    expect(await m.refused(['record', '1'])).toMatch(/deck/);
    expect(await m.refused(['finish'])).toMatch(/round/);
    await m.move(['deal', 'animals']);
    const stack = m.state.stack;
    expect(stack).toHaveLength(STACK);
    expect(await m.refused(['record', '12'])).toMatch(/fit/);
    expect(await m.refused(['record', '1'.repeat(STACK + 1)])).toMatch(/fit/);
    await m.move(['record', '1101']);
    expect(score(m.state.rounds[0])).toBe(3);
    expect(m.state.rounds[0].open).toBe(stack[4]);
    await m.move(['fix', 2]);
    await m.move(['fix', 0]);
    await m.move(['fix', 0]);
    expect(score(m.state.rounds[0])).toBe(4);
    expect(await m.refused(['fix', 4])).toMatch(/No such/);
    await m.move(['leave']);
    expect(await m.refused(['fix', 0])).toMatch(/closed/);
    await m.move(['finish']);
    expect(m.result?.label).toBe('4 guessed in 1 round');
  });

  it('refuses bad choices', async () => {
    const m = await play(game);
    expect(await m.refused(round('nope'))).toMatch(/deck/);
    await expect(play(game, { settings: { seconds: '45' } })).rejects.toThrow();
    await expect(play(game, { group: { scoring: 'players', players: 9 } })).rejects.toThrow(
      /players/,
    );
    await m.regroup(undefined, { seconds: '90' });
    expect(m.state.seconds).toBe(90);
    expect(await m.refused(['deal', null])).toMatch(/deck/);
  });

  it('never repeats a card until the deck is used up', async () => {
    const m = await play(game, { seed: 'again' });
    const size = leftIn([]).countries;
    const shown: number[] = [];
    while (leftIn(m.state.rounds).countries >= FEWEST) {
      await m.move(round('countries'));
      const marks = '1'.repeat(Math.min(30, m.state.stack.length));
      await m.move(['record', marks]);
      const r = m.state.rounds[m.state.rounds.length - 1];
      shown.push(...r.cards);
      if (r.open >= 0) shown.push(r.open);
    }
    expect(new Set(shown).size).toBe(shown.length);
    expect(shown.length).toBeGreaterThan(size - FEWEST);
    expect(await m.refused(round('countries'))).toMatch(/used up/);
  });

  it('keeps seen cards out of the mix and other decks', async () => {
    const m = await play(game, { seed: 'mix' });
    const act = new Set(bank().decks.find((d) => d.id === 'act')!.ids);
    for (let i = 0; i < 4; i++) {
      const seen = seenIn(m.state.rounds);
      await m.move(round(i % 2 ? 'movies' : MIX));
      expect(m.state.stack.filter((c) => seen.has(c))).toEqual([]);
      expect(new Set(m.state.stack).size).toBe(STACK);
      if (i % 2 === 0) {
        expect(m.state.stack.filter((c) => act.has(c) && homeOf(c).id === 'act')).toEqual([]);
        expect(new Set(m.state.stack.map((c) => homeOf(c).id)).size).toBeGreaterThan(15);
      }
      await m.move(['record', '0'.repeat(STACK)]);
    }
  });

  it('keeps score for players taking turns', async () => {
    const m = await play(game, { group: { scoring: 'players', players: 2 } });
    await m.move(round('food'));
    await expect(m.regroup({ players: 3 })).rejects.toThrow(/Finish/);
    await m.move(['record', '11']);
    await m.move(round('food'));
    await m.move(['record', '110']);
    await m.move(['fix', 2]);
    expect(m.state.roster.scores).toEqual([2, 3]);
    await m.regroup({ players: 3 });
    expect(m.state.roster.scores).toEqual([2, 3, 0]);
    await m.move(['finish']);
    expect(m.result?.label).toBe('Player 2 wins with 3 points');
  });

  it('plays itself to the end', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.result?.label).toMatch(/in 2 rounds/);
  });
});
