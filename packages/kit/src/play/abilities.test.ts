import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import {
  claimOne,
  isUnspent,
  loadout,
  nextClaim,
  offerSome,
  readChoice,
  recoverCards,
  roundAt,
  spendCard,
  unclaimed,
  unspent,
} from './abilities';
import { type Ability, abilities } from './effects';
import { routes } from './flood';
import { grid } from './grid';
import { hexMap } from './hex';

interface World {
  mana: number;
  hp: number[];
  pieces: string[];
}
type Kind = 'hit' | 'heal' | 'rest';
const DEFS = {
  zap: { name: 'Zap', cost: 2, range: 2, effects: [{ do: 'hit', n: 2 }] },
  drain: {
    name: 'Drain',
    cost: 1,
    range: 3,
    effects: [{ do: 'hit' }, { do: 'rest' }],
  },
  nap: { name: 'Nap', effects: [{ do: 'rest', n: 2 }] },
  odd: { name: 'Odd', effects: [{ do: 'rest' }], text: 'Something odd.', brief: 'Odd' },
} satisfies Record<string, Ability<Kind>>;

const set = abilities<keyof typeof DEFS, World, Kind, Ability<Kind>>(DEFS, {
  currency: 'gem',
  purse: (w) => w.mana,
  pay: (w, n) => {
    w.mana -= n;
  },
  reach: (_, n) => [0, 1, 2].slice(0, n),
  effects: {
    hit: {
      useful: (w, at) => w.hp[at] > 0,
      apply: (w, at, n) => {
        w.hp[at] -= n;
      },
      text: (n) => `hit for ${n}`,
      brief: (n) => `Hit ${n}`,
    },
    heal: { apply: () => {}, text: (n) => `heal ${n}` },
    rest: {
      useful: (w) => w.mana < 5,
      apply: (w, _, n) => {
        w.mana += n;
      },
      text: (n) => `gain ${n}`,
    },
  },
});
const world = (more: Partial<World> = {}): World => ({
  mana: 3,
  hp: [0, 5, 5],
  pieces: [],
  ...more,
});

type Card = Ability<Kind, 'turn', 'all'>;
const deck = abilities<string, World, Kind, Card, 'turn', 'all'>(
  {
    imp: {
      name: 'Imp',
      aims: true,
      effects: [
        { do: 'hit', n: 2 },
        { do: 'rest', when: 'turn', to: 'all' },
        { do: 'heal', when: 'turn' },
      ],
    },
  },
  {
    when: { turn: 'Each turn' },
    reach: () => [0, 1],
    pieces: {
      is: () => true,
      put: (w, at, _, id) => {
        w.pieces[at] = id;
      },
      lead: 'On arrival',
    },
    effects: {
      hit: {
        useful: () => false,
        apply: (w, at, n) => {
          w.hp[at] -= n;
        },
        text: (n) => `hit for ${n}`,
      },
      heal: { apply: () => {}, text: (n) => `heal ${n}` },
      rest: {
        apply: (w, _, n, to) => {
          w.mana += to === 'all' ? n * 10 : n;
        },
        text: (n, to) => `gain ${n} for ${to}`,
      },
    },
  },
);

