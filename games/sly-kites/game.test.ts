import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { type BotMove, belief, choose, truth } from './bot';
import { game } from './game';
import {
  act,
  answer,
  GUST,
  type Kite,
  legal,
  lose,
  ROUNDS,
  type State,
  setup,
  TOP,
  turn,
  view,
} from './rules';

const HANDS: Kite[][] = [
  ['crane', 'hawk'],
  ['turtle', 'octopus'],
  ['crane', 'crane'],
];
const seed = (g: number) => g.toString(16).padStart(64, 'a');

function fix(s: State, heights = [1, 1, 1]) {
  s.flyers.forEach((f, i) => {
    f.hand = HANDS[i].slice();
    f.height = heights[i];
  });
  s.deck = ['octopus', 'octopus', 'hawk', 'hawk', 'turtle', 'turtle'];
  s.first = s.turn = 0;
  s.lookout = 2;
  return s;
}
const table = (heights?: number[]) => fix(setup(3, chance(seed(1))), heights);
const r = chance(seed(2));

function apply(s: State, [what, arg]: BotMove, random: Random) {
  if (what === 'act') act(s, arg, random);
  else if (what === 'answer') answer(s, arg, random);
  else lose(s, arg, random);
}

describe('kite bluff', () => {
  it('deals two kites each and keeps them hidden', async () => {
    for (const n of [3, 4, 5]) {
      const m = await play(game, { seats: n });
      expect(m.manifest.serverHosted).toBe(true);
      expect(m.state.deck).toHaveLength((n === 5 ? 16 : 12) - 2 * n);
      const v = await m.view(1);
      expect(v.flyers.map((f) => !!f.hand)).toEqual(m.state.flyers.map((_, i) => i === 1));
      expect('deck' in v).toBe(false);
      expect((await m.view(null)).flyers.every((f) => f.hand === null)).toBe(true);
    }
  });

  it('lets the lookout answer a Crane and hides whether it was true', async () => {
    const fixed = { ...game, setup: (ctx: any) => fix(game.setup(ctx)) };
    const m = await play(fixed as typeof game, { seats: 3 });
    expect(await m.refused(['act', { act: 'cut', target: 1 }])).toMatch(/height 4/);
    expect(await m.refused(['act', { act: 'hawk' }])).toMatch(/Choose a rival/);
    expect(await m.refused(['answer', 'allow'])).toMatch(/no claim/);
    await m.move(['act', { act: 'crane' }]);
    expect(m.turn).toEqual([2]);
    expect((await m.view(0)).now!.lie).toBe(false);
    expect((await m.view(2)).now!.lie).toBe(null);
    expect(await m.refused(['answer', 'block'])).toMatch(/No kite blocks/);
    await m.move(['answer', 'allow']);
    expect(m.state.flyers[0].height).toBe(4);
    expect(m.state.gust).toBe(1);
    expect(m.turn).toEqual([1]);
    await m.move(['act', { act: 'crane' }]);
    expect(m.turn).toEqual([0]);
    expect((await m.view(0)).now!.lie).toBe(null);
    await m.move(['answer', 'challenge']);
    // The caught bluffer picks a kite, and the challenger takes the gust.
    expect(m.turn).toEqual([1]);
    expect(m.state.flyers[0].height).toBe(5);
    expect((await m.view(2)).now!.lie).toBe(true);
    expect(await m.refused(['lose', 'crane'])).toMatch(/one of your kites/);
    await m.move(['lose', 'turtle']);
    expect(m.state.flyers[1].height).toBe(1);
    expect(m.state.gust).toBe(0);
    expect((await m.view(null)).flyers[1].lost).toEqual(['turtle']);
  });

  it('replaces a proven kite and carries out the claim', () => {
    const s = table();
    act(s, { act: 'crane' }, r);
    answer(s, 'challenge', r);
    expect(s.flyers[2].lost).toEqual(['crane']);
    expect(s.flyers[0].hand).toHaveLength(2);
    expect(s.flyers[0].height).toBe(4);
    expect(s.deck).toHaveLength(6);
  });

  it('blocks an Octopus and settles a challenge to the block', () => {
    const s = table([2, 3, 3]);
    act(s, { act: 'octopus', target: 1 }, r);
    answer(s, 'block', r);
    expect(turn(s)).toBe(0);
    expect(view(s, 0).now!.blockLie).toBe(null);
    expect(view(s, 0).now!.lie).toBe(true);
    answer(s, 'challenge', r);
    lose(s, 'hawk', r);
    expect(s.flyers.map((f) => f.height)).toEqual([2, 3, 3]);

    act(s, { act: 'octopus', target: 2 }, r);
    answer(s, 'block', r);
    answer(s, 'challenge', r);
    expect(s.flyers.map((f) => f.height)).toEqual([2, 5, 1]);
  });

  it('takes two kites from a wrong challenge to a Hawk', () => {
    const s = table();
    act(s, { act: 'hawk', target: 1 }, r);
    answer(s, 'challenge', r);
    lose(s, 'turtle', r);
    expect(s.flyers[1].lost).toEqual(['turtle', 'octopus']);
    expect(s.flyers[0].height).toBe(0);
    expect(turn(s)).toBe(2);
  });

  it('charges for a blocked Hawk', () => {
    const s = table([3, 1, 1]);
    act(s, { act: 'hawk', target: 1 }, r);
    answer(s, 'block', r);
    answer(s, 'allow', r);
    expect(s.flyers[0].height).toBe(2);
    expect(s.flyers[1].hand).toHaveLength(2);
  });

  it('shows a peeked kite only to the one who peeked', () => {
    const s = table();
    act(s, { act: 'turtle', target: 2 }, r);
    answer(s, 'allow', r);
    expect(view(s, 0).flyers[2].seen).toEqual(['crane']);
    expect(view(s, 1).flyers[2].seen).toEqual([]);
    expect(view(s, null).flyers[2].seen).toEqual([]);
    expect(belief(view(s, 0), 0, 2)[0]).toBe(1);
  });

  it('cuts only downward until the top of the sky', () => {
    const s = table([5, 5, 2]);
    expect(legal(s, 0).filter((p) => p.act === 'cut')).toEqual([{ by: 0, act: 'cut', target: 2 }]);
    act(s, { act: 'cut', target: 2 }, r);
    expect(s.flyers[0].height).toBe(0);
    expect(s.flyers[2].hand).toHaveLength(1);
    const high = table([TOP, TOP, 2]);
    expect(legal(high, 0).map((p) => p.act)).toEqual(['cut', 'cut']);
  });

  it('caps the gust', () => {
    const s = table();
    for (let i = 0; i < 5; i++) {
      act(s, { act: 'turtle', target: (s.turn + 1) % 3 }, r);
      answer(s, 'allow', r);
    }
    expect(s.gust).toBe(GUST);
  });

  it('ends with the last flyer aloft', async () => {
    const fixed = {
      ...game,
      setup: (ctx: any) => {
        const s = fix(game.setup(ctx), [5, 0, 0]);
        s.flyers[1] = { hand: [], lost: HANDS[1], height: 0 };
        s.flyers[2] = { hand: ['crane'], lost: ['crane'], height: 0 };
        return s;
      },
    };
    const m = await play(fixed as typeof game, { seats: 3 });
    await m.move(['act', { act: 'cut', target: 2 }]);
    expect(m.result).toEqual({ winners: [0], label: 'Last kites in the sky' });
    expect((await m.view(null)).flyers[0].hand).toEqual(HANDS[0]);
  });

  it('ends at dusk', () => {
    const s = table([0, 2, 0]);
    s.round = ROUNDS;
    for (let i = 0; i < 3; i++) act(s, { act: 'climb' }, r);
    expect(s.winners).toEqual([1]);
  });
});

