import { describe, expect, it } from 'vitest';
import { countLetters } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { COURSES, DRAW, LETTERS, MOST, PAUSE, pack, page, RATE, SIZE, type State } from './page';
import { outcome, read, spare, start, step } from './rules';
import { raceSounds } from './sounds';

const random = chance('0'.repeat(64));
const at = (r: number, c: number) => page.grid.at(r, c);
const lay = (...list: [number, number, string, 'across' | 'down'][]) =>
  list.reduce((b, [r, c, w, way]) => page.lay(b, page.span(at(r, c), w, way)!), page.blank);

// STONE across and TREE down through its T.
const STONE = lay([2, 1, 'stone', 'across']);
const WHOLE = lay([2, 1, 'stone', 'across'], [2, 2, 'tree', 'down']);

function race(hand = 'stoneree'): State {
  const s = start(2, COURSES['3'], random);
  s.blots = [at(2, 1), at(2, 5), at(5, 2)];
  for (const p of s.p) Object.assign(p, { hand, next: 'abcd' });
  return s;
}
const go = (s: State, board: string, n = 0, act = '') =>
  step(s, [[pack(board), n, act], null], random);
const copy = (s: State): State => JSON.parse(JSON.stringify(s));

describe('inkwander', () => {
  it('deals each player letters and the same blots', async () => {
    for (const [blots, c] of Object.entries(COURSES)) {
      const s = (await play(game, { seats: 3, settings: { blots } })).state;
      expect(new Set(s.blots).size).toBe(c.blots);
      expect(s.end).toBe(c.seconds * RATE);
      for (const b of s.blots) {
        expect(page.grid.row(b) % (SIZE - 1)).not.toBe(0);
        expect(page.grid.col(b) % (SIZE - 1)).not.toBe(0);
      }
      for (const p of s.p) {
        expect(p.hand).toHaveLength(c.hand);
        expect(countLetters(p.hand + p.next, LETTERS)).toBe(c.hand + p.next.length);
        expect(p.board).toBe(page.blank);
      }
    }
  });

  it('counts the blots one group of good words joins', () => {
    const { blots } = race();
    expect(read(WHOLE, blots)).toMatchObject({ got: 3, used: 8, whole: true });
    expect(read(STONE, blots)).toMatchObject({ got: 2, used: 5, whole: false });
    const apart = lay([2, 1, 'stone', 'across'], [5, 2, 'red', 'across']);
    expect(read(apart, blots)).toMatchObject({ got: 2, used: 5, whole: false });
    const wrong = lay([2, 1, 'stone', 'across'], [2, 2, 'tkkk', 'down']);
    expect(read(wrong, blots)).toMatchObject({ got: 1, used: 3, whole: false });
    expect(read(lay([2, 1, 's', 'across']), blots)).toMatchObject({ got: 0, used: 0 });
  });

  it('finishes with every blot joined and at most one letter left', async () => {
    const s = race('stonereewk');
    go(s, WHOLE);
    expect(s.p[0].got).toBe(3);
    expect(outcome(s)).toBeNull();

    const t = race('stonereew');
    const m = await play<typeof game>({ ...game, setup: () => t });
    await m.advance([[[pack(WHOLE), 0, '']]]);
    expect(m.result?.winners).toEqual([0]);
    expect(m.result?.label).toBe('Joined every blot in 0:01');
  });

  it('refuses letters a player lacks and inputs it cannot read', () => {
    const s = race('abcdefg');
    go(s, STONE);
    for (const bad of [null, 7, 'x', {}, [5, 'a', 3], ['.'.repeat(65), -1, '+'], ['A', 1.5, '+']])
      step(s, [bad, bad], random);
    expect(s.p[0]).toMatchObject({ board: page.blank, hand: 'abcdefg', n: 0 });
  });

  it('draws the letter on offer once for each press', () => {
    const s = race();
    go(s, STONE, 1, DRAW);
    go(s, STONE, 1, DRAW);
    expect(s.p[0].hand).toBe('stonereea');
    expect(s.p[0].next).toHaveLength(4);
    expect(s.p[0].next[0]).toBe('b');
    s.p[0].hand = `stoneree${'a'.repeat(MOST - 8)}`;
    go(s, STONE, 2, DRAW);
    expect(s.p[0].hand).toHaveLength(MOST);
  });

  it('swaps an unused letter and pauses that player', () => {
    const s = race();
    go(s, STONE, 1, 's');
    expect(s.p[0]).toMatchObject({ hand: 'stoneree', wait: 0 });
    go(s, STONE, 2, 'r');
    expect(spare(s.p[0])).toBe('aee');
    for (let i = 1; i < PAUSE * RATE; i++) go(s, '', 3, DRAW);
    expect(s.p[0]).toMatchObject({ board: STONE, hand: 'stoneaee' });
    go(s, '', 3, DRAW);
    expect(s.p[0]).toMatchObject({ board: page.blank, hand: 'stoneaeeb' });
  });

  it('gives the race to the most blots, then the most letters, when time runs out', () => {
    const s = race();
    go(s, STONE);
    s.t = s.end - 1;
    go(s, STONE);
    expect(outcome(s)).toEqual({ winners: [0], label: "Time's up at 2 of 3 blots" });
    Object.assign(s.p[1], { got: 2, used: 6 });
    expect(outcome(s)?.winners).toEqual([1]);
    s.p[1].used = 5;
    expect(outcome(s)?.winners).toEqual([]);
  });

  it('shares a win finished on the same step', () => {
    const s = race();
    const input = [pack(WHOLE), 0, ''];
    step(s, [input, input], random);
    expect(s.won).toEqual([0, 1]);
    expect(outcome(s)?.winners).toEqual([]);
  });

  it('lets a computer player think without seeing hidden letters', () => {
    const s = start(2, COURSES['3'], chance('1'.repeat(64)));
    step(s, [choose(s, 0, 'medium', random), null], random);
    s.t = Math.ceil(s.p[0].due / 30) * 30;
    const other = copy(s);
    other.bag = 'wwwwwwwwwwwwwwwwwwwwwwww';
    other.p[0].next = `${other.p[0].next[0]}www`;
    other.p[1].hand = 'kkkkkkkk';
    const a = choose(s, 0, 'medium', chance('2'.repeat(64)));
    expect(a).not.toBeNull();
    expect(choose(other, 0, 'medium', chance('2'.repeat(64)))).toEqual(a);
    expect(JSON.stringify(a).length).toBeLessThanOrEqual(96);
  });

  it('sounds blots, draws, and swaps', () => {
    const sounds = raceSounds(0);
    const s = race();
    const heard = (input: unknown, seat = 0) => {
      const was = copy(s);
      step(s, seat ? [null, input] : [input, null], random);
      return Object.keys(sounds).filter((k) => sounds[k as 'tick']!(was, s));
    };
    expect(heard([pack(STONE), 0, ''])).toEqual(['plop']);
    expect(heard([pack(STONE), 0, ''], 1)).toEqual(['knockLight', 'alert']);
    expect(heard([pack(STONE), 1, DRAW])).toEqual(['tok']);
    expect(heard([pack(STONE), 2, 'r'])).toEqual(['swish']);
  });
});
