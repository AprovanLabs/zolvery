import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { CARDS, type CardId, type KEEPER_IDS, KEEPERS, LEARNABLE } from './content';
import { game } from './game';
import {
  advance,
  cards,
  danger,
  HOURS,
  hollowOf,
  mapsFor,
  type State,
  spell,
  start,
} from './rules';
import summary from './summary';

const MAP = '...../.#../..k../..../#C#C#';
const solo = hollowOf(MAP);
const home = solo.homes[0];
const door = solo.hex.cells.find((i) => solo.next[i] === home)!;
const near = solo.hex.cells.find((i) => solo.next[i] === door)!;

/** A solo match with only the frost given and the keeper beside it. */
function rigged(frost: Record<number, number>, more?: (s: State) => void) {
  return {
    ...game,
    setup: (ctx: any) => {
      const s = start(1, 'medium', ctx.random, MAP);
      s.frost = solo.hex.fill((i) => frost[i] ?? 0);
      s.coming = [];
      more?.(s);
      return s;
    },
  } as typeof game;
}

async function soloWith(
  id: (typeof KEEPER_IDS)[number],
  frost: Record<number, number>,
  more?: (s: State) => void,
) {
  const m = await play(rigged(frost, more), { seats: 1 });
  await m.move(['pick', id]);
  return m;
}
const beside = (i: number) => solo.near[i].find((j) => !solo.home[j])!;

