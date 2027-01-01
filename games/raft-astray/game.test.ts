import { describe, expect, it } from 'vitest';
import type { Settings, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose, suspicion } from './bot';
import { braid, plainBraid, traffic } from './braid';
import { game } from './game';
import {
  chances,
  deckOf,
  discard,
  isMouth,
  makeRiver,
  pick,
  pilots,
  type River,
  type Role,
  SHORTEST,
  type State,
  setup,
  shortest,
  speak,
  steer,
  tableFor,
  turn,
  view,
} from './rules';

const seed = (n: number) => chance((n + 1).toString(16).padStart(64, '0'));

// 0 splits to 1 and 2. 1 leads home (3) or to 2. 2 leads to 3 or the cove (4).
const RIVER: River = {
  forks: [
    { row: 0, x: 50, down: [1, 2] },
    { row: 1, x: 30, down: [3, 2] },
    { row: 2, x: 60, down: [3, 4] },
    { row: 3, x: 22, down: [] },
    { row: 3, x: 78, down: [] },
  ],
  length: 3,
  home: 0,
  flow: [1, 1, 1, 0, 0],
};
const ROLES: Role[] = ['rafter', 'rafter', 'smuggler', 'rafter'];

const start = (settings: Settings = {}, more: Partial<State> = {}) =>
  play(
    {
      ...game,
      setup: (ctx: any): State => ({
        ...game.setup(ctx),
        roles: ROLES,
        river: RIVER,
        captain: 0,
        deck: deckOf()
          .filter((_, i) => i % 4 === 0)
          .concat(deckOf().slice(0, 9)),
        ...more,
      }),
    } as typeof game,
    { seats: 4, settings },
  );
type M = Awaited<ReturnType<typeof start>>;

/** Drops the first card and plays the given one of those left. */
const sail = async (m: M, who: number, drop: number, card: number) => {
  await m.move(['pick', who]);
  await m.move(['discard', drop]);
  await m.move(['steer', card]);
};

describe('braided rivers', () => {
  it('run downhill without crossing', () => {
    for (let k = 0; k < 30; k++) {
      const o = { length: 6 + (k % 3), shortest: 4, lean: (k % 5) / 2 - 1 };
      const b = k
        ? braid(seed(k), o, { shape: (x) => x, fallback: () => plainBraid(o) })
        : plainBraid(o);
      expect(b.forks.filter((f) => !f.down.length)).toHaveLength(2);
      expect(shortest(b)).toBeGreaterThanOrEqual(4);
      // Where each channel crosses each row, to check that none cross.
      const ways: { at: number[]; from: number; to: number }[] = [];
      b.forks.forEach((f) => {
        expect(f.down.length === 0 || (f.down.length === 2 && f.down[0] !== f.down[1])).toBe(true);
        f.down.forEach((d, side) => {
          const g = b.forks[d];
          expect(g.row).toBeGreaterThan(f.row);
          const at: number[] = [];
          for (const [x, row] of [[f.x, f.row], ...(f.via?.[side] ?? []), [g.x, g.row]])
            at[row] = x;
          ways.push({ at, from: f.row, to: g.row });
        });
      });
      for (const p of ways)
        for (const q of ways)
          for (let row = Math.max(p.from, q.from); row < Math.min(p.to, q.to); row++)
            expect(
              (p.at[row] - q.at[row]) * (p.at[row + 1] - q.at[row + 1]),
            ).toBeGreaterThanOrEqual(0);
      const seen = traffic(b, () => 0.5);
      expect(seen.every((x) => x > 0)).toBe(true);
      expect(seen.slice(-2).reduce((a, c) => a + c, 0)).toBeCloseTo(1);
    }
  });

  it('suit every table', () => {
    for (const n of [4, 5, 6, 7]) {
      const r = makeRiver(n, seed(n));
      expect(Math.abs(chances(r)[0] - tableFor(n).aim)).toBeLessThan(0.2);
      expect(r.flow).toHaveLength(r.forks.length);
      expect(makeRiver(n, seed(n))).toEqual(r);
      for (const x of [r, makeRiver(n, seed(n + 50))])
        expect(shortest(x)).toBeGreaterThanOrEqual(SHORTEST);
    }
  });
});

