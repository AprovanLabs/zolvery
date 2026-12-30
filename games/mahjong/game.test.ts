import { describe, expect, it } from 'vitest';
import { MAHJONG, parseMahjong, type Strength, type MahjongTile as T } from 'zolvery';
import { chance, hasTables, ranks } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { decide } from './bot';
import { game } from './game';
import {
  acting,
  claim,
  discard,
  kong,
  kongsFor,
  type Meld,
  next,
  offersFor,
  outcome,
  SEATS,
  type State,
  score,
  see,
  seenBy,
  start,
  win,
  windOf,
} from './rules';

const random = chance('ab'.repeat(32));
const P = (text: string) => MAHJONG.sort(parseMahjong(text));
const meld = (text: string, from: number | null = 3): Meld => ({ tiles: P(text), from });

// Hands that can't use a five of dots.
const IDLE = '1479b 2589c 1234w 1r';
const IDLE2 = '1479b 2589c 1234w 2r';
// Waits on a five of dots alone.
const READY = '123b 456b 789c 46d 33r';

function at(hands: string[], o: Partial<State> = {}): State {
  const s = start(1, random);
  const dealt = hands.map(P);
  return { ...s, hands: dealt, turn: 0, drawn: dealt[0][dealt[0].length - 1], ...o };
}
const LEAD = `${IDLE} 5d`;

function step(s: State, seat: number, strength: Strength) {
  const [name, arg] = decide(see(s, seat), seat, strength, random);
  if (name === 'discard') discard(s, seat, arg);
  else if (name === 'win') win(s, seat);
  else if (name === 'kong') kong(s, seat, arg);
  else if (name === 'claim') claim(s, seat, arg);
  else next(s, seat, random);
}

describe('mahjong setup', () => {
  it('seats four and deals thirteen each, with a fourteenth for the dealer', async () => {
    const m = await play(game);
    expect(m.manifest.seats).toEqual({ min: 4, max: 4 });
    expect(m.manifest.shared).toBe(false);
    expect(hasTables(m.manifest)).toBe(true);
    expect(ranks(m.manifest, 'online')).toBe(true);
    expect(m.state.length).toBe(1);
    expect(m.state.hands.map((h) => h.length)).toEqual([14, 13, 13, 13]);
    expect(m.state.wall).toHaveLength(83);
    expect(m.turn).toEqual([0]);
    expect((await play(game, { settings: { length: 'four' } })).state.length).toBe(4);
  });

  it('shows each seat only its own tiles', async () => {
    const m = await play(game);
    const v = await m.view(1);
    expect(v.tiles).toEqual(m.state.hands[1]);
    expect(v.drawn).toBeNull();
    expect(v).not.toHaveProperty('wall');
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(0)).drawn).toBe(m.state.drawn);
    expect((await m.view(null)).tiles).toEqual([]);
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    expect(await m.refused(['discard', '9w'])).toMatch(/isn't in your hand/);
    expect(await m.refused(['claim', { at: 0, take: 'pass' }])).toMatch(/gone/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    expect(await m.refused(['kong', 'zz'])).toMatch(/four of a kind/);
  });

  it('passes the east wind around', () => {
    expect(SEATS.map((s) => windOf(s, 0))).toEqual([0, 1, 2, 3]);
    expect(SEATS.map((s) => windOf(s, 1))).toEqual([3, 0, 1, 2]);
  });
});

