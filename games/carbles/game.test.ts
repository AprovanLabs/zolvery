import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards, type Random } from 'zolvery';
import { chance, hasTables, ranks } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import {
  ARM,
  BASE,
  back,
  CENTER,
  CORNER,
  enters,
  entryOf,
  exits,
  forward,
  lastOf,
  lengthOf,
  nextStretches,
  playable,
  progressAt,
  replay,
  sevens,
  spotOf,
  tableOf,
  uses,
} from './board';
import { choose } from './bot';
import { game } from './game';
import { layout } from './layout';
import { aimed, choice, NONE, take, tap } from './pick';
import { discard, MAX_DEALS, playCard, roll, type State, see, setup } from './rules';

const random = chance('cd'.repeat(32));
const die = (n: number): Random => ({ ...random, die: () => n });

/** A four-seat position with seat 0 to move. Rivals hold cards they can play. */
function at(hand: string, mine: number[], o: Partial<State> = {}): State {
  const s = setup(4, { marbles: '4', dice: false }, random);
  s.at = s.at.map(() => BASE);
  mine.forEach((p, i) => {
    s.at[i] = p;
  });
  s.hands = [parseCards(hand), parseCards('AS'), parseCards('AH'), parseCards('AD')];
  s.folded = [[], [], [], []];
  s.done = [null, null, null, null];
  s.turn = 0;
  s.lead = 0;
  return Object.assign(s, o);
}
/** Puts rival `seat`'s first marble on track spot `spot`. */
const rival = (s: State, seat: number, spot: number, k = 0) => {
  s.at[seat * 4 + k] = progressAt(s, seat, spot);
};
const go = (s: State, card: PlayingCard, path: number[], swap?: number) =>
  playCard(s, 0, swap === undefined ? { card, path } : { card, path, swap }, random);

describe('carbles setup', () => {
  it('is played only online, by four to six', async () => {
    const m = await play(game);
    expect(m.manifest.seats).toEqual({ min: 4, max: 6 });
    expect(m.manifest.onlineOnly).toBe(true);
    expect(m.manifest.shared).toBe(false);
    expect(hasTables(m.manifest)).toBe(true);
    expect(ranks(m.manifest, 'online')).toBe(true);
    expect(ranks(m.manifest, 'solo')).toBe(false);
    expect(m.state.at).toHaveLength(16);
    expect(m.state.dice).toBe(false);
    const short = await play(game, { seats: 6, settings: { marbles: '2', dice: true } });
    expect(short.state.at).toHaveLength(12);
    expect(short.state.dice).toBe(true);
    expect(lengthOf(short.state)).toBe(108);
  });

  it('hides every other hand and the deck', async () => {
    const m = await play(game, { seats: 5 });
    const seat = m.turn[0];
    const v = await m.view(seat);
    expect(v.hand).toEqual(m.state.hands[seat]);
    expect(v.hand).toHaveLength(5);
    expect(v.counts[seat]).toBe(5);
    const text = JSON.stringify(v);
    const others = [...m.state.stock, ...m.state.hands.filter((_, i) => i !== seat).flat()];
    for (const c of others) expect(text).not.toContain(`"${c}"`);
    for (const c of m.state.folded.flat()) expect(text).not.toContain(`"${c}"`);
    const watched = await m.view(null);
    expect(watched.hand).toEqual([]);
    expect(watched.folded).toEqual([]);
    expect(JSON.stringify(watched)).not.toContain(`"${v.hand[0]}"`);
  });

  it('draws every board with evenly spaced spots', () => {
    for (const seats of [4, 5, 6])
      for (const each of [2, 3, 4]) {
        const b = { seats, each, at: [] };
        const L = layout(b, 1);
        const len = seats * ARM;
        const gap = (i: number, j: number) =>
          Math.hypot(L.at[i].x - L.at[j].x, L.at[i].y - L.at[j].y);
        for (let i = 0; i < len; i++) expect(gap(i, (i + 1) % len)).toBeCloseTo(1);
        // The long side runs straight for eight spots.
        expect(gap(ARM, ARM + CORNER)).toBeCloseTo(7);
        expect(L.at[ARM].y).toBeGreaterThan(5);
        for (const h of L.bases.flat())
          for (let i = 0; i < len; i++)
            expect(Math.hypot(h.x - L.at[i].x, h.y - L.at[i].y)).toBeGreaterThan(1.5);
      }
  });
});