describe('kite bluff bots', () => {
  it('challenge a claim they know is false', () => {
    const s = table();
    s.flyers[2].hand = ['turtle', 'turtle'];
    s.flyers[1].lost = ['turtle'];
    s.flyers[1].hand = ['octopus'];
    act(s, { act: 'turtle', target: 2 }, r);
    const v = view(s, 2);
    expect(truth(v, 2)).toBe(0);
    expect(choose(v, 2, 'hard', r)).toEqual(['answer', 'challenge']);
  });

  it('cut to win', () => {
    const s = table([5, 0, 0]);
    s.flyers[1] = { hand: [], lost: HANDS[1], height: 0 };
    s.flyers[2] = { hand: ['crane'], lost: ['crane'], height: 0 };
    expect(choose(view(s, 0), 0, 'hard', r)).toEqual(['act', { act: 'cut', target: 2 }]);
  });

  it('bluff, challenge, and beat careless flyers', () => {
    let lies = 0;
    let calls = 0;
    let won = 0;
    for (let g = 0; g < 12; g++) {
      const random = chance(seed(g + 10));
      const s = setup(3, random);
      const me = g % 3;
      while (!s.winners) {
        const i = turn(s);
        const v = view(s, i);
        let m = choose(v, i, 'hard', random);
        if (i !== me && v.phase === 'act') {
          const p = random.pick(legal(v, i).filter((x) => x.act !== 'climb'));
          m = ['act', { act: p.act, target: p.target ?? undefined }];
        }
        apply(s, m, random);
      }
      if (s.winners.includes(me)) won++;
      for (const t of s.log) {
        if (t.by === me && t.lie) lies++;
        if (t.caller === me) calls++;
      }
    }
    expect(lies).toBeGreaterThan(0);
    expect(calls).toBeGreaterThan(6);
    expect(won).toBeGreaterThan(6);
  });

  it.each([
    [3, 'easy'],
    [4, 'medium'],
    [5, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 400);
    expect(m.result).not.toBe(null);
  });
});