describe('abilities', () => {
  it('knows its ids, costs, and targets', () => {
    expect(set.is('zap')).toBe(true);
    expect(set.is('toString')).toBe(false);
    expect(set.cost('nap')).toBe(0);
    expect(set.aims('nap')).toBe(false);
    expect(set.targets(world(), 'zap')).toEqual([1]);
    expect(set.targets(world(), 'nap')).toEqual([]);
  });

  it('pays and applies every effect in order', () => {
    const w = world();
    set.use(w, 'drain', 2);
    expect(w).toEqual(world({ hp: [0, 5, 4] }));
    set.use(w, 'nap');
    expect(w.mana).toBe(5);
  });

  it('refuses what is not allowed', () => {
    expect(() => set.use(world(), 'nope', 1)).toThrow(/no such action/);
    expect(() => set.use(world({ mana: 1 }), 'zap', 1)).toThrow('Zap costs 2 gems');
    expect(() => set.use(world(), 'zap', 2)).toThrow(/out of reach/);
    expect(() => set.use(world(), 'zap', '1')).toThrow(/out of reach/);
    expect(() => set.use(world(), 'zap', 0)).toThrow(/can't be used there/);
    expect(() => set.use(world({ mana: 5 }), 'nap')).toThrow(/can't be used now/);
  });

  it('says what can be used', () => {
    expect(set.usable(world(), 'zap')).toBe(true);
    expect(set.usable(world({ mana: 0 }), 'zap')).toBe(false);
    expect(set.usable(world({ hp: [0, 0, 4] }), 'zap')).toBe(false);
    expect(set.usable(world({ mana: 5 }), 'drain')).toBe(true);
  });

  it('describes itself', () => {
    expect(set.text('drain')).toBe('Hit for 1 and gain 1.');
    expect(set.brief('drain')).toEqual(['Hit 1', 'Gain 1']);
    expect(set.text('odd')).toBe('Something odd.');
    expect(set.brief('odd')).toEqual(['Odd']);
  });

  it('puts pieces in play and runs later effects on cue', () => {
    const w = world();
    expect(deck.targets(w, 'imp')).toEqual([0, 1]);
    deck.use(w, 'imp', 0);
    expect(w).toEqual(world({ hp: [-2, 5, 5], pieces: ['imp'] }));
    deck.trigger(w, 'imp', 'turn', 1);
    expect(w.mana).toBe(13);
    expect(deck.text('imp')).toBe('On arrival: hit for 2. Each turn: gain 1 for all and heal 1.');
    expect(deck.text('imp', (e) => !e.when)).toBe('On arrival: hit for 2.');
  });
});

describe('loadouts and choices', () => {
  it('spends cards and takes back the oldest first', () => {
    const h = loadout(['a', 'b', 'c']);
    spendCard(h, 'b');
    spendCard(h, 'a');
    expect(unspent(h)).toEqual(['c']);
    expect(isUnspent(h, 'a')).toBe(false);
    expect(() => spendCard(h, 'a')).toThrow(/spent/);
    expect(() => spendCard(h, 'z')).toThrow(/have that card/);
    expect(recoverCards(h, 1)).toEqual(['b']);
    expect(recoverCards(h)).toEqual(['a']);
    expect(h.cards).toEqual(['a', 'b', 'c']);
  });

  it('offers different choices', () => {
    const o = offerSome([1, 2, 3, 4], 2, chance('ab'.repeat(32)), [1, 2]);
    expect(o.sort()).toEqual([3, 4]);
    expect(readChoice(o, 3)).toBe(3);
    expect(() => readChoice(o, 1)).toThrow();
  });

  it('gives each seat its own claim', () => {
    const pool = ['x', 'y', 'z'];
    const c: (string | null)[] = [null, null, null];
    claimOne(c, 0, pool, 'y');
    expect(nextClaim(c)).toBe(1);
    expect(unclaimed(pool, c)).toEqual(['x', 'z']);
    expect(() => claimOne(c, 0, pool, 'x')).toThrow(/already/);
    expect(() => claimOne(c, 1, pool, 'y')).toThrow(/Someone else/);
    expect(() => claimOne(c, 1, pool, 'q')).toThrow(/no such/);
    claimOne(c, 1, pool, 'x');
    expect(c).toEqual(['y', 'x', 'z']);
    expect(nextClaim(c)).toBe(-1);
  });

  it('turns the lead each round', () => {
    expect(roundAt(0, 3)).toEqual({ round: 0, seat: 0, last: false });
    expect(roundAt(3, 3)).toEqual({ round: 1, seat: 1, last: false });
    expect(roundAt(5, 3)).toEqual({ round: 1, seat: 0, last: true });
    expect(roundAt(3, 3, false).seat).toBe(0);
  });
});

describe('routes', () => {
  const g = grid(3, 3);
  it('measures from several starts', () => {
    const r = routes(g, [0, 8]);
    expect(r.steps[4]).toBe(2);
    expect(r.reached).toHaveLength(7);
    expect(r.toward(0)).toBe(-1);
    expect(r.away(4)).toBe(-1);
    expect(r.path(4)).toHaveLength(3);
  });
  it('goes around closed cells and stops at the limit', () => {
    const r = routes(g, 0, { open: (i) => i !== 1 && i !== 4 });
    expect(r.path(2)).toEqual([2, 5, 8, 7, 6, 3, 0]);
    expect(r.path(1)).toEqual([1, 0]);
    expect([...routes(g, 0, { most: 1 }).reached].sort()).toEqual([1, 3]);
    expect(routes(g, 0, { most: 1 }).path(8)).toBeNull();
  });
  it('breaks ties by preference', () => {
    expect(routes(g, 0, { prefer: (_, j) => -j }).toward(4)).toBe(3);
    expect(routes(g, 0, { prefer: (_, j) => j }).toward(4)).toBe(1);
  });
});

it('reads a hex map from text', () => {
  const { hex, marks, find } = hexMap(['.a.', '.#..', '..b'], '#');
  expect(hex.size).toBe(9);
  expect(marks[1]).toBe('a');
  const [a] = find('a');
  expect(hex.neighbors(a)).toHaveLength(3);
  expect(hex.distance(a, find('b')[0])).toBe(2);
});