describe('raft astray', () => {
  it('deals roles for each table', async () => {
    for (const n of [4, 5, 6, 7]) {
      const m = await play(game, { seats: n, seed: `deal${n}` });
      const { roles } = m.state;
      const count = n === 4 ? 1 : 2;
      expect(roles.filter((r) => r === 'smuggler')).toHaveLength(count);
      const v = await m.view(roles.indexOf('smuggler'));
      expect(v.roles.filter(Boolean)).toHaveLength(count);
    }
  });

  it('keeps roles and cards hidden', async () => {
    const m = await start();
    expect(m.manifest.shared).toBe(false);
    await m.move(['pick', 1]);
    expect((await m.view(0)).hand).toEqual(['left', 'right', 'drift']);
    const other = await m.view(1);
    expect(other.hand).toEqual([]);
    expect(other).not.toHaveProperty('deck');
    expect(other).not.toHaveProperty('drawn');
    expect(other.roles).toEqual([null, 'rafter', null, null]);
    await m.move(['discard', 2]);
    expect((await m.view(1)).hand).toEqual(['left', 'right']);
    expect((await m.view(2)).hand).toEqual([]);
    await m.move(['steer', 0]);
    expect((await m.view(0)).legs[0].drawn).toHaveLength(3);
    expect((await m.view(1)).legs[0]).toMatchObject({ drawn: null, passed: ['left', 'right'] });
    expect((await m.view(2)).legs[0]).toMatchObject({ card: 'left', drawn: null, passed: null });
    expect((await m.view(null)).roles).toEqual([null, null, null, null]);
  });

  it('refuses moves out of turn or out of range', async () => {
    const m = await start();
    expect(await m.refused(['pick', 0])).toMatch(/another player/);
    expect(await m.refused(['pick', 9])).toMatch(/another player/);
    expect(await m.refused(['discard', 0])).toMatch(/no cards/);
    await m.move(['pick', 1]);
    expect(await m.refused(['pick', 2])).toMatch(/already chosen/);
    expect(await m.refused(['discard', 3])).toMatch(/one of your cards/);
    expect(await m.refused(['steer', 0])).toMatch(/Nobody/);
    await m.move(['discard', 0]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['steer', 'x'])).toMatch(/one of your cards/);
  });

  it('drifts with the strong current and hears both players after a bad turn', async () => {
    const m = await start();
    await sail(m, 2, 1, 1);
    expect(m.state.at).toBe(2);
    expect(m.state.phase).toBe('talk');
    expect(m.turn).toEqual([2]);
    expect(await m.refused(['speak', { card: 'up' }])).toMatch(/no such card/);
    await m.move(['speak', { card: 'right' }]);
    expect((await m.view(1)).speaker).toBe(0);
    await m.move(['speak', { card: 'left' }]);
    expect(m.state.legs[0]).toMatchObject({ pilotSaid: 'right', captainSaid: 'left' });
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['pick', 2])).toMatch(/resting/);
  });

  it('rests both of the last pair at larger tables', () => {
    const legs = [{ captain: 0, pilot: 2 }] as State['legs'];
    expect(pilots({ seats: 4, captain: 1, legs })).toEqual([0, 3]);
    expect(pilots({ seats: 5, captain: 1, legs })).toEqual([3, 4]);
  });

  it('skips talk when players talk out loud and reshuffles an empty deck', async () => {
    const m = await start({ talk: 'aloud' }, { deck: [] });
    await m.move(['pick', 1]);
    expect(m.state.stock).toBe(9);
    const n = await start({ talk: 'aloud' });
    await sail(n, 1, 0, 0);
    expect(n.state.phase).toBe('pick');
  });

  it('ends when the raft lands', async () => {
    const home = await start({}, { at: 2 });
    await sail(home, 1, 2, 0);
    expect(isMouth(RIVER, home.state.at)).toBe(true);
    expect(home.result?.winners).toEqual([0, 1, 3]);
    expect((await home.view(null)).roles).toEqual(ROLES);
    expect((await home.entries()).map((e) => e.seat)).toEqual([0, 1, 3]);
    const cove = await start({}, { at: 2 });
    await sail(cove, 2, 2, 1);
    expect(cove.result?.winners).toEqual([2]);
  });
});

describe('raft astray bots', () => {
  it('suspect a pilot who threw away the way home', async () => {
    const m = await start();
    await sail(m, 2, 1, 1);
    const odds = suspicion(await m.view(0), 'hard').odds;
    expect(odds[2]).toBeGreaterThan(0.8);
    expect(odds[0]).toBe(0);
  });

  it('steer for their own side at the last fork', async () => {
    for (const [who, card] of [
      [1, 0],
      [2, 1],
    ]) {
      const m = await start({}, { at: 2 });
      await m.move(['pick', who]);
      await m.move(['discard', 2]);
      expect(choose(await m.view(who), who, 'hard', seed(1))).toEqual(['steer', card]);
    }
  });

  it('give both sides a fair chance', () => {
    let wins = 0;
    for (let g = 0; g < 40; g++) {
      const r = seed(g * 7);
      const s = setup(4 + (g % 4), {}, r);
      while (s.phase !== 'over') {
        const seat = turn(s)[0];
        const act = choose(view(s, seat), seat, 'medium', r);
        if (act[0] === 'pick') pick(s, act[1], r);
        else if (act[0] === 'discard') discard(s, act[1]);
        else if (act[0] === 'steer') steer(s, act[1]);
        else speak(s, seat, act[1]);
      }
      if (s.winner === 'rafter') wins++;
    }
    expect(wins).toBeGreaterThan(12);
    expect(wins).toBeLessThan(33);
  });

  it.each([
    [4, 'easy'],
    [5, 'medium'],
    [7, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 60);
    expect(m.result).not.toBeNull();
  });
});
