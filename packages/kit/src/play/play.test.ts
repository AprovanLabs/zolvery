import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { describe, expect, it } from 'vitest';
import { buildKit, compileGame } from '../compile';
import { chance } from '../runtime/chance';
import { sandboxRules } from '../runtime/rules';
import { play } from '../test';
import {
  bestOf,
  budget,
  cardName,
  deal,
  deck,
  draw,
  euchreRules,
  followSuit,
  grid,
  isCard,
  type PlayingCard,
  parseCards,
  rankValue,
  sample,
  search,
  sortHand,
  trickWinner,
  WIN,
  without,
} from '.';

const rng = () => chance('ab'.repeat(32));
const trick = (t: string) => parseCards(t).map((card, seat) => ({ seat, card }));

describe('cards', () => {
  it('builds and deals decks', () => {
    expect(new Set(deck()).size).toBe(52);
    expect(deck('euchre')).toHaveLength(24);
    expect(deck({ copies: 2 })).toHaveLength(104);
    expect(deck('standard', rng())).toEqual(deck('standard', rng()));
    const { hands, rest } = deal(deck(), 4, 5);
    expect(hands[1][0]).toBe('3C');
    expect(rest).toHaveLength(32);
    expect(draw([1, 2, 3], 2)).toEqual({ drawn: [1, 2], rest: [3] });
    expect(without([1, 2, 1], 1)).toEqual([2, 1]);
  });

  it('reads cards', () => {
    expect(parseCards('10h, as')).toEqual(['TH', 'AS']);
    expect(isCard('1H') || isCard('') || isCard(4)).toBe(false);
    expect(rankValue('AS')).toBe(14);
    expect(cardName('TH')).toBe('Ten of hearts');
    expect(sortHand(parseCards('2H AS KH 3S'))).toEqual(['AS', '3S', 'KH', '2H']);
  });

  it('settles tricks', () => {
    expect(trickWinner([])).toBeNull();
    expect(trickWinner(trick('5H AS 9H'))!.seat).toBe(2);
    expect(trickWinner(trick('5H 2C AH'), { trump: 'C' })!.seat).toBe(1);
    expect(trickWinner(trick('5H 5H'))!.seat).toBe(0);
    expect(followSuit(parseCards('2H AS'), trick('9H'))).toEqual(['2H']);
    expect(followSuit(parseCards('2D AS'), trick('9H'))).toEqual(['2D', 'AS']);
  });

  it('plays euchre bowers', () => {
    const r = euchreRules('H');
    expect(trickWinner(trick('AH JD 9C'), r)!.seat).toBe(1);
    expect(trickWinner(trick('JD JH'), r)!.seat).toBe(1);
    expect(followSuit(parseCards('JD 9H'), trick('AD'), r)).toEqual(['JD', '9H']);
  });
});

describe('grid', () => {
  const g = grid(6, 7);
  it('finds cells', () => {
    expect(g.at(2, 3)).toBe(17);
    expect([g.row(17), g.col(17), g.at(6, 0)]).toEqual([2, 3, -1]);
    expect(g.isCell(42) || g.isCell(1.5)).toBe(false);
    expect(g.neighbors(0)).toEqual([1, 7]);
    expect(g.ray(g.at(4, 0), [1, 1])).toEqual([g.at(5, 1)]);
    expect(g.ray(0, [0, 0])).toEqual([]);
    expect(g.line(0, 16)).toEqual([0, 8, 16]);
    expect(g.line(0, 9)).toBeNull();
    expect(g.name(g.at(5, 0))).toBe('a1');
    expect(g.parse('c4')).toBe(g.at(2, 2));
    expect(grid(8).dark(56)).toBe(true);
  });
  it('finds lines', () => {
    const b = g.fill(0);
    const want = [0, 1, 2, 3].map((k) => g.at(5 - k, 1 + k));
    for (const i of want) b[i] = 2;
    expect(g.findLine(b, 4)!.sort()).toEqual(want.sort());
    expect(g.run(b, want[0])).toHaveLength(4);
    expect(g.findLine(b, 5)).toBeNull();
  });
});

