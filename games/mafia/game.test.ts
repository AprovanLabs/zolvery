import { describe, expect, it } from 'vitest';
import type { Settings, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { odds } from './bot';
import { game } from './game';
import { LAST_DAY, mafiaFor, type Role, verdict } from './rules';

// 0 Mafia, 1 Mafia, 2 Detective, 3 Doctor, 4-6 Town.
const ROLES: Role[] = ['mafia', 'mafia', 'detective', 'doctor', 'town', 'town', 'town'];
const fixed = {
  ...game,
  setup: (ctx: any) => ({ ...game.setup(ctx), roles: ROLES.slice(0, ctx.seats), first: 0 }),
};
const start = (settings: Settings = {}) => play(fixed as typeof game, { seats: 7, settings });
type M = Awaited<ReturnType<typeof start>>;

/** Plays a night. Anyone not named picks a harmless default. */
async function night(m: M, picks: Record<number, number>) {
  for (const i of [...m.turn]) {
    const role = m.state.roles[i];
    const alive = m.state.roles.map((_, k) => k).filter((k) => !m.state.out[k] && k !== i);
    const prev = m.state.deeds[i][m.state.deeds[i].length - 1]?.target;
    const fallback =
      role === 'mafia'
        ? alive.filter((k) => m.state.roles[k] !== 'mafia').pop()!
        : role === 'doctor'
          ? prev === i
            ? alive[0]
            : i
          : alive[0];
    await m.move(['act', picks[i] ?? fallback], i);
  }
}
async function quiet(m: M) {
  while (m.state.phase === 'talk' && !m.result) await m.move(['speak', {}]);
}
async function voteOut(m: M, target: number | null) {
  for (const i of [...m.turn]) await m.move(['vote', i === target ? null : target], i);
}

describe('mafia', () => {
  it('deals roles by table size', async () => {
    for (const n of [5, 7, 10]) {
      const m = await play(game, { seats: n });
      const count = (r: Role) => m.state.roles.filter((x) => x === r).length;
      expect(count('mafia')).toBe(mafiaFor(n));
      expect(count('detective')).toBe(1);
      expect(count('doctor')).toBe(1);
      expect(m.turn).toHaveLength(n);
    }
    expect(mafiaFor(5)).toBe(1);
    expect(mafiaFor(7)).toBe(2);
    expect(mafiaFor(10)).toBe(3);
  });

  it('hides roles', async () => {
    const m = await start();
    expect(m.manifest.shared).toBe(false);
    expect(m.manifest.serverHosted).toBe(true);
    await m.move(['act', 4], 0);
    await m.move(['act', 1], 2);
    const town = await m.view(4);
    expect(town.seats.map((s) => s.role)).toEqual([null, null, null, null, 'town', null, null]);
    expect(town.picks).toEqual([]);
    expect(town.seats[0].done).toBe(true);
    const watcher = await m.view(null);
    expect(watcher.seats.every((s) => s.role === null)).toBe(true);
    expect(watcher.deeds).toEqual([]);
    const mate = await m.view(1);
    expect(mate.seats[0].role).toBe('mafia');
    expect(mate.seats[2].role).toBe(null);
    expect(mate.picks).toEqual([{ seat: 0, target: 4 }]);
  });

  it('resolves the night', async () => {
    const m = await start();
    expect(await m.refused(['act', 1], 0)).toMatch(/can't pick/);
    expect(await m.refused(['act', 4], 4)).toMatch(/can't pick/);
    expect(await m.refused(['act', 9], 4)).toMatch(/Pick a player/);
    expect(await m.refused(['vote', 1], 4)).toMatch(/not time/);
    await night(m, { 0: 5, 1: 5, 2: 1, 3: 4 });
    expect(m.state.victim).toBe(5);
    expect(m.state.phase).toBe('talk');
    expect((await m.view(2)).deeds).toEqual([{ day: 1, target: 1, hit: true }]);
    expect((await m.view(4)).seats[5].role).toBe('town');
    expect((await m.view(4)).seats[1].role).toBe(null);
  });

  it('lets the Doctor save, but not the same player twice running', async () => {
    const m = await start();
    await night(m, { 0: 5, 1: 5, 3: 5 });
    expect(m.state.victim).toBe(null);
    expect(m.state.deeds[3][0].hit).toBe(true);
    await quiet(m);
    await voteOut(m, null);
    expect(m.state.day).toBe(2);
    expect(await m.refused(['act', 5], 3)).toMatch(/can't pick/);
  });

  it('breaks a split Mafia vote with the latest pick', async () => {
    const m = await start();
    await m.move(['act', 4], 0);
    await m.move(['act', 5], 1);
    await night(m, {});
    expect(m.state.victim).toBe(5);
  });

  it('keeps a quiet first night and hidden roles when asked', async () => {
    const m = await start({ opening: 'quiet', reveal: false, talk: 'aloud' });
    await night(m, {});
    expect(m.state.victim).toBe(null);
    expect(m.state.phase).toBe('vote');
    await voteOut(m, 4);
    expect((await m.view(5)).seats[4].role).toBe(null);
  });

  it('takes statements in turn', async () => {
    const m = await start();
    await night(m, { 0: 6, 1: 6 });
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['speak', {}], 1)).toMatch(/turn/);
    expect(await m.refused(['speak', { claim: 'mafia' }])).toMatch(/no such role/);
    expect(await m.refused(['speak', { stance: { kind: 'suspect', target: 6 } }])).toMatch(
      /still in/,
    );
    expect(await m.refused(['speak', { reports: [{ kind: 'mafia', target: 4 }] }])).toMatch(
      /Detective/,
    );
    expect(
      await m.refused([
        'speak',
        {
          claim: 'detective',
          reports: [
            { kind: 'mafia', target: 4 },
            { kind: 'clear', target: 5 },
          ],
        },
      ]),
    ).toMatch(/one player a night/);
    expect(await m.refused(['speak', 'hello'])).toMatch(/Say something/);
    await m.move([
      'speak',
      {
        claim: 'detective',
        stance: { kind: 'suspect', target: 4 },
        reports: [{ kind: 'mafia', target: 4 }],
      },
    ]);
    const seen = await m.view(5);
    expect(seen.seats[0].claim).toBe('detective');
    expect(seen.seats[0].stance).toEqual({ kind: 'suspect', target: 4 });
    expect(seen.reports).toEqual([{ by: 0, day: 1, kind: 'mafia', target: 4 }]);
    expect(seen.speaker).toBe(1);
    await quiet(m);
    await voteOut(m, null);
    await night(m, { 0: 5, 1: 5 });
    expect(m.turn).toEqual([1]);
    await m.move(['speak', {}]);
    for (let k = 0; k < 3; k++) await m.move(['speak', {}]);
    await m.move(['speak', { claim: 'town' }], 0);
    expect(m.state.shifted[0]).toBe(true);
  });

  it('counts votes', async () => {
    expect(verdict([1, 1, 2])).toBe(1);
    expect(verdict([1, 2])).toBe(null);
    expect(verdict([1, 1, null, null])).toBe(null);
    expect(verdict([1, 1, 2, 2, 3])).toBe(null);
    expect(verdict([null, null])).toBe(null);
    const m = await start({ talk: 'aloud' });
    await night(m, {});
    expect(await m.refused(['vote', 2], 2)).toMatch(/another player/);
    await m.move(['vote', 0], 2);
    expect((await m.view(3)).picks).toEqual([]);
    expect((await m.view(2)).picks).toEqual([{ seat: 2, target: 0 }]);
  });

  it('gives the win to the whole town', async () => {
    const m = await start({ talk: 'aloud' });
    await night(m, { 0: 6, 1: 6 });
    await voteOut(m, 0);
    expect(m.result).toBe(null);
    await night(m, { 1: 5 });
    await voteOut(m, 1);
    expect(m.result).toEqual({ winners: [2, 3, 4, 5, 6], label: 'The town wins' });
    expect((await m.view(null)).seats.map((s) => s.role)).toEqual(ROLES);
  });

  it('gives the win to the Mafia at even numbers', async () => {
    const m = await start({ talk: 'aloud' });
    await night(m, { 0: 6, 1: 6 });
    await voteOut(m, 5);
    await night(m, { 0: 4, 1: 4 });
    expect(m.result).toEqual({ winners: [0, 1], label: 'The Mafia win' });
    expect((await m.entries()).map((e) => e.seat)).toEqual([0, 1]);
    expect(m.manifest.boards[0].only).toEqual(['online']);
  });

  it('ends in a draw after the last day', async () => {
    const m = await start({ talk: 'aloud' });
    for (let d = 1; d <= LAST_DAY; d++) {
      const t = d % 2 ? 5 : 6;
      await night(m, { 0: t, 1: t, 3: t });
      await voteOut(m, null);
    }
    expect(m.result).toEqual({ winners: [], label: 'Nobody won' });
  });
});

describe('mafia bots', () => {
  it('follow a Detective who names the Mafia', async () => {
    const m = await start();
    await night(m, { 0: 6, 1: 6, 2: 1 });
    await m.move(['speak', {}]);
    await m.move(['speak', {}]);
    await m.move(['speak', { claim: 'detective', reports: [{ kind: 'mafia', target: 1 }] }]);
    const p = odds(await m.view(4), 4);
    expect(p[1]).toBeGreaterThan(0.5);
    expect(p[4]).toBe(0);
    await quiet(m);
    expect(await m.bot(4, 'hard')).toEqual(['vote', 1]);
  });

  it('join a partner at night', async () => {
    const m = await start();
    await m.move(['act', 5], 0);
    expect(await m.bot(1)).toEqual(['act', 5]);
  });

  it('come forward as the Detective', async () => {
    const m = await start();
    await night(m, { 0: 6, 1: 6, 2: 0 });
    await m.move(['speak', {}]);
    await m.move(['speak', {}]);
    expect(await m.bot(2)).toEqual([
      'speak',
      { claim: 'detective', stance: null, reports: [{ kind: 'mafia', target: 0 }] },
    ]);
  });

  it.each([
    [5, 'easy'],
    [7, 'medium'],
    [10, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 400);
    expect(m.result).not.toBe(null);
  });
});
