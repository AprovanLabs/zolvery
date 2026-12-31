import { describe, expect, it } from 'vitest';
import type { Settings, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { belief, odds } from './bot';
import { game } from './game';
import {
  BEACONS,
  BONUS,
  CHECK,
  FAR,
  FOUND,
  field,
  MID,
  NEAR,
  type Role,
  SEARCHES,
  type Search,
  type State,
  sense,
  setup,
  type View,
  view,
} from './rules';

// Corners of the map: A1, G1, A7, G7.
const SPOTS = [0, 6, 42, 48];
const ROLES: Role[] = ['jammer', 'seeker', 'seeker', 'seeker'];
const MISSED = field.cells.filter((c) => !SPOTS.includes(c));
const start = (settings: Settings = {}) =>
  play(
    {
      ...game,
      setup: (ctx: any): State => ({ ...game.setup(ctx), roles: ROLES, beacons: SPOTS, first: 0 }),
    } as typeof game,
    { seats: 4, settings },
  );
type M = Awaited<ReturnType<typeof start>>;
const miss = async (m: M, count: number) => {
  for (let k = 0; k < count; k++)
    await m.move(['search', { cell: MISSED[m.state.searches.length] }]);
};
const ballot = async (m: M, votes: number[]) => {
  for (const [i, t] of votes.entries()) await m.move(['vote', t], i);
};

describe('crossed beacons', () => {
  it('hides four beacons apart and deals one jammer', async () => {
    for (const n of [4, 5, 6]) {
      const m = await play(game, { seats: n, seed: `deal${n}` });
      const { roles, beacons } = m.state;
      expect(roles.filter((r) => r === 'jammer')).toHaveLength(1);
      expect(beacons).toHaveLength(BEACONS);
      for (const a of beacons)
        for (const b of beacons) if (a !== b) expect(field.distance(a, b)).toBeGreaterThan(1);
    }
  });

  it('keeps secrets on the server', async () => {
    const m = await start();
    expect(m.manifest.serverHosted).toBe(true);
    expect(m.manifest.shared).toBe(false);
    await m.move(['search', { cell: 1, fake: FAR }]);
    await m.move(['search', { cell: 0 }]);
    const seeker = await m.view(1);
    expect(seeker.roles).toEqual([null, 'seeker', null, null]);
    expect(seeker.beacons).toEqual([0]);
    expect(seeker.searches[0]).toEqual({ seat: 0, cell: 1, reading: FAR });
    expect((await m.view(0)).beacons).toEqual(SPOTS);
    const watcher = await m.view(null);
    expect(watcher.roles).toEqual([null, null, null, null]);
    expect(watcher.beacons).toEqual([0]);
  });

  it('answers by distance to the nearest hidden beacon', async () => {
    expect([0, 8, 16, 24].map((c) => sense(c, [0]))).toEqual([FOUND, NEAR, MID, FAR]);
    const m = await start();
    await m.move(['search', { cell: 1 }]);
    await m.move(['search', { cell: 0 }]);
    await m.move(['search', { cell: 7 }]);
    expect(m.state.searches.map((x) => x.reading)).toEqual([NEAR, FOUND, FAR]);
    expect(m.turn).toEqual([3]);
  });

  it('lets only the jammer fake a miss', async () => {
    const m = await start();
    expect(await m.refused(['search', { cell: 49 }])).toMatch(/square/);
    expect(await m.refused(['search', null])).toMatch(/square/);
    expect(await m.refused(['search', { cell: 3, fake: 0 }])).toMatch(/1, 2, or 3/);
    expect(await m.refused(['vote', 1])).toMatch(/not time/);
    await m.move(['search', { cell: 24, fake: NEAR }]);
    expect(m.state.searches[0].reading).toBe(NEAR);
    expect(await m.refused(['search', { cell: 24 }])).toMatch(/searched/);
    expect(await m.refused(['search', { cell: 23, fake: NEAR }])).toMatch(/Only the jammer/);
    for (const cell of [10, 11, 12]) await m.move(['search', { cell }]);
    await m.move(['search', { cell: 6, fake: FAR }]);
    expect(m.state.searches[4].reading).toBe(FOUND);
  });

  it('gives the seekers the win when every beacon is found', async () => {
    const m = await start();
    for (const cell of SPOTS) await m.move(['search', { cell }]);
    expect(m.result).toEqual({ winners: [1, 2, 3], label: 'The seekers found every beacon' });
    expect((await m.view(null)).roles).toEqual(ROLES);
    expect((await m.entries()).map((e) => e.seat)).toEqual([1, 2, 3]);
  });

  it('rewards catching the jammer and fixes false readings', async () => {
    const m = await start();
    await m.move(['search', { cell: 1, fake: FAR }]);
    await miss(m, CHECK - 1);
    expect(m.state.phase).toBe('talk');
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['speak', { stance: { kind: 'suspect', target: 0 } }])).toMatch(
      /another/,
    );
    await m.move(['speak', { stance: { kind: 'trust', target: 1 } }]);
    await m.move(['speak', { stance: { kind: 'suspect', target: 0 } }]);
    await m.move(['speak', {}]);
    await m.move(['speak', {}]);
    expect(m.turn).toEqual([0, 1, 2, 3]);
    expect(await m.refused(['vote', 2], 2)).toMatch(/another/);
    await m.move(['vote', 0], 1);
    expect((await m.view(2)).ballots).toEqual([]);
    expect((await m.view(2)).done[1]).toBe(true);
    await m.move(['vote', 0], 2);
    await m.move(['vote', 1], 0);
    await m.move(['vote', 0], 3);
    expect(m.state.phase).toBe('search');
    expect(m.state.budget).toBe(SEARCHES + BONUS);
    const seen = await m.view(2);
    expect(seen.roles).toEqual(['jammer', null, 'seeker', null]);
    expect(seen.searches[0]).toEqual({ seat: 0, cell: 1, reading: NEAR, was: FAR });
    expect(seen.beacons).toEqual([]);
    expect(await m.refused(['search', { cell: 30, fake: NEAR }])).toMatch(/caught/);
  });

  it('gives the jammer the win once the beacons are out of reach', async () => {
    const m = await start({ talk: 'aloud' });
    await miss(m, CHECK);
    expect(m.state.phase).toBe('vote');
    await ballot(m, [1, 0, 0, 1]);
    expect(m.state.accused).toBeNull();
    expect(m.state.budget).toBe(SEARCHES);
    await m.move(['search', { cell: MISSED[CHECK], fake: FAR }]);
    await miss(m, SEARCHES - BEACONS - CHECK);
    expect(m.result).toEqual({ winners: [0], label: 'The jammer kept the beacons hidden' });
    expect((await m.view(2)).beacons).toEqual(SPOTS);
  });

  it('clears a wrongly accused seeker', async () => {
    const m = await start({ talk: 'aloud' });
    await miss(m, CHECK);
    await ballot(m, [2, 2, 1, 2]);
    expect((await m.view(1)).roles).toEqual([null, 'seeker', 'seeker', null]);
    expect(m.state.budget).toBe(SEARCHES);
    const o = odds(await m.view(1), 1);
    expect(o[2]).toBe(0);
  });
});