describe('mahjong play', () => {
  it('draws for the next seat when nobody can take a discard', () => {
    const s = at([LEAD, IDLE, IDLE2, IDLE]);
    expect(() => discard(s, 1, '1b')).toThrow(/not your turn/);
    discard(s, 0, '5d');
    expect(s.phase).toBe('play');
    expect(s.turn).toBe(1);
    expect(s.hands[1]).toHaveLength(14);
    expect(s.wall).toHaveLength(82);
  });

  it('offers runs only to the next seat', () => {
    const h = P('3467d 1479b 2589c 1w');
    expect(offersFor(h, [], '5d', 0, 1, 50)).toEqual(['3d', '4d', '5d']);
    expect(offersFor(h, [], '5d', 0, 2, 50)).toEqual([]);
    expect(offersFor(P('555d 1479b 2589c 12w'), [], '5d', 0, 2, 50)).toEqual(['three', 'four']);
    expect(offersFor(P('12w 1479b 2589c 147d'), [], '3w', 0, 1, 50)).toEqual([]);
    expect(offersFor(P(READY), [], '5d', 0, 2, 0)).toEqual(['win']);
    expect(offersFor(h, [], '5d', 0, 1, 0)).toEqual([]);
  });

  it('lays a taken set down and moves play on from there', () => {
    const s = at([LEAD, IDLE, '55d 1479b 2589c 123w', IDLE2]);
    discard(s, 0, '5d');
    expect(s.phase).toBe('claim');
    expect(acting(s)).toEqual([2]);
    expect(see(s, 1).offers).toEqual([]);
    expect(see(s, 2).offers).toEqual(['three']);
    expect(() => claim(s, 2, { at: 0, take: 'three' })).toThrow(/gone/);
    expect(() => claim(s, 2, { at: 1, take: 'four' })).toThrow(/that way/);
    expect(() => claim(s, 2, null)).toThrow(/gone/);
    claim(s, 2, { at: 1, take: 'three' });
    expect(s.melds[2]).toEqual([{ tiles: ['5d', '5d', '5d'], from: 0 }]);
    expect(s.discards[0].by).toBe(2);
    expect(s.turn).toBe(2);
    expect(s.drawn).toBeNull();
    expect(s.hands[2]).toHaveLength(11);
    expect(() => win(s, 2)).toThrow(/Discard/);
    expect(seenBy(see(s, 1)).get('5d')).toBe(3);
    discard(s, 2, '1w');
    expect(s.turn).toBe(3);
  });

  it('puts matching tiles before a run', () => {
    const s = at([LEAD, '46d 1479b 2589c 123w', '55d 1479b 2589c 123w', IDLE2]);
    discard(s, 0, '5d');
    expect(acting(s)).toEqual([1, 2]);
    claim(s, 1, { at: 1, take: '4d' });
    expect(s.phase).toBe('claim');
    expect(see(s, 1).answer).toBe('4d');
    claim(s, 2, { at: 1, take: 'three' });
    expect(s.turn).toBe(2);
    expect(s.melds[1]).toEqual([]);
  });

  it('does not wait for a claim that cannot win', () => {
    const s = at([LEAD, '46d 1479b 2589c 123w', '55d 1479b 2589c 123w', IDLE2]);
    discard(s, 0, '5d');
    claim(s, 2, { at: 1, take: 'three' });
    expect(s.phase).toBe('play');
    expect(s.turn).toBe(2);
  });

  it('gives the win to the nearest seat', () => {
    const s = at([LEAD, IDLE, READY, READY]);
    discard(s, 0, '5d');
    claim(s, 3, { at: 1, take: 'win' });
    expect(s.phase).toBe('claim');
    claim(s, 2, { at: 1, take: 'win' });
    expect(s.won?.seat).toBe(2);
    expect(s.won?.from).toBe(0);
    expect(outcome(s)).toEqual({ winners: [2], label: 'Mahjong for 3 points' });
  });

  it('moves on when everyone passes', () => {
    const s = at([LEAD, IDLE, READY, IDLE2]);
    discard(s, 0, '5d');
    claim(s, 2, { at: 1, take: 'pass' });
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('play');
  });

  it('wins on a drawn tile', () => {
    const s = at([`${READY} 5d`, IDLE, IDLE2, IDLE], { drawn: '5d' });
    win(s, 0);
    expect(s.won).toMatchObject({ seat: 0, from: null, tile: '5d', points: 4 });
    expect(s.won?.groups.flat()).toHaveLength(14);
    expect(s.scores).toEqual([4, 0, 0, 0]);
    expect(() => win(at([LEAD, IDLE, IDLE2, IDLE]), 0)).toThrow(/four sets/);
  });

  it('draws again after four alike', () => {
    const s = at(['5555d 1479b 2589c 12w', IDLE, IDLE2, IDLE]);
    expect(kongsFor(s.hands[0], [], 10)).toEqual(['5d']);
    expect(kongsFor(s.hands[0], [], 0)).toEqual([]);
    kong(s, 0, '5d');
    expect(s.melds[0]).toEqual([{ tiles: P('5555d'), from: null }]);
    expect(s.hands[0]).toHaveLength(11);
    expect(s.turn).toBe(0);
    expect(s.drawn).not.toBeNull();

    const t = at(['5d 1479b 2589c 12w', IDLE, IDLE2, IDLE]);
    t.melds[0] = [meld('555d')];
    kong(t, 0, '5d');
    expect(t.melds[0][0].tiles).toHaveLength(4);
    expect(t.hands[0]).toHaveLength(11);

    const u = at([LEAD, IDLE, '555d 1479b 2589c 12w', IDLE2]);
    discard(u, 0, '5d');
    claim(u, 2, { at: 1, take: 'four' });
    expect(u.turn).toBe(2);
    expect(u.hands[2]).toHaveLength(11);
    expect(u.drawn).not.toBeNull();
  });

  it('ends in a draw when the wall runs out', () => {
    const s = at([LEAD, IDLE, IDLE2, IDLE], { wall: [] });
    discard(s, 0, '5d');
    expect(s.phase).toBe('over');
    expect(s.won).toBeNull();
    expect(outcome(s)).toEqual({ winners: [], label: 'The wall ran out' });
  });

  it('deals four hands and crowns the most points', () => {
    const s = at([`${READY} 5d`, IDLE, IDLE2, IDLE], { length: 4, drawn: '5d' });
    win(s, 0);
    expect(outcome(s)).toBeNull();
    next(s, 0, random);
    expect(() => next(s, 0, random)).toThrow(/already/);
    expect(acting(s)).toEqual([1, 2, 3]);
    for (const i of [1, 2, 3]) next(s, i, random);
    expect(s.hand).toBe(1);
    expect(s.turn).toBe(1);
    expect(s.discards).toEqual([]);
    expect(s.scores).toEqual([4, 0, 0, 0]);
    s.phase = 'over';
    s.history = [
      [4, 0, 0, 0],
      [0, 4, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 2, 0],
    ];
    s.scores = [4, 4, 2, 0];
    expect(outcome(s)).toEqual({ winners: [0, 1], label: '4 points' });
  });
});

