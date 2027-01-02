import { describe, expect, it } from 'vitest';
import { flood, type Settings, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { choose, suspicion } from './bot';
import { COASTS, game } from './game';
import { FIELDS, isleOf, mirror, SHORE } from './island';
import { type Assault, FORTS, type Role, type State, setup, tableFor, taken } from './rules';

/** The hand-drawn island these tests were written on. */
const CLASSIC = '.../..../...../..../...../....';
const { hex: isle, near: NEAR, home: HOME, wilds: WILDS, cutOff, targets } = isleOf(CLASSIC);

const ROLES: Role[] = ['raider', 'warden', 'warden', 'warden'];
const FORT = 16;
const { foothold, conquest } = tableFor(4);

const start = (settings: Settings = {}, more: Partial<State> = {}) =>
  play(
    {
      ...game,
      setup: (ctx: any): State => ({
        ...setup(ctx.seats, ctx.settings, ctx.random, CLASSIC),
        roles: ROLES,
        forts: isle.fill((c) => (c === FORT ? 1 : 0)),
        seen: [WILDS.slice(), [FORT, 17], [18], []],
        turn: 0,
        ...more,
      }),
    } as typeof game,
    { seats: 4, settings },
  );
type M = Awaited<ReturnType<typeof start>>;

const assault = async (m: M, cell: number, ally: number, lead = false, join = false) => {
  await m.move(['launch', { cell, ally, betray: lead }]);
  await m.move(['join', join], ally);
};

/** A war one assault from its end, with `held` fields taken. */
const late = (held: number) => {
  const land = isle.fill((c) => (HOME.includes(c) ? 1 : 0));
  for (const c of WILDS.slice().reverse().slice(0, held)) land[c] = 1;
  const past: Assault = { seat: 1, ally: 2, cell: 20, won: true, cut: [], betrayed: [] };
  return { land, assaults: Array<Assault>(11).fill(past), forts: isle.fill(0) };
};
const ballot = async (m: M, votes: number[]) => {
  for (const [i, t] of votes.entries()) await m.move(['vote', t], i);
};

describe('crooked front', () => {
  it('deals roles, forts, and scouting for each table', async () => {
    expect(WILDS).toHaveLength(21);
    for (const n of [4, 5, 6]) {
      const m = await play(game, { seats: n, seed: `deal${n}` });
      const { roles, forts, seen, coast } = m.state;
      const { hex, home, wilds } = isleOf(coast);
      expect(roles.filter((r) => r === 'raider')).toHaveLength(tableFor(n).raiders);
      expect(wilds.filter((c) => forts[c])).toHaveLength(FORTS);
      expect(flood(hex, home, (c) => !forts[c]).length).toBeGreaterThanOrEqual(14);
      roles.forEach((r, i) => {
        if (r === 'raider') expect(seen[i]).toHaveLength(21);
        else {
          expect(seen[i].filter((c) => forts[c])).toHaveLength(2);
          expect(seen[i].filter((c) => !forts[c])).toHaveLength(1);
        }
      });
    }
  });

  it('keeps islands of 25 fields with a shore along the south', () => {
    const many = COASTS.count('medium');
    expect(many).toBeGreaterThan(20);
    let necks = 0;
    for (let k = 0; k < many; k++) {
      const coast = COASTS.get('medium', k);
      const made = isleOf(coast);
      expect(made.hex.size).toBe(FIELDS);
      expect(made.wilds.every((c) => made.far[c] > 0)).toBe(true);
      const south = made.hex.row(FIELDS - 1);
      expect(made.hex.cells.filter((c) => made.hex.row(c) === south)).toEqual(made.home);
      expect(made.home).toHaveLength(SHORE);
      expect(Math.max(...made.neck)).toBeLessThanOrEqual(8);
      const across = made.hex.cells.map((c) => 2 * made.hex.col(c) + made.hex.row(c));
      expect(Math.max(...across) - Math.min(...across)).toBeLessThanOrEqual(10);
      if (made.neck.some((cut) => cut >= 2)) necks++;
      const other = isleOf(mirror(coast));
      expect(other.far.slice().sort()).toEqual(made.far.slice().sort());
      expect(other.neck.slice().sort()).toEqual(made.neck.slice().sort());
    }
    expect(necks).toBeGreaterThan(many / 3);
  });

  it('raises a different island from war to war', async () => {
    const coasts = new Set<string>();
    for (let k = 0; k < 8; k++) {
      const m = await play(game, { seats: 5, seed: `isle${k}` });
      const { coast, forts, land } = m.state;
      coasts.add(coast);
      const made = isleOf(coast);
      expect(taken(land)).toBe(0);
      expect(made.home.every((c) => land[c] === 1)).toBe(true);
      expect(made.wilds.some((c) => forts[c] && made.neck[c] >= 2)).toBe(false);
      expect((await m.view(null)).coast).toBe(coast);
    }
    expect(coasts.size).toBeGreaterThan(4);
  });

  it('keeps secrets hidden', async () => {
    const m = await start();
    expect(m.manifest.shared).toBe(false);
    await m.move(['launch', { cell: 17, ally: 1, betray: true }]);
    const during = await m.view(1);
    expect(during).not.toHaveProperty('plot');
    expect(during).not.toHaveProperty('seen');
    await m.move(['join', false]);
    const warden = await m.view(1);
    expect(warden.roles).toEqual([null, 'warden', null, null]);
    expect(warden.forts.filter((f) => f !== null)).toEqual([true, false]);
    expect(warden.assaults[0].betrayed).toEqual([]);
    expect((await m.view(0)).assaults[0].betrayed).toEqual([0]);
    const watcher = await m.view(null);
    expect(watcher.roles).toEqual([null, null, null, null]);
    expect(watcher.forts.every((f) => f === null)).toBe(true);
  });

  it('lets raiders know each other', async () => {
    const m = await play(game, { seats: 6, seed: 'pair' });
    const r = m.state.roles.indexOf('raider');
    expect((await m.view(r)).roles.filter((x) => x === 'raider')).toHaveLength(2);
  });

  it('takes a field only when both fight and no fort stands there', async () => {
    const m = await start();
    expect(await m.refused(['launch', { cell: 0, ally: 1 }])).toMatch(/border/);
    expect(await m.refused(['launch', null])).toMatch(/border/);
    expect(await m.refused(['launch', { cell: 17, ally: 0 }])).toMatch(/another player/);
    expect(await m.refused(['join', false])).toMatch(/No assault/);
    await assault(m, 17, 1, true);
    expect(taken(m.state.land)).toBe(0);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['launch', { cell: 17, ally: 2, betray: true }])).toMatch(/Wardens/);
    await assault(m, FORT, 2);
    await assault(m, FORT, 3);
    expect(taken(m.state.land)).toBe(0);
    await m.move(['launch', { cell: 17, ally: 1 }]);
    expect(await m.refused(['join', true])).toMatch(/Wardens/);
    expect(await m.refused(['join', 'yes'])).toMatch(/fight or betray/);
    await m.move(['join', false]);
    expect(m.state.land[17]).toBe(1);
    expect(m.state.assaults.map((a) => a.won)).toEqual([false, false, false, true]);
  });

  it('lets an ally betray', async () => {
    const m = await start({}, { turn: 1 });
    await assault(m, 18, 0, false, true);
    expect(m.state.assaults[0]).toMatchObject({ seat: 1, ally: 0, won: false, betrayed: [0] });
  });

  it('takes a fort by surrounding it', async () => {
    const around = NEAR[FORT].filter((c) => WILDS.includes(c));
    const last = around[around.length - 1];
    const land = isle.fill((c) => (HOME.includes(c) || (around.includes(c) && c !== last) ? 1 : 0));
    expect(cutOff(land, last)).toContain(FORT);
    const m = await start({}, { land, turn: 1 });
    await assault(m, last, 2);
    expect(m.state.land[FORT]).toBe(1);
    expect(m.state.assaults[0].cut).toContain(FORT);
  });

  it('ends at once when the wardens conquer the island', async () => {
    const m = await start({}, { ...late(conquest - 1), turn: 1 });
    await assault(m, targets(m.state.land)[0], 2);
    expect(m.state.tried).toBe(false);
    expect(m.result?.winners).toEqual([1, 2, 3]);
    expect((await m.view(null)).roles).toEqual(ROLES);
  });

  it('ends at once when a foothold is out of reach', async () => {
    const m = await start({}, late(foothold - 1));
    await assault(m, targets(m.state.land)[0], 1, true);
    expect(m.state.tried).toBe(false);
    expect(m.result?.winners).toEqual([0]);
  });

  it('holds a discussion and wins the war by catching the raider', async () => {
    const m = await start({}, late(foothold));
    await assault(m, targets(m.state.land)[0], 1, true);
    expect(m.state.phase).toBe('talk');
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['speak', { stance: { kind: 'suspect', target: 1 } }])).toMatch(
      /another/,
    );
    await m.move(['speak', { stance: { kind: 'suspect', target: 0 } }]);
    expect((await m.view(2)).acted).toEqual([false, true, false, false]);
    for (let k = 0; k < 3; k++) await m.move(['speak', {}]);
    expect(await m.refused(['vote', 2], 2)).toMatch(/someone else/);
    await m.move(['vote', 0], 1);
    expect((await m.view(2)).votes).toEqual([null, null, null, null]);
    expect((await m.view(2)).acted[1]).toBe(true);
    await m.move(['vote', 1], 0);
    await m.move(['vote', 0], 2);
    await m.move(['vote', 0], 3);
    expect(m.state.named).toEqual([0]);
    expect(taken(m.state.land)).toBe(foothold);
    expect(m.result?.winners).toEqual([1, 2, 3]);
    expect((await m.entries()).map((e) => e.seat)).toEqual([1, 2, 3]);
  });

  it('gives the raiders the win when the vote misses', async () => {
    const m = await start({ talk: 'aloud' }, late(conquest - 1));
    await assault(m, targets(m.state.land)[0], 1, true);
    expect(m.state.phase).toBe('vote');
    await ballot(m, [1, 2, 1, 1]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('unmasks two tied players and nobody in a wider tie', async () => {
    const two = await start({ talk: 'aloud' }, late(foothold + 2));
    await assault(two, targets(two.state.land)[0], 1, true);
    await ballot(two, [1, 0, 0, 1]);
    expect(two.state.named).toEqual([0, 1]);
    expect(two.state.winner).toBe('warden');
    const four = await start({ talk: 'aloud' }, late(foothold + 2));
    await assault(four, targets(four.state.land)[0], 1, true);
    await ballot(four, [1, 2, 3, 0]);
    expect(four.state.named).toEqual([]);
    expect(four.state.winner).toBe('raider');
  });
});

describe('crooked front bots', () => {
  it('suspect whoever failed on a field taken later', async () => {
    const m = await start();
    await assault(m, 19, 1, true);
    await assault(m, 19, 2);
    const odds = suspicion(await m.view(1), 'hard').odds;
    expect(suspicion(await m.view(2), 'hard').odds[0]).toBeGreaterThan(0.5);
    expect(odds[0]).toBeGreaterThan(0.8);
    expect(odds[1]).toBe(0);
  });

  it('steer clear of a fort they know', async () => {
    const m = await start({}, { turn: 1 });
    const v = await m.view(1);
    const random = {
      next: () => 0.5,
      int: (a: number) => a,
      die: () => 1,
      pick: <T>(l: readonly T[]) => l[0],
      shuffle: <T>(l: readonly T[]) => l.slice(),
    };
    const act = choose(v, 1, 'hard', random);
    expect(act[0]).toBe('launch');
    expect(act[0] === 'launch' && act[1].cell).not.toBe(FORT);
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
