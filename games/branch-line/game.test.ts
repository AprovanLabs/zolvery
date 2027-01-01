import { describe, expect, it } from 'vitest';
import { grid, type Settings } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { beliefs } from './bot';
import { game } from './game';
import { costOf, EMPTY, ends, gap, HILL, netOf, reach, type State, setup, spots } from './rules';

// A 7×7 map. Seat 0 is the rival; seat 1 has checked the rival's station.
const fixed = {
  ...game,
  setup: (ctx: any): State => ({
    ...game.setup(ctx),
    size: 7,
    depot: 24,
    stations: [3, 21, 27],
    hills: [0],
    track: new Array(49).fill(-1),
    roles: ['rival', 'builder', 'builder'],
    given: [0, 1, 2],
    checked: [-1, 0, -1],
    supply: 5,
    left: 5,
    turn: 1,
  }),
};
const start = (settings: Settings = { talk: 'aloud' }) =>
  play(fixed as typeof game, { seats: 3, settings });
type M = Awaited<ReturnType<typeof start>>;

async function markAll(m: M) {
  for (const i of [...m.turn]) await m.move(['claim', m.state.given[i]], i);
}
async function layAll(m: M, cells: number[]) {
  for (const c of cells) await m.move(['lay', c]);
}

describe('branch line', () => {
  it('makes a map with too little track for every station', async () => {
    for (const seats of [3, 4, 5, 6]) {
      const { state: s, turn } = await play(game, { seats });
      expect(turn).toHaveLength(seats);
      expect(s.roles.filter((r) => r === 'rival')).toHaveLength(1);
      expect(s.stations).toHaveLength(seats);
      expect(new Set(s.given).size).toBe(seats);
      const n = netOf(s);
      const truth = s.given.filter((_, i) => s.roles[i] === 'builder').map((k) => s.stations[k]);
      expect(costOf(n, s.stations)).toBeGreaterThan(s.supply);
      expect(costOf(n, truth)).toBeLessThanOrEqual(s.supply);
      expect(s.checked[s.roles.indexOf('rival')]).toBe(-1);
      expect(s.checked.filter((k) => k >= 0)).toHaveLength(seats === 3 ? 1 : 2);
      s.checked.forEach((k, i) => {
        expect(k === s.given[i]).toBe(false);
      });
    }
  });

  it('raises ridges with a gap the line can use', () => {
    const random = chance('ab'.repeat(32));
    for (const seats of [3, 4, 5, 6]) {
      let used = 0;
      for (let k = 0; k < 30; k++) {
        const s = setup(seats, {}, random);
        const g = grid(s.size);
        const n = netOf(s);
        const route: number[] = [];
        costOf(n, s.stations, undefined, route);
        const hill = (c: number) => n.ground[c] === HILL;
        const passes = g.cells.filter(
          (c) =>
            n.ground[c] === EMPTY &&
            ((hill(g.step(c, [0, -1])) && hill(g.step(c, [0, 1]))) ||
              (hill(g.step(c, [-1, 0])) && hill(g.step(c, [1, 0])))),
        );
        expect(s.hills.length).toBeGreaterThanOrEqual(4);
        expect(passes.length).toBeGreaterThan(0);
        if (passes.some((c) => route.includes(c))) used++;
        for (const c of s.stations) expect(gap(n, reach(n), c)).toBeLessThan(20);
      }
      expect(used).toBeGreaterThan(20);
    }
  });

  it('keeps roles and stations hidden', async () => {
    const m = await start();
    await m.move(['claim', 2], 2);
    const one = await m.view(1);
    expect(one.roles).toEqual([null, 'builder', null]);
    expect(one.needed).toEqual([false, true, null]);
    expect(one.claims).toEqual([null, null, null]);
    expect(one.done).toEqual([false, false, true]);
    expect((await m.view(2)).needed).toEqual([null, null, true]);
    expect((await m.view(0)).needed).toEqual([false, true, true]);
    const watcher = await m.view(null);
    expect(watcher.roles).toEqual([null, null, null]);
    expect(watcher.needed).toEqual([null, null, null]);
    expect(watcher.mine).toBe(-1);
  });

  it('marks stations and then talks in turn', async () => {
    const m = await start({ talk: 'turns' });
    expect(await m.refused(['claim', 7], 1)).toMatch(/Pick a station/);
    expect(await m.refused(['claim', 0], 1)).toMatch(/you were given/);
    expect(await m.refused(['lay', 23], 1)).toMatch(/not time/);
    await markAll(m);
    expect((await m.view(2)).claims).toEqual([0, 1, 2]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['speak', { stance: { kind: 'trust', target: 1 } }])).toMatch(
      /another player/,
    );
    expect(await m.refused(['speak', 'hello'])).toMatch(/Say something/);
    await m.move(['speak', { stance: { kind: 'suspect', target: 0 } }]);
    const odds = beliefs(await m.view(2), 2);
    expect(odds[0]).toBeGreaterThan(odds[1]);
    expect(beliefs(await m.view(1), 1)).toEqual([1, 0, 0]);
    await m.move(['speak', {}]);
    await m.move(['speak', {}]);
    expect(m.state.phase).toBe('build');
    expect(m.turn).toEqual([1]);
    expect(m.state.stances[1]).toEqual({ kind: 'suspect', target: 0 });
  });

  it('lays track beside the line and lifts a dead end once', async () => {
    const m = await start();
    await markAll(m);
    expect(await m.refused(['lay', 99])).toMatch(/Pick a square/);
    expect(await m.refused(['lay', 22])).toMatch(/beside the line/);
    await layAll(m, [23, 22]);
    expect(m.state.track[23]).toBe(1);
    expect(m.state.left).toBe(3);
    expect(ends(m.state, m.state.plays)).toEqual([]);
    expect(await m.refused(['lift', 22])).toMatch(/dead end/);
    await m.move(['lay', 17]);
    await m.move(['lift', 17]);
    expect(m.state.left).toBe(3);
    expect(m.state.plays[3]).toEqual({ seat: 1, cell: 17, from: 0 });
    await layAll(m, [31]);
    await m.move(['lift', 31]);
    await m.move(['lay', 31]);
    await m.move(['lay', 38]);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['lift', 38])).toMatch(/already lifted/);
  });

  it('ends when the needed stations are reached or the track runs out', async () => {
    const won = await start();
    await markAll(won);
    await layAll(won, [23, 22, 25, 26]);
    expect(won.result?.winners).toEqual([1, 2]);
    expect(won.result?.label).toBe('The builders win');
    expect((await won.entries()).map((e) => e.seat)).toEqual([1, 2]);
    expect((await won.view(2)).roles).toEqual(['rival', 'builder', 'builder']);

    const lost = await start();
    await markAll(lost);
    await layAll(lost, [17, 10, 31, 38, 45]);
    expect(lost.result?.winners).toEqual([0]);
    expect(lost.result?.label).toBe('The rival wins');
  });

  it('lets computer players finish the line', async () => {
    const m = await start();
    await markAll(m);
    const n = netOf(m.state);
    expect(gap(n, reach(n), 21)).toBe(2);
    const [kind, cell] = (await m.bot(1, 'hard')) as ['lay', number];
    expect(kind).toBe('lay');
    expect([23, 25]).toContain(cell);
    await layAll(m, [23, 22, 25]);
    expect(await m.bot(1, 'hard')).toEqual(['lay', 26]);

    const full = await play(game, { seats: 4, seed: 'line' });
    await markAll(full);
    for (let i = 0; i < 6; i++) {
      const next = await full.bot();
      if (next![0] === 'lay') expect(spots(netOf(full.state))).toContain(next![1]);
      await full.move(next!);
    }
  });
});
