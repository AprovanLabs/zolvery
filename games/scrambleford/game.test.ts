import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { income, mapOf, type State, scores, type Unit, walks } from './rules';
import summary from './summary';

const { g } = mapOf(9);
const at = (r: number, c: number) => g.at(r, c);
const unit = (id: number, seat: number, cell: number, more: Partial<Unit> = {}): Unit => ({
  id,
  seat,
  kind: 'guard',
  at: cell,
  hp: 5,
  did: 0,
  ...more,
});

/** An open meadow with a town in each corner and a village between. */
async function meadow(more?: (s: State) => void) {
  const rigged = {
    ...game,
    setup: (ctx: any) => {
      const s = game.setup(ctx);
      s.land = 'm'.repeat(81);
      s.towns = [
        { at: at(7, 1), owner: 0, level: 1 },
        { at: at(1, 7), owner: 1, level: 1 },
        { at: at(5, 3), owner: -1, level: 1 },
      ];
      s.units = [unit(0, 0, at(7, 1)), unit(1, 1, at(1, 7))];
      s.sides = [
        { coins: 10, crafts: [] },
        { coins: 10, crafts: [] },
      ];
      s.next = 10;
      more?.(s);
      return s;
    },
  } as typeof game;
  return play(rigged, { seats: 2 });
}

describe('scrambleford', () => {
  it('gives every player a town and two villages', async () => {
    for (const [seats, map] of [
      [2, 'continent'],
      [4, 'islands'],
    ] as const) {
      const m = await play(game, { seats, settings: { map } });
      expect(m.state.towns).toHaveLength(seats * 3);
      expect(scores(m.state)).toEqual(new Array(seats).fill(1));
      expect(m.state.units).toHaveLength(seats);
    }
    const m = await play(game, { seats: 2 });
    expect((await m.summary(summary))?.note).toBe('Round 1 of 10');
  });

  it('claims a village by walking in', async () => {
    const m = await meadow();
    expect(await m.refused(['order', { from: at(1, 7), to: at(1, 6) }])).toMatch(/your units/);
    expect(await m.refused(['order', { from: at(7, 1), to: at(4, 1) }])).toMatch(/get there/);
    await m.move(['order', { from: at(7, 1), to: at(5, 3) }]);
    expect(scores(m.state)).toEqual([2, 1]);
    expect(m.state.news).toMatchObject({ took: true, paths: [[at(7, 1), at(6, 2), at(5, 3)]] });
    expect(await m.refused(['order', { from: at(5, 3), to: at(5, 4) }])).toMatch(/done/);
  });

  it('stops in woods unless trails are known', async () => {
    const m = await meadow((s) => {
      s.land = g.cells.map((i) => (g.row(i) === 6 ? 'f' : 'm')).join('');
    });
    expect(walks(m.state, m.state.units[0]).steps[at(5, 1)]).toBe(-1);
    await m.move(['buy', { learn: 'trails' }]);
    expect(walks(m.state, m.state.units[0]).steps[at(5, 1)]).toBe(2);
    expect(await m.refused(['buy', { learn: 'trails' }])).toMatch(/already/);
  });

  it('trades blows and steps into a cleared tile', async () => {
    const m = await meadow((s) => {
      s.units = [unit(0, 0, at(4, 4)), unit(1, 1, at(4, 5), { hp: 4 }), unit(2, 0, at(3, 5))];
    });
    await m.move(['order', { from: at(4, 4), hit: at(4, 5) }]);
    expect(m.state.units.map((u) => u.hp)).toEqual([4, 2, 5]);
    await m.move(['order', { from: at(3, 5), hit: at(4, 5) }]);
    expect(m.state.units.map((u) => u.at)).toEqual([at(4, 4), at(4, 5)]);
  });

  it('lets slingers hit from afar without an answer', async () => {
    const m = await meadow((s) => {
      s.units = [unit(0, 0, at(4, 3), { kind: 'slinger', hp: 3 }), unit(1, 1, at(4, 5))];
    });
    await m.move(['order', { from: at(4, 3), hit: at(4, 5) }]);
    expect(m.state.units.map((u) => u.hp)).toEqual([3, 3]);
  });

  it('takes a rival town held for a round', async () => {
    const m = await meadow((s) => {
      s.towns[2].owner = 1;
      s.units[0].at = at(6, 2);
    });
    await m.move(['order', { from: at(6, 2), to: at(5, 3) }]);
    expect(m.state.towns[2].owner).toBe(1);
    await m.move(['end']);
    expect(await m.refused(['buy', { grow: at(5, 3) }])).toMatch(/Drive the rival/);
    await m.move(['end']);
    expect(m.state.towns[2].owner).toBe(0);
    expect(m.state.news?.won).toEqual([at(5, 3)]);
  });

  it('wins by taking the last town', async () => {
    const m = await meadow((s) => {
      s.units = [unit(0, 0, at(2, 6))];
    });
    await m.move(['order', { from: at(2, 6), to: at(1, 7) }]);
    await m.move(['end']);
    await m.move(['end']);
    expect(m.result).toEqual({ winners: [0], label: 'Last band standing' });
  });

  it('grows towns, hires, and learns', async () => {
    const m = await meadow();
    const home = at(7, 1);
    expect(await m.refused(['buy', { hire: 'guard', at: home }])).toMatch(/off this town/);
    expect(await m.refused(['buy', { hire: 'dragon', at: home } as any])).toMatch(/No such/);
    await m.move(['buy', { grow: home }]);
    expect(m.state.sides[0].coins).toBe(6);
    expect(income(m.state, 0)).toBe(2);
    await m.move(['order', { from: home, to: at(7, 2) }]);
    await m.move(['buy', { hire: 'rider', at: home }]);
    expect(m.state.units[2]).toMatchObject({ kind: 'rider', at: home, did: 2 });
    expect(await m.refused(['buy', { learn: 'mills' }])).toMatch(/costs 5/);
  });

  it('heals resting units and ends after the last round', async () => {
    const m = await meadow((s) => {
      s.round = s.rounds;
      s.units[0].hp = 2;
      s.towns[0].level = 2;
    });
    await m.move(['end']);
    expect(m.state.units[0].hp).toBe(4);
    await m.move(['plan', { buys: [{ grow: at(1, 7) }], end: true }]);
    expect(m.result).toEqual({ winners: [0, 1], label: 'Tied at 2 points' });
  });

  it('lets computer players finish a short game', async () => {
    const m = await play(game, { seats: 2, settings: { rounds: '8' } });
    await m.autoplay('medium');
    expect(m.result?.winners.length).toBeGreaterThan(0);
  });
});