describe('crossed beacons bots', () => {
  const seen = (searches: Search[], me: number): View => {
    const random = {
      int: () => 0,
      shuffle: <T>(a: T[]) => a,
    } as any;
    return view({ ...setup(4, {}, random), roles: ROLES, beacons: SPOTS, searches }, me);
  };

  it('narrow down where a beacon can be', () => {
    const p = belief(
      seen(
        [
          { seat: 2, cell: 16, reading: NEAR },
          { seat: 3, cell: 18, reading: NEAR },
        ],
        1,
      ),
      1,
    );
    expect(p[10]).toBeGreaterThan(p[38] * 1.5);
    expect(p[10]).toBeGreaterThan(p[8]);
    expect(p[16]).toBe(0);
  });

  it('suspect a reading that a later find contradicts', () => {
    const o = odds(
      seen(
        [
          { seat: 0, cell: 1, reading: FAR },
          { seat: 1, cell: 0, reading: FOUND },
          { seat: 2, cell: 24, reading: FAR },
          { seat: 3, cell: 40, reading: NEAR },
        ],
        2,
      ),
      2,
      'hard',
    );
    expect(o[0]).toBeGreaterThan(0.8);
    expect(o[2]).toBe(0);
  });

  it.each([
    [4, 'easy'],
    [5, 'medium'],
    [6, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 60);
    expect(m.result).not.toBeNull();
  });
});