describe('search', () => {
  const g = grid(3);
  type T = { b: number[]; t: number };
  const ttt = {
    moves: (s: T) => g.cells.filter((i) => !s.b[i]),
    apply: (s: T, i: number) => ({ b: s.b.map((v, k) => (k === i ? s.t : v)), t: 3 - s.t }),
    over: (s: T) => !!g.findLine(s.b, 3),
    score: (s: T) => {
      const l = g.findLine(s.b, 3);
      return l ? (s.b[l[0]] === 1 ? WIN : -WIN) : 0;
    },
    depth: 9,
    nodes: 100_000,
  };

  it('wins and blocks', () => {
    expect(search({ b: [1, 1, 0, 2, 2, 0, 0, 0, 0], t: 1 }, ttt).move).toBe(2);
    expect(search({ b: [1, 0, 0, 2, 2, 0, 0, 0, 1], t: 1 }, ttt).move).toBe(5);
  });

  it('stops at its budget and undoes moves', () => {
    const s = { b: g.fill(0), t: 1 };
    const r = search(s, {
      ...ttt,
      nodes: 300,
      apply: (x, i) => {
        x.b[i] = x.t;
        x.t = 3 - x.t;
        return x;
      },
      undo: (x, i) => {
        x.b[i] = 0;
        x.t = 3 - x.t;
      },
    });
    expect(r.nodes).toBeLessThanOrEqual(300);
    expect(r.move).not.toBeNull();
    expect(s).toEqual({ b: g.fill(0), t: 1 });
  });

  it('handles extra turns and chance', () => {
    // Taking 1 keeps the turn, so 1 then 2 beats 2 alone.
    type S = { n: number; t: number; left: number };
    const r = search<S, number>(
      { n: 0, t: 0, left: 2 },
      {
        moves: () => [2, 1],
        apply: (s, m) => ({
          n: s.n + (s.t ? -m : m),
          t: m === 1 ? s.t : 1 - s.t,
          left: s.left - 1,
        }),
        over: (s) => !s.left,
        turn: (s) => s.t,
        score: (s) => s.n,
      },
    );
    expect(r.move).toBe(1);
    type C = { v: number; roll?: boolean };
    const c = search<C, string>(
      { v: 0 },
      {
        moves: () => ['safe', 'risk'],
        apply: (_, m) => (m === 'safe' ? { v: 3 } : { v: 0, roll: true }),
        chance: (s) =>
          s.roll
            ? [
                { state: { v: 10 }, p: 1 },
                { state: { v: 0 }, p: 1 },
              ]
            : null,
        over: (s) => !s.roll && s.v !== 0,
        score: (s) => s.v,
        depth: 2,
      },
    );
    expect(c.move).toBe('risk');
  });

  it('repeats with the same chance', () => {
    const run = () =>
      search({ b: g.fill(0), t: 1 }, { ...ttt, nodes: 2000, strength: 'easy', random: rng() });
    expect(run()).toEqual(run());
    expect(search({ b: g.fill(1), t: 1 }, ttt).move).toBeNull();
  });

  it('samples and picks', () => {
    const r = sample({
      moves: [1, 5, 3],
      world: (x) => x.die(),
      playout: (w, m) => w + m,
      random: rng(),
      nodes: 30,
    });
    expect([r.move, r.nodes]).toEqual([5, 30]);
    expect(bestOf([1, 3, 2], (x) => x)).toBe(3);
    expect(bestOf([], (x) => x)).toBeUndefined();
    const b = budget(2);
    expect([b.spend(), b.spend(), b.spend(), b.done]).toEqual([true, true, false, true]);
  });
});

it('runs in the sandbox and stays out of games that skip it', async () => {
  const kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  const box = await createSandbox();
  const src = `import { defineGame, deck, findMelds, grid, search, Hand } from 'zolvery';
  const g = grid(8);
  export const game = defineGame({ name: 'K',
    setup: ({ random }) => ({ d: deck('euchre', random) }),
    moves: { m(s, n) { s.n = n; } },
    bot: (v, { strength, random }) => ['m', findMelds(v.d.slice(0, 10)).points * 0 + search(0, { moves: () => [1, 2, 3, 4, 5, 6],
      apply: (s, m) => s + m, score: (s) => g.cells.reduce((a, i) => a + ((i * s) % 7), 0),
      depth: 20, strength, random }).nodes],
  });
  export default () => <Hand cards={[]} />;`;
  const out = await compileGame({ 'game.tsx': src }, kit);
  const m = await play(sandboxRules(box, out.rules));
  expect((m.state as { d: PlayingCard[] }).d).toHaveLength(24);
  expect(((await m.bot(0, 'hard')) as any)[1]).toBe(1000);
  const plain = await compileGame(
    {
      'game.tsx': `import { defineGame } from 'zolvery';
      export const game = defineGame({ name: 'P', setup: () => ({}), moves: {} });
      export default () => null;`,
    },
    kit,
  );
  expect(plain.rules).not.toMatch(/hearts|findLine|playout/);
});
