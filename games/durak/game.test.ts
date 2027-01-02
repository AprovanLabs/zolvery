import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { MOST_MOVES, type State, start } from './rules';

/** Seat 0 attacks seat 1 with hearts as trumps. */
function from(hands: string[], stock = '', more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, random }) => ({
        ...start(seats, !!more.transfer, random),
        hands: hands.map(parseCards),
        known: hands.map(() => []),
        stock: parseCards(stock),
        under: '6H',
        trump: 'H',
        leader: 0,
        attacker: 0,
        defender: 1,
        turn: 0,
        limit: Math.min(6, parseCards(hands[1]).length),
        ...more,
      }),
    },
    { seats: hands.length },
  );
}

describe('durak', () => {
  it('deals six each and hides the rest', async () => {
    const m = await play(game, { seats: 3 });
    const s = m.state;
    expect(s.hands.map((h) => h.length)).toEqual([6, 6, 6]);
    expect(s.stock).toHaveLength(18);
    expect(s.under).toBe(s.stock[17]);
    expect(s.defender).toBe((s.turn + 1) % 3);
    const v = await m.view(0);
    expect(v.cards).toEqual(s.hands[0]);
    expect(v.stock).toBe(18);
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('has no stock with six players', async () => {
    const m = await play(game, { seats: 6 });
    expect(m.state.stock).toHaveLength(0);
    expect(m.state.hands[5]).toContain(m.state.under);
  });

  it('beats attacks with a higher card or a trump', async () => {
    const m = await from(['8S 8C KD', '7S 9S 6H AC']);
    expect(await m.refused(['done'])).toMatch(/Open the attack/);
    expect(await m.refused(['take'])).toMatch(/nothing to take/);
    expect(await m.refused(['attack', '9S'])).toMatch(/in your hand/);
    await m.move(['attack', '8S']);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['defend', ['7S', 0]])).toMatch(/higher card/);
    expect(await m.refused(['defend', ['AC', 0]])).toMatch(/higher card/);
    expect(await m.refused(['defend', ['9S', 3]])).toMatch(/Choose an attack/);
    expect(await m.refused(['defend', 'x'])).toMatch(/in your hand/);
    await m.move(['defend', ['9S', 0]]);
    expect(await m.refused(['attack', 'KD'])).toMatch(/matches a rank/);
    await m.move(['attack', '8C']);
    await m.move(['defend', ['6H', 1]]);
    expect(m.state.gone).toHaveLength(4);
    expect(m.state.last).toMatchObject({ defender: 1, taken: null });
    expect(m.turn).toEqual([1]);
  });

  it('gives the cards to a defender who gives up', async () => {
    const m = await from(['8S 8C KD', '7S 9S AC', 'TC TD']);
    await m.move(['attack', '8S']);
    await m.move(['take']);
    await m.move(['attack', '8C']);
    expect(m.state.hands[1]).toHaveLength(5);
    expect(m.state.known[1]).toEqual(['8S', '8C']);
    expect(m.turn).toEqual([2]);
  });

  it('refills hands with the defender last', async () => {
    const m = await from(['8S 7C TC JC QC KC', '7S 9S TS JS QS KS'], 'AD 6H');
    await m.move(['attack', '8S']);
    await m.move(['defend', ['9S', 0]]);
    expect(m.state.hands[0]).toContain('AD');
    expect(m.state.hands[1]).toContain('6H');
    expect(m.state.known[1]).toEqual(['6H']);
  });

  it('lets others join the attack', async () => {
    const m = await from(['8S KD', '9S TS AC', '8C TD']);
    await m.move(['attack', '8S']);
    await m.move(['defend', ['9S', 0]]);
    expect(m.turn).toEqual([2]);
    await m.move(['done']);
    expect(m.turn).toEqual([1]);
  });

  it('passes an attack on', async () => {
    const m = await from(['8S KD', '8C 8H AC', 'TS TD'], '', { transfer: true });
    await m.move(['attack', '8S']);
    expect(await m.refused(['pass-on', 'AC'])).toMatch(/pass this attack/);
    await m.move(['pass-on', '8C']);
    expect(m.state.defender).toBe(2);
    expect(m.turn).toEqual([2]);
    await m.move(['take']);
    expect(m.state.hands[2]).toHaveLength(4);
    expect(m.turn).toEqual([0]);
  });

  it('ends when one player is left', async () => {
    const m = await from(['8S', '7S 9C', 'TC']);
    await m.move(['attack', '8S']);
    await m.move(['take']);
    expect(m.state.out).toEqual([0]);
    expect(m.result).toBeNull();
    await m.move(['attack', 'TC']);
    await m.move(['take']);
    expect(m.state.out).toEqual([0, 2]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('draws when both go out together and calls off long games', async () => {
    const m = await from(['8S', '9S']);
    await m.move(['attack', '8S']);
    await m.move(['defend', ['9S', 0]]);
    expect(m.result?.winners).toEqual([]);
    const long = await from(['8S 9C', '7S TC JD'], '', { moves: MOST_MOVES });
    await long.move(['attack', '8S']);
    await long.move(['take']);
    expect(long.result?.winners).toEqual([0]);
  });

  it('goes out when it can', async () => {
    const m = await from(['AH', '7S 9S 7H']);
    expect(await m.bot(0, 'hard')).toEqual(['attack', 'AH']);
    const n = await from(['6S KC QD', '7S']);
    await n.move(['attack', '6S']);
    expect(await n.bot(1, 'hard')).toEqual(['defend', ['7S', 0]]);
  });
});
