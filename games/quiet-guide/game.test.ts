import { describe, expect, it } from 'vitest';
import type { Settings, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { belief, odds } from './bot';
import { game } from './game';
import {
  BEACONS,
  COLD,
  FOUND,
  field,
  HOT,
  inLine,
  type Role,
  SEARCHES,
  type Search,
  type State,
  sense,
  WARM,
} from './rules';

// Corners of the map: A1, G1, A7, G7.
const SPOTS = [0, 6, 42, 48];
const ROLES: Role[] = ['guide', 'seeker', 'seeker', 'seeker'];
const start = (settings: Settings = {}) =>
  play(
    {
      ...game,
      setup: (ctx: any): State => ({
        ...game.setup(ctx),
        roles: ROLES,
        beacons: SPOTS,
        clues: [null, 0, 6, 13],
        first: 0,
      }),
    } as typeof game,
    { seats: 4, settings },
  );
type M = Awaited<ReturnType<typeof start>>;
const findAll = async (m: M) => {
  for (const cell of SPOTS) await m.move(['search', { cell }]);
};

describe('quiet guide', () => {
  it('hides four beacons apart and deals one clue to each seeker', async () => {
    for (const n of [4, 5, 6]) {
      const m = await play(game, { seats: n, seed: `deal${n}` });
      const { roles, beacons, clues } = m.state;
      expect(roles.filter((r) => r === 'guide')).toHaveLength(1);
      expect(beacons).toHaveLength(BEACONS);
      for (const a of beacons)
        for (const b of beacons) if (a !== b) expect(field.distance(a, b)).toBeGreaterThan(1);
      clues.forEach((c, i) => {
        if (roles[i] === 'guide') expect(c).toBeNull();
        else expect(beacons.some((b) => inLine(c!, b))).toBe(true);
      });
    }
  });

  it('keeps secrets on the server', async () => {
    const m = await start();
    expect(m.manifest.serverHosted).toBe(true);
    expect(m.manifest.shared).toBe(false);
    await m.move(['search', { cell: 0 }]);
    const seeker = await m.view(1);
    expect(seeker.roles).toEqual([null, 'seeker', null, null]);
    expect(seeker.beacons).toEqual([0]);
    expect(seeker.clues).toEqual([null, 0, null, null]);
    const guide = await m.view(0);
    expect(guide.beacons).toEqual(SPOTS);
    expect(guide.clues).toEqual([null, null, null, null]);
    const watcher = await m.view(null);
    expect(watcher.roles).toEqual([null, null, null, null]);
    expect(watcher.beacons).toEqual([0]);
  });

  it('answers by distance to the nearest hidden beacon', async () => {
    expect([0, 8, 16, 24].map((c) => sense(c, [0]))).toEqual([FOUND, HOT, WARM, COLD]);
    const m = await start();
    await m.move(['search', { cell: 1 }]);
    await m.move(['search', { cell: 0 }]);
    await m.move(['search', { cell: 7 }]);
    expect(m.state.searches.map((x) => x.reading)).toEqual([HOT, FOUND, COLD]);
    expect(m.turn).toEqual([3]);
  });

  it('refuses bad searches and a second hint', async () => {
    const m = await start();
    expect(await m.refused(['search', { cell: 49 }])).toMatch(/square/);
    expect(await m.refused(['search', null])).toMatch(/square/);
    expect(await m.refused(['search', { cell: 3, hint: 14 }])).toMatch(/row or column/);
    expect(await m.refused(['vote', 1])).toMatch(/not time/);
    await m.move(['search', { cell: 3, hint: 5 }]);
    expect(await m.refused(['search', { cell: 3 }])).toMatch(/searched/);
    for (const cell of [10, 11, 12]) await m.move(['search', { cell }]);
    expect(await m.refused(['search', { cell: 20, hint: 2 }])).toMatch(/already/);
    expect(m.state.hints).toEqual([{ seat: 0, line: 5, at: 0 }]);
  });

  it('ends with no winner once the beacons are out of reach', async () => {
    const m = await start();
    const misses = field.cells.filter((c) => !SPOTS.includes(c));
    for (let k = 0; k <= SEARCHES - BEACONS; k++) await m.move(['search', { cell: misses[k] }]);
    expect(m.result).toEqual({ winners: [], label: 'The beacons stayed hidden' });
    expect((await m.view(2)).beacons).toEqual(SPOTS);
  });

  it('lets everyone speak, then vote in secret', async () => {
    const m = await start();
    await findAll(m);
    expect(m.state.phase).toBe('talk');
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['speak', { stance: { kind: 'suspect', target: 0 } }])).toMatch(
      /another/,
    );
    await m.move(['speak', { stance: { kind: 'trust', target: 1 }, hint: 7 }]);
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
    expect(m.result).toEqual({ winners: [1, 2, 3], label: 'The seekers caught the guide' });
    expect((await m.view(null)).roles).toEqual(ROLES);
    expect((await m.entries()).map((e) => e.seat)).toEqual([1, 2, 3]);
  });

  it('lets the guide escape on a tie', async () => {
    const m = await start({ talk: 'aloud' });
    await findAll(m);
    expect(m.state.phase).toBe('vote');
    const votes = [1, 0, 0, 1];
    for (let i = 0; i < 4; i++) await m.move(['vote', votes[i]], i);
    expect(m.state.accused).toBeNull();
    expect(m.result).toEqual({ winners: [0], label: 'The guide slipped away' });
  });
});

describe('quiet guide bots', () => {
  it('narrow down where a beacon can be', () => {
    const seen: Search[] = [
      { seat: 0, cell: 16, reading: HOT },
      { seat: 1, cell: 18, reading: HOT },
    ];
    const p = belief(seen, [1]);
    expect(p[10]).toBeGreaterThan(p[24] * 1.5);
    expect(p[10]).toBeGreaterThan(p[8]);
    expect(p[16]).toBe(0);
  });

  it('suspect a player who finds beacons out of nowhere', async () => {
    const m = await start();
    for (const cell of [0, 24, 23, 25]) await m.move(['search', { cell }]);
    await m.move(['search', { cell: 48 }]);
    await m.move(['search', { cell: 6 }]);
    await m.move(['search', { cell: 42 }]);
    const o = odds(await m.view(2), 2, 'hard');
    expect(o[0]).toBeGreaterThan(o[3]);
    expect(o[2]).toBe(0);
  });

  it('share their clue', async () => {
    const m = await start();
    await m.move(['search', { cell: 24 }]);
    for (let k = 0; k < 5 && !m.result; k++) await m.move((await m.bot())!);
    expect(m.state.hints.find((h) => h.seat === 1)?.line).toBe(0);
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