describe('carbles moves', () => {
  it('brings a marble out with an ace or a king', () => {
    const s = at('AC KD 5C', []);
    expect(playable(tableOf(s), 0, '5')).toBe(false);
    expect(() => go(s, '5C', [0, 0])).toThrow(/can't make/);
    rival(s, 1, 0);
    go(s, 'AC', [0, 0]);
    expect(s.at[0]).toBe(0);
    expect(s.at[4]).toBe(BASE);
    expect(s.done[0]).toMatchObject({ kind: 'out', card: 'AC', hit: [1] });
    expect(s.turn).toBe(1);
    expect(uses(tableOf(s), 0, 'K')).toEqual([{ path: [0, 13] }]);
  });

  it('moves face cards and sends fours back', () => {
    const s = at('4C QC KC', [2]);
    const t = tableOf(s);
    expect(uses(t, 0, 'Q')[0].path).toEqual([0, 14]);
    expect(uses(t, 0, 'K')[1].path).toEqual([0, 15]);
    expect(uses(t, 0, '4')).toEqual([{ path: [0, 70] }]);
    go(s, '4C', [0, 70]);
    expect(s.at[0]).toBe(70);
    expect(back(tableOf(at('', [72])), 0, 4)).toBe(-1);
  });

  it('jumps marbles, hits on landing, and spares its own', () => {
    const s = at('5C', [10, 20]);
    rival(s, 1, 12);
    rival(s, 2, 15);
    expect(forward(tableOf(s), 0, 10)).toBe(-1);
    go(s, '5C', [0, 15]);
    expect(s.at[4]).toBe(progressAt(s, 1, 12));
    expect(s.at[8]).toBe(BASE);
  });

  it('treats a marble on its own start as a wall', () => {
    const s = at('5C', [15]);
    s.at[4] = 0;
    const t = tableOf(s);
    expect(forward(t, 0, 3)).toBe(-1);
    expect(forward(t, 0, 5)).toBe(-1);
    expect(forward(t, 0, 2)).toBe(17);
    expect(uses(t, 0, 'J')).toEqual([]);
    s.at[0] = 20;
    expect(back(tableOf(s), 0, 4)).toBe(-1);
  });

  it('goes home by exact count without jumping', () => {
    const s = at('3C', [69, 73]);
    const t = tableOf(s);
    expect(entryOf(s)).toBe(70);
    expect(lastOf(s)).toBe(74);
    expect(forward(t, 0, 3)).toBe(72);
    expect(forward(t, 0, 5)).toBe(-1);
    expect(forward(t, 1, 1)).toBe(74);
    expect(forward(t, 1, 2)).toBe(-1);
  });

  it('splits a seven and hits everything on the way', () => {
    const s = at('7C', [10, 30]);
    rival(s, 1, 11);
    rival(s, 2, 31);
    expect(() => go(s, '7C', [0, 13])).toThrow(/all seven/);
    expect(() => go(s, '7C', [0, 13, 0, 17])).toThrow(/once/);
    expect(() => go(s, '7C', [4, 60, 0, 10])).toThrow();
    go(s, '7C', [0, 13, 1, 34]);
    expect(s.at.slice(0, 2)).toEqual([13, 34]);
    expect(s.at[4]).toBe(BASE);
    expect(s.at[8]).toBe(BASE);
    expect(s.done[0]!.hit).toEqual([1, 2]);
  });

  it('needs all seven steps to be usable', () => {
    expect(playable(tableOf(at('', [72, 73, 74, 71])), 0, '7')).toBe(false);
    expect(playable(tableOf(at('', [67, 74])), 0, '7')).toBe(false);
    expect(playable(tableOf(at('', [66, 74])), 0, '7')).toBe(true);
    // Only three marbles together make seven here.
    const t = tableOf(at('', [71, 70, 69]));
    let path: number[] = [];
    sevens(t, 0, (_, p) => {
      path = p;
      return true;
    });
    expect(path).toHaveLength(6);
  });

  it('swaps with a jack', () => {
    const s = at('JC', [10]);
    rival(s, 1, 60);
    go(s, 'JC', [0, 60], 4);
    expect(s.at[0]).toBe(60);
    expect(spotOf(s, 1, s.at[4])).toBe(10);
    expect(s.done[0]).toMatchObject({ kind: 'swap', other: 1 });
    const c = at('JC', [CENTER]);
    rival(c, 2, 50);
    go(c, 'JC', [0, 50], 8);
    expect(c.at[8]).toBe(CENTER);
  });

  it('enters the center by exact count and leaves with an ace or king', () => {
    const s = at('3C', [5]);
    s.at[4] = CENTER;
    const t = tableOf(s);
    expect(enters(t, 0, 3)).toBe(true);
    expect(enters(t, 0, 4)).toBe(false);
    go(s, '3C', [0, CENTER]);
    expect(s.at[0]).toBe(CENTER);
    expect(s.at[4]).toBe(BASE);

    const c = at('KC', [CENTER, 74, 73, 72]);
    const u = tableOf(c);
    expect(playable(u, 0, '9')).toBe(false);
    expect(exits(u, 0)).toEqual([61, 43, 25, 7]);
    go(c, 'KC', [0, 61]);
    expect(c.at[0]).toBe(61);
  });

  it('refuses malformed moves', () => {
    const s = at('5C', [10]);
    expect(() => go(s, '6C', [0, 16])).toThrow(/in your hand/);
    expect(() => playCard(s, 0, null as any, random)).toThrow();
    expect(() => go(s, '5C', [0])).toThrow();
    expect(() => go(s, '5C', [99, 15])).toThrow();
    expect(() => go(s, '5C', [4, 15])).toThrow();
    expect(() => go(s, '5C', [0, 15], 4)).toThrow();
    expect(() => discard(s, 0, '5C', random)).toThrow(/can play/);
  });
});

describe('carbles turns', () => {
  it('discards one card when stuck', () => {
    const s = at('KC QC', [72]);
    s.at[1] = 69;
    s.at[2] = 74;
    s.at[3] = 73;
    discard(s, 0, 'QC', random);
    expect(s.hands[0]).toEqual(['KC']);
    expect(s.done[0]).toMatchObject({ kind: 'discard', card: 'QC' });
  });

  it('folds hands that cannot come out', () => {
    const s = at('5C', [10]);
    s.hands[1] = parseCards('2C 3C');
    go(s, '5C', [0, 15]);
    expect(s.turn).toBe(2);
    expect(s.done[1]!.kind).toBe('fold');
    expect(see(s, 1).folded).toEqual(['2C', '3C']);
    expect(see(s, 0).folded).toEqual([]);
  });

  it('deals again and passes the lead', () => {
    const s = setup(4, {}, random);
    s.at = s.at.map((_, i) => (i % 4 === 0 ? 10 : BASE));
    s.hands = [['5C'], [], [], []];
    s.stock = s.stock.concat(s.spent);
    s.spent = [];
    s.turn = 0;
    go(s, '5C', [0, 15]);
    expect(s.deals).toBe(2);
    expect(s.turn).toBe(1);
    for (const h of s.hands) expect(h).toHaveLength(5);
  });

  it('rolls a 1 or 6 to get out when that rule is on', () => {
    expect(() => roll(at('5C 9C', []), 0, random)).toThrow(/without the die/);
    const s = at('5C 9C TC', [], { dice: true });
    roll(s, 0, die(3));
    expect(s.hands[0]).toEqual(['9C', 'TC']);
    expect(s.at[0]).toBe(BASE);
    expect(s.done[0]).toMatchObject({ kind: 'roll', die: 3, card: '5C' });
    roll(s, 0, die(6));
    expect(s.at[0]).toBe(0);
    expect(() => roll(s, 0, die(1))).toThrow(/can play/);

    const c = at('5C', [CENTER, 74, 73, 72], { dice: true });
    roll(c, 0, die(1));
    expect(c.at[0]).toBe(61);
  });

  it('lets a stuck player sit out instead of rolling', () => {
    const s = at('5C 9C', [], { dice: true });
    discard(s, 0, '5C', random);
    expect(s.hands[0]).toEqual([]);
    expect(s.folded[0]).toEqual(['5C', '9C']);
    expect(s.turn).toBe(1);
  });

  it('ends when every marble is home, or after many deals', () => {
    const s = at('2C', [69, 74, 73, 72]);
    go(s, '2C', [0, 71]);
    expect(game.end!(s)).toEqual({ winners: [0] });

    const late = at('2C', [30], { deals: MAX_DEALS });
    late.hands[1] = late.hands[2] = late.hands[3] = [];
    late.at[4] = 72;
    go(late, '2C', [0, 32]);
    expect(game.end!(late)).toEqual({
      winners: [1],
      label: `Furthest along after ${MAX_DEALS} deals`,
    });
  });
});

describe('carbles on the board', () => {
  it('plays a move from either end', () => {
    const t = tableOf(at('', [10, 30]));
    const d = { ...NONE, card: '5C' };
    const c = choice(t, 0, '5', d);
    expect(tap(c, d, 15)).toEqual({ kind: 'play', use: { path: [0, 15] } });
    expect(tap(c, d, 30)).toEqual({ kind: 'play', use: { path: [1, 35] } });
    expect(tap(c, d, 50)).toEqual({ kind: 'none' });
  });

  it('asks for a marble before a swap', () => {
    const s = at('', [10, 30]);
    rival(s, 1, 60);
    const t = tableOf(s);
    const d = { ...NONE, card: 'JC' };
    const c = choice(t, 0, 'J', d);
    expect(c.shown).toEqual([]);
    const r = tap(c, d, 30);
    expect(r.kind).toBe('draft');
    if (r.kind !== 'draft') return;
    expect(tap(choice(t, 0, 'J', r.draft), r.draft, 60)).toEqual({
      kind: 'play',
      use: { path: [1, 60], swap: 4 },
    });
  });

  it('builds a seven step by step', () => {
    const t = tableOf(at('', [10, 30]));
    const d = { ...NONE, card: '7C', from: 0 };
    const c = choice(t, 0, '7', d);
    expect(aimed(c, d)!.n).toBe(7);
    const r = take(c, d, aimed(c, { ...d, aim: 2 })!);
    if (r.kind !== 'draft') throw new Error('expected a draft');
    const next = choice(t, 0, '7', r.draft);
    expect(next.left).toBe(4);
    expect(next.from).toBe(1);
    expect(next.shown.map((o) => o.n)).toEqual([4]);
    expect(tap(next, r.draft, 34)).toEqual({ kind: 'play', use: { path: [0, 13, 1, 34] } });
    expect(replay(t, [0, 13]).left).toBe(4);
    expect(nextStretches(t, 0, 0, [])).toEqual([]);
  });
});

describe('carbles bots', () => {
  it('takes a win and a shortcut', () => {
    const w = at('2C 3C', [69, 72, 73, 74]);
    expect(choose(see(w, 0), 0, 'medium', random)).toEqual(['play', { card: '2C', path: [0, 71] }]);
    const b = at('4C 9C', [2, 74, 73, 72]);
    expect(choose(see(b, 0), 0, 'hard', random)).toEqual(['play', { card: '4C', path: [0, 70] }]);
  });

  it('rolls when stuck', () => {
    const s = at('5C', [], { dice: true });
    expect(choose(see(s, 0), 0, 'easy', random)).toEqual(['roll']);
  });

  it('finishes a short game', async () => {
    const m = await play(game, { settings: { marbles: '2' } });
    await m.autoplay('easy', 400);
    expect(m.result!.winners).toHaveLength(1);
  });
});
