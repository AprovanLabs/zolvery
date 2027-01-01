import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  advance,
  type Field,
  forecast,
  g,
  HILL,
  HOLD,
  HOMES,
  isLate,
  makeMap,
  type Order,
  route,
  sees,
  startOf,
  WOODS,
} from './rules';

const at = (r: number, c: number) => g.at(r, c);
const FLAGS = [at(3, 1), at(3, 3), at(3, 5)];
const go = (piece: number, to: number): Order => ({ piece, to });
// Pieces parked out of the way.
const PARKED = [at(6, 0), at(6, 1), at(6, 5), at(6, 6), at(0, 0), at(0, 1), at(0, 5), at(0, 6)];

function field(spots: Record<number, number>, more: Partial<Field> = {}): Field {
  const pos = PARKED.map((i, p) => spots[p] ?? i);
  return {
    flags: FLAGS,
    at: pos,
    goal: pos.map(() => -1),
    late: pos.map(() => -1),
    streak: [0, 0],
    round: 0,
    ...more,
  };
}

async function setup(spots: Record<number, number> = {}, more = {}) {
  const m = await play(game);
  Object.assign(m.state, field(spots), { map: g.fill(0) }, more);
  return m;
}
type M = Awaited<ReturnType<typeof setup>>;
async function round(m: M, a: Order = HOLD, b: Order = HOLD) {
  await m.move(['order', a], 0);
  await m.move(['order', b], 1);
}

