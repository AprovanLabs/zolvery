import { describe, expect, it } from 'vitest';
import { parseCards, trickWinner } from 'zolvery';
import { play, type TestMatch } from 'zolvery/test';
import { bestSuit, estimate } from './bot';
import { game } from './game';
import { changes, legal, MAX_HANDS, PACK, RULES, winners } from './table';

type M = TestMatch<typeof game>;

const HANDS = ['JH JD AH KH QH', '8S 9S TS QS KS', '8C 9C TC QC KC', '8D 9D TD QD KD'].map(
  parseCards,
);

async function rigged(hands = HANDS) {
  const m = await play(game);
  m.state.hands = hands.map((h) => h.slice());
  m.state.widow = parseCards('TH 9H 8H AS AC');
  return m;
}

async function finishHand(m: M) {
  const hand = m.state.hand;
  while (m.state.phase === 'play' && m.state.hand === hand) {
    const seat = m.turn[0];
    await m.move(['play', legal(m.state.hands[seat], m.state.trick, m.state.trump!)[0]]);
  }
}

/** Exchanges the cards seat 0 can't see. */
function shuffleHidden(m: M) {
  const s = m.state;
  [s.widow, s.hands[1], s.hands[2], s.hands[3]] = [s.hands[1], s.hands[2], s.hands[3], s.widow];
}

