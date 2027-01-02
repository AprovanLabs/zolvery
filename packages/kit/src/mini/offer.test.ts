import { describe, expect, it } from 'vitest';
import { miniTrick } from './helpers';
import { type MiniOffer, miniOffer } from './offer';

const voice = (o: MiniOffer) => miniOffer({ voice: true }, o);
const about = (o: MiniOffer) => voice(o).map((w) => (w.about ?? []).join('; '));

describe('miniOffer', () => {
  it('keeps the words an author wrote', () => {
    const [a, b] = voice({
      verbs: { sow: { is: 'move', say: 'Sow {on}', also: ['scatter'] } },
      things: { p1: { name: 'your pit 1' }, p2: { name: 'your pit 2' } },
      actions: [
        {
          do: 'sow',
          on: 'p1',
          say: 'Empty the first cup',
          effects: [{ is: 'lose', what: 'points', n: 8, say: 'busts your hearts, losing {n}' }],
        },
        { do: 'sow', on: 'p2', effects: [{ is: 'gain', what: 'points', n: 1 }] },
      ],
    });
    expect(a.label).toBe('Empty the first cup');
    expect(a.about).toEqual(['busts your hearts, losing 8']);
    expect(b).toMatchObject({
      label: 'Sow your pit 2',
      about: ['gains 1 point', 'no loss of points, safe'],
    });
    expect(b.aliases).toEqual(['scatter']);
  });

  it('works out differences for both sides', () => {
    const [a, b] = about({
      has: { total: 62 },
      scales: { total: { max: 99 } },
      things: { them: { name: 'they', has: { coins: 5 } } },
      actions: [
        { do: 'play', say: 'A', effects: [{ is: 'change', what: 'total', to: 72 }] },
        {
          do: 'play',
          say: 'B',
          effects: [
            { is: 'change', what: 'total', to: 99 },
            { is: 'change', what: 'coins', for: 'them', to: 3 },
          ],
        },
      ],
    });
    expect(a).toContain('raises total by 10 to 72');
    expect(a).toContain('raises total the least');
    expect(b).toContain('raises total by 37 to 99, the limit');
    expect(b).toContain('lowers their coins by 2 to 3');
  });

  it('infers progress from a path and tells apart things of one name', () => {
    const piece = (at: number) => ({ name: 'your piece', kind: 'piece', of: 'me', in: 't', at });
    const [a, b] = voice({
      things: {
        t: { name: 'the track', space: { path: 20 } },
        a: piece(3),
        b: piece(9),
        z: { name: 'square 7', in: 't', at: 7 },
        y: { name: 'square 11', in: 't', at: 11 },
      },
      actions: [
        { do: 'move', on: 'a', to: 'z' },
        { do: 'move', on: 'b', to: 'y' },
      ],
    });
    expect(a.label).toBe('Move your piece at 3 to square 7');
    expect(a.about).toEqual([
      'moves 4 forward, as far as it can go',
      'your rearmost piece, the back one',
    ]);
    expect(b.about?.join()).toContain('your leading piece');
  });

  it('ranks several measures and weighs chances', () => {
    const bid = (price: number, chance: number) => ({
      do: 'buy',
      say: `Buy at ${price}`,
      has: { price },
      effects: [{ is: 'gain' as const, what: 'profit', n: 12 - price, chance }],
    });
    const [a, b, c] = about({
      verbs: { buy: { say: 'Buy at {price}' } },
      actions: [bid(9, 1), bid(8, 1), bid(4, 0.25)],
    });
    expect(a).toContain('most expensive');
    expect(a).toContain('guaranteed');
    expect(b).toContain('cheapest guaranteed one');
    expect(c).toContain('cheapest, least expensive');
    expect(c).toContain('gains the most profit');
    expect(c).toContain('25% chance, unlikely');
  });

  it('keeps four effects and ranks only what most actions share', () => {
    const many = [1, 2, 3, 4, 5, 6].map((n) => ({ is: 'reveal' as const, what: `card ${n}` }));
    const [a] = about({
      actions: [{ do: 'play', effects: [...many, { is: 'win' }] }, { do: 'pass' }],
    });
    expect(a.split('; ')).toHaveLength(4);
    expect(a).toMatch(/^wins the game/);
    const rare = about({
      actions: [
        { do: 'a', has: { size: 1 } },
        { do: 'b', has: { size: 2 } },
        { do: 'c' },
        { do: 'd' },
        { do: 'e' },
      ],
    });
    expect(rare.join()).not.toMatch(/largest|smallest/);
  });

  it('drops shared facts for voice and comparisons for readers', () => {
    const o: MiniOffer = {
      actions: [1, 2, 3].map((n) => ({
        do: 'buy',
        say: `Buy ${n}`,
        has: { price: n * 10, fresh: true },
        effects: [n === 3 && { is: 'again' as const }],
        final: n === 3 ? 'Spends your last coins' : undefined,
      })),
    };
    const [a, , c] = voice(o);
    expect(a.about).toEqual(['price 10, cheapest, least expensive']);
    expect(c.about).toContain('extra turn, go again, the only one');
    expect(c.caution).toBe('Spends your last coins');
    expect(miniOffer({}, o)[2].about).toEqual(['price 30', 'fresh', 'extra turn']);
  });

  it('stays within the limits of a move', () => {
    const long = 'word '.repeat(40);
    const [a] = voice({
      actions: [
        {
          do: 'play',
          say: long,
          final: long,
          note: Array.from({ length: 9 }, (_, i) => `${i} ${long}`),
        },
      ],
    });
    expect(a.label!.length).toBeLessThanOrEqual(80);
    expect(a.caution).toHaveLength(80);
    expect(a.about).toHaveLength(5);
    for (const f of a.about!) expect(String(f).length).toBeLessThanOrEqual(100);
  });

  it('describes places on a grid', () => {
    const [a] = about({
      things: {
        g: { name: 'the board', space: { grid: [8, 8] } },
        p: { name: 'your rook', in: 'g', at: [7, 0] },
        q: { name: 'your knight', in: 'g', at: [7, 7] },
        z: { name: 'a5', in: 'g', at: [3, 0] },
        y: { name: 'g3', in: 'g', at: [5, 6] },
      },
      actions: [
        { do: 'move', on: 'p', to: 'z' },
        { do: 'move', on: 'q', to: 'y' },
      ],
    });
    expect(a).toContain('moves up, 4 squares');
    expect(a).toContain('leftmost one');
  });

  it('words the cards of a trick', () => {
    const t = (voice: boolean) =>
      miniTrick(
        { me: 0, myTurn: true, result: null, voice, seats: 2 },
        {
          hand: ['AS', '3S', '2S'],
          trick: [{ seat: 1, card: 'KS' }],
          play: (c) => ['go', c],
        },
      ).moves.map((m) => (m as { a11y: { about?: string[] } }).a11y.about);
    expect(t(true)[0]).toEqual(['wins the trick, the only one']);
    expect(t(false)).toEqual([
      ['wins the trick'],
      ['would not win the trick'],
      ['would not win the trick'],
    ]);
  });
});