describe('hold the hollow', () => {
  it('builds maps for every table where all frost finds a cottage', async () => {
    for (const n of [1, 2, 3]) {
      expect(mapsFor(n).length).toBeGreaterThanOrEqual(10);
      for (const map of mapsFor(n)) {
        const m = hollowOf(map);
        expect(m.starts).toHaveLength(n);
        expect(m.homes).toHaveLength(n === 3 ? 3 : 2);
        for (const i of m.hex.cells) {
          expect(m.far[i]).toBeGreaterThanOrEqual(0);
          if (!m.home[i]) expect(m.far[m.next[i]]).toBe(m.far[i] - 1);
        }
      }
      const seen = new Set<string>();
      for (const seed of ['a', 'b', 'c', 'd']) {
        const { state } = await play(game, { seats: n, seed });
        expect(mapsFor(n)).toContain(state.map);
        expect(state.frost).toHaveLength(hollowOf(state.map).hex.size);
        seen.add(state.map);
      }
      expect(seen.size).toBeGreaterThan(1);
    }
  });

  it('describes every card', () => {
    for (const id of Object.keys(CARDS) as CardId[]) {
      expect(cards.text(id).length).toBeGreaterThan(5);
      expect(spell(id).effects.length).toBeLessThanOrEqual(2);
    }
    expect(LEARNABLE.length).toBeGreaterThanOrEqual(7);
    expect(cards.text('hammer')).toBe('Melt 2 frost.');
  });

  it('gives each player a different keeper', async () => {
    const m = await play(game, { seats: 3 });
    expect((await m.summary(summary))?.note).toBe('Choosing keepers');
    expect(await m.refused(['end'])).toMatch(/keeper first/);
    await m.move(['pick', 'flint']);
    expect(await m.refused(['pick', 'flint'])).toMatch(/Someone else/);
    await m.move(['pick', 'sorrel']);
    expect(m.state.claims).toEqual(['flint', 'sorrel', 'burdock']);
    expect(m.state.keepers[0].cards).toEqual(KEEPERS.flint.cards);
    expect((await m.summary(summary))?.note).toMatch(/^Hour 1 of 8 · 0 of \d+ frost melted$/);
  });

  it('melts frost and rests the card for an hour', async () => {
    const at = solo.near[solo.starts[0]][0];
    const m = await soloWith('flint', { [at]: 9 }, (s) => {
      s.warmth = s.most = 50;
    });
    expect(await m.refused(['play', { card: 'torch', at }])).toMatch(/have that card/);
    expect(await m.refused(['play', { card: 'hammer', at: home }])).toBeTruthy();
    await m.move(['play', { card: 'hammer', at }]);
    expect(m.state.frost[at]).toBe(7);
    expect(m.state.melted).toBe(2);
    expect(m.state.keepers[0].embers).toBe(2);
    expect(await m.refused(['play', { card: 'hammer', at }])).toMatch(/spent/);
    expect(await m.refused(['play', { card: 'forge', at }])).toMatch(/costs 3 embers/);
    await m.move(['end']);
    expect(m.state.keepers[0].spent).toEqual(['hammer']);
    expect(m.state.keepers[0].embers).toBe(5);
    expect(m.state.offer).toHaveLength(2);
    expect(await m.refused(['end'])).toMatch(/new card/);
    await m.move(['learn', m.state.offer[0]]);
    expect(m.state.keepers[0].cards).toHaveLength(4);
    await m.move(['end']);
    expect(m.state.keepers[0].spent).toEqual([]);
  });

  it('walks once an hour', async () => {
    const m = await soloWith('sorrel', {});
    const to = solo.near[solo.starts[0]][0];
    await m.move(['walk', to]);
    expect(m.state.keepers[0].at).toBe(to);
    expect(await m.refused(['walk', solo.starts[0]])).toMatch(/walked/);
  });

  it('walks out of frost that landed on a keeper', async () => {
    const m = await soloWith('sorrel', { [solo.starts[0]]: 3 });
    const to = solo.near[solo.starts[0]][0];
    await m.move(['walk', to]);
    expect(m.state.path).toEqual([[solo.starts[0], to]]);
  });

  it('takes warmth for frost that gets in, less any shield', async () => {
    const m = await soloWith('burdock', { [door]: 5 }, (s) => {
      s.warmth = s.most = 8;
    });
    expect(danger(m.state)).toBe(5);
    await m.move(['play', { card: 'dam', at: home }]);
    expect(danger(m.state)).toBe(3);
    await m.move(['end']);
    expect(m.state.warmth).toBe(5);
    expect(m.state.melted).toBe(2);
  });

  it('pushes and holds frost', async () => {
    const m = await soloWith('burdock', { [door]: 3 });
    await m.move(['walk', beside(door)]);
    await m.move(['play', { card: 'slap', at: door }]);
    expect(m.state.frost[door]).toBe(0);
    expect(m.state.frost[solo.back[door]]).toBe(2);

    const h = await soloWith('sorrel', { [near]: 3 });
    await h.move(['play', { card: 'snare', at: near }]);
    await h.move(['end']);
    expect(h.state.frost[near]).toBe(2);
    expect(h.state.held).toEqual([]);
    const s = JSON.parse(JSON.stringify(h.state)) as State;
    advance(s);
    expect(s.frost[door]).toBe(2);
  });

  it('wins as soon as enough frost is melted', async () => {
    const at = solo.near[solo.starts[0]][0];
    const m = await soloWith('flint', { [at]: 2 }, (s) => {
      s.melted = s.goal - 1;
    });
    await m.move(['play', { card: 'hammer', at }]);
    expect(m.result).toEqual({ winners: [0], label: 'Dawn breaks in 1 hour', coop: 'won' });
  });

  it('loses when the warmth or the night runs out', async () => {
    const m = await soloWith('flint', { [door]: 9 });
    await m.move(['end']);
    expect(m.result).toEqual({ winners: [], label: 'The hollow froze in hour 1', coop: 'lost' });

    const late = await soloWith('flint', {}, (s) => {
      s.turns = HOURS - 1;
    });
    await late.move(['end']);
    expect(late.result).toEqual({ winners: [], label: 'The long night won', coop: 'lost' });
  });

  it('joins steps in one move', async () => {
    const at = solo.near[solo.starts[0]][0];
    const m = await soloWith('flint', { [at]: 1 });
    expect(await m.refused(['combo', {}])).toBeTruthy();
    await m.move(['combo', { play: { card: 'hammer', at }, end: true }]);
    expect(m.state.turns).toBe(1);
    expect(m.state.news).toMatchObject({ did: 'play', card: 'hammer' });
  });

  it('lets computer keepers win together on easy', async () => {
    const m = await play(game, { seats: 2, settings: { level: 'easy' } });
    await m.autoplay('medium');
    expect(m.result?.winners).toEqual([0, 1]);
    expect(m.result?.coop).toBe('won');
  });
});