describe('buck euchre', () => {
  it('deals five cards to each seat and five to the widow', async () => {
    expect(PACK).toHaveLength(28);
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    for (const h of [...m.state.hands, m.state.widow]) expect(h).toHaveLength(5);
    expect(new Set([...m.state.hands.flat(), ...m.state.widow]).size).toBe(25);
    expect(m.state.scores).toEqual([10, 10, 10, 10]);
  });

  it('ranks the bowers above every other trump', () => {
    const win = (cards: string) =>
      trickWinner(
        parseCards(cards).map((card, seat) => ({ seat, card })),
        RULES.H,
      )!.card;
    expect(win('AH JD JH KH')).toBe('JH');
    expect(win('AH JD KH QH')).toBe('JD');
    expect(win('9S AS KS 8H')).toBe('8H');
    expect(win('9S AC KS QS')).toBe('KS');
    expect(legal(parseCards('JD 9D'), [{ seat: 0, card: 'AD' }], 'H')).toEqual(['9D']);
    expect(legal(parseCards('JD 9D'), [{ seat: 0, card: '8H' }], 'H')).toEqual(['JD']);
  });

  it('takes one round of rising bids', async () => {
    const m = await play(game);
    for (const bad of [0, 6, 2.5, '3']) await m.refused(['bid', bad]);
    await m.refused(['trump', 'H']);
    await m.move(['bid', 2]);
    expect(await m.refused(['bid', 2])).toMatch(/more than 2/);
    await m.move(['bid', 3]);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.state).toMatchObject({ phase: 'trump', bidder: 1, bid: 3, bids: [2, 3, 0, 0] });
    expect(m.turn).toEqual([1]);
  });

  it('gives the first bidder 1 when everyone passes, and closes on 5', async () => {
    const m = await play(game);
    for (let i = 0; i < 4; i++) await m.move(['pass']);
    expect(m.state).toMatchObject({ phase: 'trump', bidder: 0, bid: 1, forced: true });
    const five = await play(game);
    await five.move(['bid', 5]);
    expect(five.state.phase).toBe('trump');
  });

  it('swaps the whole hand for the widow once', async () => {
    const m = await rigged();
    await m.move(['bid', 5]);
    await m.move(['swap']);
    expect(m.state.hands[0]).toEqual(parseCards('TH 9H 8H AS AC'));
    expect(m.state.widow).toEqual(HANDS[0]);
    expect(await m.refused(['swap'])).toMatch(/once/);
    await m.refused(['trump', 'X']);
    await m.move(['trump', 'H']);
    await m.refused(['swap']);
  });

  it('enforces following suit', async () => {
    const m = await rigged([HANDS[0], parseCards('8H 9S TS QS KS'), HANDS[2], HANDS[3]]);
    await m.move(['bid', 5]);
    await m.move(['trump', 'H']);
    await m.refused(['play', '8S']);
    await m.refused(['play', 7]);
    await m.move(['play', 'JD']);
    expect(await m.refused(['play', '9S'])).toMatch(/Follow suit/);
    await m.move(['play', '8H']);
  });

  it('scores a hand and moves the first bid along', async () => {
    expect(changes([3, 2, 0, 0], 0, 3)).toEqual([-3, -2, 1, 1]);
    expect(changes([2, 3, 0, 0], 0, 3)).toEqual([3, -3, 1, 1]);
    const m = await rigged();
    await m.move(['bid', 5]);
    await m.move(['trump', 'H']);
    await finishHand(m);
    expect(m.state.scores).toEqual([5, 11, 11, 11]);
    expect(m.state).toMatchObject({ hand: 2, first: 1, phase: 'bid' });
    expect(m.turn).toEqual([1]);
  });

  it('ends at zero and breaks ties by tricks', async () => {
    const m = await rigged();
    m.state.scores = [4, 3, 9, 9];
    await m.move(['bid', 5]);
    await m.move(['trump', 'H']);
    await finishHand(m);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
    const last = { bidder: 0, bid: 1, trump: 'H' as const, tricks: [1, 2, 2, 0], change: [] };
    expect(winners({ scores: [0, -1, 3, 4], last })).toEqual([1]);
    expect(winners({ scores: [0, 0, 3, 4], last })).toEqual([1]);
    expect(winners({ scores: [5, 0, 0, 4], last })).toEqual([1, 2]);
  });

  it('stops after the last allowed hand', async () => {
    const m = await rigged();
    m.state.hand = MAX_HANDS;
    await m.move(['bid', 5]);
    await m.move(['trump', 'H']);
    await finishHand(m);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('shows each seat only its own cards', async () => {
    const m = await play(game);
    const hidden = (seat: number | null) => [
      ...m.state.widow,
      ...m.state.hands.flatMap((h, i) => (i === seat ? [] : h)),
    ];
    for (const seat of [0, 1, 2, 3, null]) {
      const v = await m.view(seat);
      expect(v.cards).toEqual(seat === null ? [] : m.state.hands[seat]);
      const text = JSON.stringify(v);
      for (const c of hidden(seat)) expect(text).not.toContain(`"${c}"`);
    }
  });

  it('keeps the hard bot blind to hidden cards', async () => {
    const m = await rigged([parseCards('JH KH 9S TC QD'), HANDS[1], HANDS[2], HANDS[3]]);
    const same = async () => {
      const a = await m.bot(0, 'hard');
      shuffleHidden(m);
      const b = await m.bot(0, 'hard');
      expect(b).toEqual(a);
      return a!;
    };
    await same();
    await m.move(['bid', 5]);
    await same();
    await m.move(['trump', 'H']);
    await same();
  });

  it('bids on a strong hand and takes the widow with a weak one', async () => {
    expect(bestSuit(HANDS[0])).toBe('H');
    expect(estimate(HANDS[0], 'H')).toBeGreaterThan(4);
    const strong = await rigged();
    expect((await strong.bot(0, 'hard'))![0]).toBe('bid');
    const weak = await rigged([parseCards('8S 9H TC 8D QC'), ...HANDS.slice(1)]);
    expect(await weak.bot(0, 'hard')).toEqual(['pass']);
    for (let i = 0; i < 4; i++) await weak.move(['pass']);
    expect(await weak.bot(0, 'hard')).toEqual(['swap']);
  });

  it('finishes at easy and medium', async () => {
    for (const level of ['easy', 'medium'] as const) {
      const m = await play(game, { seed: level });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
    }
  });

  it('plays a hand on hard', async () => {
    const m = await play(game, { seed: 'hard' });
    m.state.hand = MAX_HANDS;
    await m.autoplay('hard');
    expect(m.result).not.toBeNull();
  });
});