describe('mahjong scoring', () => {
  const lines = (hand: string, melds: Meld[] = [], wind = 0, self = false) =>
    score(P(hand), melds, wind, self)!.lines.map((l) => `${l.label} ${l.points}`);

  it('adds bonuses to the base', () => {
    expect(lines('123b 456b 55c', [meld('789d'), meld('234c')])).toEqual(['Winning hand 2']);
    expect(lines('123b 456b 789c 345d 55c', [], 0, true)).toEqual([
      'Winning hand 2',
      'Self-drawn win 1',
      'No claimed sets 1',
    ]);
    expect(lines('111r 222w 55c', [meld('789d'), meld('3333b')], 1)).toEqual([
      'Winning hand 2',
      'Dragon set 1',
      'South wind set 1',
      'Four of a kind 1',
    ]);
  });

  it('rewards rarer hands', () => {
    expect(lines('111b 222c 333d 55c', [meld('666d')])).toContain('All matching sets 3');
    expect(lines('123b 456b 789b 55b', [meld('111w')], 2)).toContain('One suit plus honors 3');
    expect(lines('123b 456b 789b 55b', [meld('234b')])).toContain('All one suit 6');
    expect(lines('111w 222w 333w 11r', [meld('444w')])).toContain('Only winds and dragons 6');
  });

  it('takes the best reading of a hand', () => {
    expect(lines('111222333d 55c', [meld('777b')])).toContain('All matching sets 3');
    expect(score(P(LEAD), [], 0, false)).toBeNull();
  });
});

describe('mahjong bots', () => {
  const levels: Strength[] = ['easy', 'medium', 'hard'];

  it('always take a win', () => {
    for (const level of levels) {
      const s = at([`${READY} 5d`, IDLE, IDLE2, IDLE], { drawn: '5d' });
      expect(decide(see(s, 0), 0, level, random)).toEqual(['win']);
      const t = at([LEAD, IDLE, READY, IDLE2]);
      discard(t, 0, '5d');
      expect(decide(see(t, 2), 2, level, random)).toEqual(['claim', { at: 1, take: 'win' }]);
    }
  });

  it('keep a ready hand and take a useful discard', () => {
    for (const level of ['medium', 'hard'] as Strength[]) {
      const s = at([`${READY} 1w`, IDLE, IDLE2, IDLE], { drawn: '1w' });
      expect(decide(see(s, 0), 0, level, random)).toEqual(['discard', '1w']);
      if (level !== 'hard') continue;
      const t = at([LEAD, IDLE, '123b 456b 55d 78c 33r 1w', IDLE2]);
      discard(t, 0, '5d');
      expect(decide(see(t, 2), 2, level, random)).toEqual(['claim', { at: 1, take: 'three' }]);
    }
  });

  it('play a legal hand at every strength', () => {
    const s = start(1, random);
    const seats: Strength[] = ['hard', 'easy', 'medium', 'easy'];
    let moves = 0;
    while (!outcome(s) && moves++ < 300) {
      const seat = acting(s)[0];
      step(s, seat, seats[seat]);
    }
    expect(outcome(s)).not.toBeNull();
    const all: T[] = [...s.wall, ...s.hands.flat(), ...s.melds.flat().flatMap((m) => m.tiles)];
    for (const d of s.discards) if (d.by === undefined) all.push(d.tile);
    if (s.won && s.won.from !== null) all.push(s.won.tile);
    expect(all).toHaveLength(136);
  });

  it('finish a match through the engine', async () => {
    const m = await play(game, { seed: 'mahjong' });
    await m.autoplay('easy');
    expect(m.result).not.toBeNull();
  });
});