describe('late orders', () => {
  it('lays out a fair map with a ridge for each side', async () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const { state, turn } = await play(game, { seed });
      expect(turn).toEqual([0, 1]);
      expect(state.map.filter((k) => k === HILL)).toHaveLength(4);
      expect(state.map.filter((k) => k === WOODS).length).toBeGreaterThan(0);
      expect([...state.map].reverse()).toEqual(state.map);
      for (const i of [...state.flags, ...HOMES]) expect(state.map[i]).toBe(0);
      for (let p = 0; p < 8; p++) expect(isLate(state.at, p)).toBe(false);
    }
  });

  it('varies the map and mirrors the flags', () => {
    const random = chance('ab'.repeat(32));
    const maps = new Set<string>();
    const flanks = new Set<number>();
    for (let k = 0; k < 100; k++) {
      const { map, flags } = makeMap(random);
      expect(flags).toHaveLength(3);
      expect(flags[1]).toBe(at(3, 3));
      expect(flags[0] + flags[2]).toBe(g.size - 1);
      expect([...map].reverse()).toEqual(map);
      for (const i of [...flags, ...HOMES]) expect(map[i]).toBe(0);
      maps.add(map.join(''));
      flanks.add(flags[0]);
    }
    expect(maps.size).toBeGreaterThan(80);
    expect(flanks.size).toBeGreaterThan(2);
  });

  it('waits for both orders and keeps them secret', async () => {
    const m = await play(game);
    await m.move(['order', go(1, FLAGS[0])], 0);
    expect(m.turn).toEqual([1]);
    expect(m.state.at).toEqual(HOMES);
    expect((await m.view(0)).order).toEqual(go(1, FLAGS[0]));
    expect((await m.view(1)).order).toBeNull();
    expect((await m.view(null)).order).toBeNull();
    await m.refused(['order', HOLD], 0);
    await m.move(['order', HOLD], 1);
    expect(m.state.round).toBe(1);
    expect(m.state.at[1]).toBe(at(5, 1));
    expect((await m.view(1)).goal[1]).toBe(-1);
  });

  it('refuses orders that make no sense', async () => {
    const m = await play(game);
    expect(await m.refused(['order', null])).toMatch(/piece/);
    expect(await m.refused(['order', go(4, 0)])).toMatch(/pieces/);
    expect(await m.refused(['order', go(1, 49)])).toMatch(/square/);
  });

  it('walks one square a round until arrival', () => {
    const f = field({ 1: at(6, 2) });
    advance(f, [go(1, at(4, 2)), null]);
    expect(f.at[1]).toBe(at(5, 2));
    advance(f, [null, null]);
    expect(f.at[1]).toBe(at(4, 2));
    expect(f.goal[1]).toBe(-1);
    expect(route(at(6, 0), at(4, 1))).toEqual([at(6, 0), at(5, 0), at(4, 0), at(4, 1)]);
  });

  it('delays orders to companies far from the commander', () => {
    const f = field({ 1: at(5, 1) });
    expect(isLate(f.at, 1)).toBe(false);
    f.at[1] = at(4, 2);
    expect(isLate(f.at, 1)).toBe(true);
    advance(f, [go(1, at(3, 2)), null]);
    expect(f.at[1]).toBe(at(4, 2));
    expect(f.late[1]).toBe(at(3, 2));
    advance(f, [null, null]);
    expect(f.at[1]).toBe(at(3, 2));
  });

  it('keeps the old order running while a late one travels', () => {
    const f = field({ 1: at(5, 3) });
    f.goal[1] = at(1, 3);
    expect(startOf(f, 1)).toBe(at(4, 3));
    advance(f, [go(1, at(4, 3)), null]);
    expect(f.at[1]).toBe(at(4, 3));
    advance(f, [null, null]);
    expect(f.at[1]).toBe(at(4, 3));
    expect(f.goal[1]).toBe(-1);
  });

  it('steps around friends', () => {
    const f = field({ 0: at(6, 3), 1: at(5, 3) });
    advance(f, [go(0, at(4, 4)), null]);
    expect(f.at[0]).toBe(at(6, 4));
    const h = field({ 0: at(6, 3), 1: at(5, 3) });
    advance(h, [go(0, at(4, 3)), null]);
    expect(h.at[0]).toBe(at(6, 3));
    expect(h.goal[0]).toBe(at(4, 3));
  });

  it('forecasts routes around friends', async () => {
    const m = await setup({ 0: at(6, 3), 1: at(5, 3) });
    const v = await m.view(0);
    const around = forecast(v, go(0, at(4, 4)));
    expect(around.routes[0]).toEqual([at(6, 3), at(6, 4), at(5, 4), at(4, 4)]);
    expect(around.rounds[0]).toBe(3);
    expect(forecast(v, go(0, at(4, 3))).stuck[0]).toBe(at(4, 3));
  });

  it('sees one step, two from a hill, and never into woods', () => {
    const map = g.fill(0);
    const pos = field({ 1: at(4, 3) }).at;
    expect(sees(map, pos, 0, at(3, 3))).toBe(true);
    expect(sees(map, pos, 0, at(3, 4))).toBe(true);
    expect(sees(map, pos, 0, at(2, 3))).toBe(false);
    map[at(4, 3)] = HILL;
    expect(sees(map, pos, 0, at(2, 3))).toBe(true);
    map[at(3, 3)] = WOODS;
    expect(sees(map, pos, 0, at(3, 3))).toBe(false);
  });

  it('hides pieces out of sight and remembers where they were', async () => {
    const m = await setup({ 1: at(4, 3), 5: at(2, 3) });
    expect((await m.view(0)).at.slice(4)).toEqual([-1, -1, -1, -1]);
    await round(m, HOLD, go(1, at(3, 3)));
    await round(m);
    let v = await m.view(0);
    expect(v.at[5]).toBe(FLAGS[1]);
    expect(v.held).toEqual([-1, 1, -1]);
    expect(v.frames).toBeNull();
    const watcher = await m.view(null);
    expect(watcher.at.every((i) => i < 0)).toBe(true);
    expect(watcher.held).toEqual([-1, 1, -1]);
    await round(m, HOLD, go(1, at(2, 3)));
    await round(m);
    v = await m.view(0);
    expect(v.at[5]).toBe(-1);
    expect(v.seen[5]).toBe(FLAGS[1]);
    expect(v.when[5]).toBe(3);
    expect(v.seen[1]).toBe(-1);
  });

  it('sends the outnumbered side home', () => {
    const f = field({ 0: at(5, 3), 1: at(4, 3), 2: at(3, 2), 5: at(3, 3) });
    const { clashes, beaten } = advance(f, [go(1, at(3, 3)), null]);
    expect(clashes).toEqual([{ at: at(3, 3), power: [2, 1], won: 0 }]);
    expect(beaten).toEqual([5]);
    expect(f.at[1]).toBe(at(3, 3));
    expect(f.at[5]).toBe(at(0, 3));
  });

  it('steps both sides back on a tie', () => {
    const f = field({ 0: at(5, 3), 1: at(4, 3), 5: at(3, 3) });
    const { clashes } = advance(f, [go(1, at(3, 3)), null]);
    expect(clashes[0].won).toBe(-1);
    expect(f.at[1]).toBe(at(4, 3));
    expect(f.goal[1]).toBe(-1);
    expect(f.at[5]).toBe(at(2, 3));

    const h = field({ 1: at(4, 3), 5: at(3, 3) });
    h.goal[1] = at(3, 3);
    h.goal[5] = at(4, 3);
    expect(advance(h, [null, null]).clashes).toHaveLength(1);
    expect([h.at[1], h.at[5]]).toEqual([at(4, 3), at(3, 3)]);
  });

  it('wins after holding two flags for two rounds and reveals the map', async () => {
    const m = await setup({ 1: FLAGS[0], 2: FLAGS[1] });
    await round(m);
    expect(m.result).toBeNull();
    await round(m);
    expect(m.result).toEqual({ winners: [0], label: 'Held two flags for two rounds' });
    for (const seat of [0, 1, null]) {
      const v = await m.view(seat);
      expect(v.at).toEqual(m.state.at);
      expect(v.frames).toHaveLength(3);
    }
  });

  it('starts the count over when a flag is lost', async () => {
    const m = await setup({ 1: FLAGS[0], 2: FLAGS[1] }, { streak: [1, 0] });
    m.state.goal[2] = at(4, 3);
    await round(m);
    expect(m.state.streak).toEqual([0, 0]);
    expect(m.result).toBeNull();
  });

  it('counts flags after round 12', async () => {
    const m = await setup({ 5: FLAGS[0] }, { round: 11 });
    await round(m);
    expect(m.result).toEqual({ winners: [1], label: 'More flags after 12 rounds, 1 to 0' });
    const d = await setup({ 1: FLAGS[0], 5: FLAGS[2] }, { round: 11 });
    await round(d);
    expect(d.result?.winners).toEqual([]);
  });

  it('has bots that go for the flags', async () => {
    for (const level of ['medium', 'hard'] as const) {
      const m = await play(game, { seed: 'bot' });
      while (!m.result) {
        await m.move(['order', HOLD], 0);
        await m.move((await m.bot(1, level))!, 1);
      }
      expect(m.result?.winners).toEqual([1]);
    }
  });
});
