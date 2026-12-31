import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose, lowest, read } from './bot';
import { answer, opening } from './choose';
import { game } from './game';
import { lay, pass, type State, see, start } from './rules';
import { cardsFor, count, power, shapeOf, shapesIn, sorted, tops } from './shapes';
import summary from './summary';

const c = parseCards;
const shape = (t: string) => shapeOf(c(t))!;
const beats = (a: string, b: string) => tops(shape(a), shape(b));

function from(hands: string[], more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, random }) => ({
        ...start(seats, seats, random),
        hands: hands.map((h) => sorted(c(h))),
        ...more,
      }),
    },
    { seats: hands.length },
  );
}

describe('higher hand', () => {
  it('deals 13 cards and hides the other hands', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(m.state.rounds).toBe(4);
    expect(m.manifest.shared).toBe(false);
    const v = await m.view(1);
    expect(v.cards).toEqual(m.state.hands[1]);
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(null)).cards).toEqual([]);
    expect(await m.summary(summary)).toMatchObject({ note: 'Hand 1 of 4' });
  });

  it('ranks threes low and twos high', () => {
    expect(c('3S AS 2S').map(power)).toEqual([0, 11, 12]);
    expect(beats('2S', 'AH')).toBe(true);
    expect(beats('9H', '9S')).toBe(false);
  });

  it('knows the shapes', () => {
    expect(shape('5S 5H')).toMatchObject({ run: false, size: 2 });
    expect(shape('QS KH AD')).toMatchObject({ run: true, size: 3 });
    expect(shapeOf(c('KS AH 2D'))).toBeNull();
    expect(shapeOf(c('5S 6H'))).toBeNull();
    expect(shapeOf(c('5S 6H 8D'))).toBeNull();
    expect(shapeOf(c('5S 5H 6D 6C'))).toBeNull();
  });

  it('beats like with like, and anything with three of a kind', () => {
    expect(beats('8S 8H', '7S 7H')).toBe(true);
    expect(beats('8S 8H', '7S')).toBe(false);
    expect(beats('4S 5H 6D', '3S 4H 5D')).toBe(true);
    expect(beats('4S 5H 6D 7C', '3S 4H 5D')).toBe(false);
    expect(beats('3S 3H 3D', '2S 2H')).toBe(true);
    expect(beats('3S 3H 3D', 'QS KH AD')).toBe(true);
    expect(beats('2S', '3S 3H 3D')).toBe(false);
    expect(beats('4S 4H 4D', '3S 3H 3D')).toBe(true);
    expect(beats('3S 3H 3D 3C', '2S 2H 2D')).toBe(true);
    expect(beats('2S 2H 2D', '3S 3H 3D 3C')).toBe(false);
  });

  it('lists exactly the legal plays', () => {
    const held = count(c('3S 3H 3D 3C 4S 4H 5S 6D 7C 9S 9H 9D 2S'));
    const all = shapesIn(held, null);
    for (const on of all) {
      const legal = all.filter((s) => tops(s, on));
      expect(shapesIn(held, on)).toEqual(legal);
    }
  });

  it('refuses bad plays', async () => {
    const m = await from(['5S 6H 9C', '4S KH KD AD 2C', '3S']);
    expect(await m.refused(['pass'])).toMatch(/leading/);
    expect(await m.refused(['play', []])).toMatch(/Choose/);
    expect(await m.refused(['play', 'x'])).toMatch(/Choose/);
    expect(await m.refused(['play', ['4S']])).toMatch(/in your hand/);
    expect(await m.refused(['play', ['5S', '5S']])).toMatch(/once/);
    expect(await m.refused(['play', ['5S', '6H']])).toMatch(/single/);
    await m.move(['play', ['9C']]);
    expect(await m.refused(['play', ['4S']])).toMatch(/higher card/);
    expect(await m.refused(['play', c('KH AD 2C')])).toMatch(/2s/);
  });

  it('lets a player back in after passing and gives the lead to the last play', async () => {
    const m = await from(['5S 9C KC', '6S TH', '7S 8H']);
    await m.move(['play', ['5S']]);
    await m.move(['pass']);
    await m.move(['play', ['7S']]);
    await m.move(['play', ['9C']]);
    await m.move(['play', ['TH']]);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['pass'])).toMatch(/leading/);
    await m.move(['play', ['6S']]);
    expect(m.state.scored).toMatchObject({ winner: 1, points: 2 });
    expect(m.state.scores).toEqual([0, 2, 0]);
  });

  it('passes the first lead around and ends after one hand each', async () => {
    const m = await from(['5S', '6S 7S', '8S']);
    await m.move(['play', ['5S']]);
    expect(m.result).toBeNull();
    for (const seat of [0, 1, 2]) await m.move(['next'], seat);
    expect(m.state.hand).toBe(1);
    expect(m.turn).toEqual([1]);

    const end = await from(['5S', '6S 7S', '8S'], { hand: 2, scores: [0, 3, 1] });
    await end.move(['play', ['5S']]);
    expect(end.result?.winners).toEqual([0, 1]);
  });

  it('picks whole plays with one tap', () => {
    const hand = sorted(c('5S 6H 7D 8C 9S 9H 9D JC JD'));
    expect(opening(hand, ['5S'], '8C')).toEqual(sorted(c('5S 6H 7D 8C')));
    expect(opening(hand, ['5S'], 'JC')).toHaveLength(2);
    const pickFor = (on: string, card: string, picked = '') => {
      const o = shape(on);
      return answer(hand, c(picked), c(card)[0], o, shapesIn(count(hand), o));
    };
    expect(pickFor('TS TH', 'JD')).toEqual(sorted(c('JC JD')));
    expect(pickFor('3C 4C 5C', '6H')).toEqual(sorted(c('6H 7D 8C')));
    expect(pickFor('4C', '9S')).toEqual(['9S']);
    expect(pickFor('4C', '9H', '9S')).toHaveLength(3);
    expect(pickFor('AC', '9H')).toHaveLength(3);
  });
});

describe('higher hand bot', () => {
  it('goes out when it can and cashes a sure winner first', async () => {
    const m = await from(['4S 2H', '6S 7S 8S 9S', '6H 7H 8H 9H']);
    expect(await m.bot(0, 'hard')).toEqual(['play', ['2H']]);
    const n = await from(['4S 4H', '6S', '6H']);
    expect((await n.bot(0, 'easy'))?.[1]).toHaveLength(2);
  });

  it('beats a player who always plays lowest', () => {
    const random = chance('cd'.repeat(32));
    let won = 0;
    for (let g = 0; g < 30; g++) {
      const s = start(3, 1, random);
      while (!s.scored) {
        const seat = s.turn;
        const v = see(s, seat);
        let cards = null;
        if (seat === g % 3) cards = choose(v, seat, 'hard', random);
        else {
          const { me, on, options } = read(v, seat);
          const low = lowest(options, on, me.n);
          if (low) cards = cardsFor(v.cards, low);
        }
        if (cards) lay(s, seat, cards);
        else pass(s, seat);
      }
      if (s.scored.winner === g % 3) won++;
    }
    expect(won).toBeGreaterThan(13);
  });

  it('finishes a match at mixed strengths', async () => {
    const m = await play(game, { seats: ['easy', 'medium', 'hard'] });
    await m.autoplay();
    expect(m.state.hand).toBe(2);
    expect(m.result?.winners.length).toBeGreaterThan(0);
  });
});
