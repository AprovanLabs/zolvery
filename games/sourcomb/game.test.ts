import { describe, expect, it } from 'vitest';
import type { Settings, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { believe } from './bot';
import { game } from './game';
import { crewSizes, isWasp, lineup, namesFor, type Role, waspsFor } from './rules';

const FIVE: Role[] = ['scout', 'bee', 'bee', 'stinger', 'wasp'];
const SEVEN: Role[] = ['scout', 'guard', 'bee', 'bee', 'stinger', 'mimic', 'shade'];

function start(roles = FIVE, settings: Settings = { talk: 'aloud' }) {
  const fixed = {
    ...game,
    setup: (ctx: any) => ({ ...game.setup(ctx), roles, leader: 0 }),
  };
  return play(fixed as typeof game, { seats: roles.length, settings });
}
type M = Awaited<ReturnType<typeof start>>;

const crewFor = (m: M, first: number[] = []) => {
  const size = crewSizes(m.state.roles.length)[m.state.rounds.filter((r) => r.cards).length];
  const rest = m.state.roles.map((_, i) => i).filter((i) => !first.includes(i));
  return [...first, ...rest].slice(0, size);
};
async function voteAll(m: M, yes: boolean | ((i: number) => boolean)) {
  for (const i of [...m.turn]) await m.move(['vote', typeof yes === 'boolean' ? yes : yes(i)], i);
}
async function comb(m: M, first: number[] = [], sour: number[] = []) {
  await m.move(['propose', crewFor(m, first)]);
  await voteAll(m, true);
  for (const i of [...m.turn]) await m.move(['fill', sour.includes(i)], i);
}

describe('sourcomb', () => {
  it('deals sides and crews by table size', async () => {
    expect([5, 6, 7, 9, 10].map(waspsFor)).toEqual([2, 2, 3, 3, 4]);
    expect(crewSizes(5)).toEqual([2, 3, 2, 3, 3]);
    expect(crewSizes(10)).toEqual([3, 4, 4, 5, 5]);
    const all = { guard: true, shade: true, stray: true };
    expect(lineup(5, all)).toEqual(['scout', 'guard', 'stinger', 'mimic']);
    expect(lineup(10, all)).toEqual(['scout', 'guard', 'stinger', 'mimic', 'shade', 'stray']);
    expect(namesFor(7, ['scout', 'shade'], 'scout')).toBe(2);
    const m = await play(game, { seats: 8, settings: all });
    expect(m.state.roles.filter(isWasp)).toHaveLength(3);
    expect(m.state.roles).toContain('guard');
    expect(m.turn).toHaveLength(1);
  });

  it('shows each role only what it may see', async () => {
    const m = await start(SEVEN, { guard: true, shade: true });
    expect(m.manifest.shared).toBe(false);
    expect(m.manifest.serverHosted).toBe(true);
    const seen = async (i: number | null) => (await m.view(i)).seats.map((s) => s.seen);
    expect(await seen(0)).toEqual(['scout', null, null, null, 'foe', 'foe', null]);
    expect(await seen(1)).toEqual(['maybe', 'guard', null, null, null, 'maybe', null]);
    expect(await seen(2)).toEqual([null, null, 'bee', null, null, null, null]);
    expect(await seen(4)).toEqual([null, null, null, null, 'stinger', 'foe', 'foe']);
    expect((await seen(null)).every((s) => s === null)).toBe(true);
    expect(JSON.stringify(await m.view(2))).not.toMatch(/"roles"|ballots/);

    const lone = await start(['scout', 'bee', 'bee', 'stinger', 'stray'], { stray: true });
    expect((await lone.view(3)).seats[4].seen).toBe(null);
    expect((await lone.view(4)).seats[3].seen).toBe(null);
    expect((await lone.view(0)).seats[4].seen).toBe('foe');
  });

  it('checks proposals and keeps votes secret until all are in', async () => {
    const m = await start();
    expect(await m.refused(['propose', [0]])).toMatch(/Choose 2/);
    expect(await m.refused(['propose', [1, 1]])).toMatch(/once/);
    expect(await m.refused(['vote', true])).toMatch(/not time/);
    await m.move(['propose', [3, 0]]);
    expect(m.state.phase).toBe('vote');
    await m.move(['vote', false], 1);
    const other = await m.view(2);
    expect(other.ballot).toBe(null);
    expect(other.seats[1].done).toBe(true);
    expect((await m.view(1)).ballot).toBe(false);
    await voteAll(m, (i) => i > 2);
    expect(m.state.rounds[0].crew).toEqual([0, 3]);
    expect(m.state.rounds[0].passed).toBe(false);
    expect(m.turn).toEqual([1]);
  });

  it('lets only wasps sour and hides who did', async () => {
    const m = await start();
    await m.move(['propose', [1, 3]]);
    await voteAll(m, true);
    expect(await m.refused(['fill', true], 1)).toMatch(/Bees always/);
    await m.move(['fill', true], 3);
    expect((await m.view(1)).ballot).toBe(null);
    await m.move(['fill', false], 1);
    const v = await m.view(2);
    expect(v.rounds[0].cards!.filter(Boolean)).toHaveLength(1);
    expect(v.mine).toEqual([null]);
    expect((await m.view(3)).mine).toEqual([true]);
  });

  it('needs two sour cards for the fourth comb at seven or more', async () => {
    const m = await start(SEVEN, { talk: 'aloud', guard: true, shade: true });
    await comb(m);
    await comb(m, [4], [4]);
    await comb(m);
    await comb(m, [4, 5], [4]);
    expect(m.state.phase).toBe('guess');
  });

  it('gives the Stinger a last guess', async () => {
    for (const [target, label, winners] of [
      [0, 'The Stinger found the Scout', [3, 4]],
      [1, 'The bees filled three combs', [0, 1, 2]],
    ] as const) {
      const m = await start();
      for (let k = 0; k < 3; k++) await comb(m);
      expect(m.turn).toEqual([3]);
      expect((await m.view(2)).seats.map((s) => s.seen)).toEqual([
        null,
        null,
        'bee',
        'stinger',
        'foe',
      ]);
      expect((await m.view(4)).seats[3].seen).toBe('stinger');
      expect(await m.refused(['guess', 4])).toMatch(/Pick a bee/);
      await m.move(['guess', target]);
      expect(m.result).toEqual({ winners: [...winners], label });
      expect((await m.view(null)).seats.map((s) => s.seen)).toEqual(FIVE);
    }
  });

  it('ends for the wasps after three sour combs or five refusals', async () => {
    const m = await start();
    for (let k = 0; k < 3; k++) await comb(m, [3], [3]);
    expect(m.result).toEqual({ winners: [3, 4], label: 'The wasps soured three combs' });
    expect((await m.entries()).map((e) => e.seat)).toEqual([3, 4]);

    const s = await start();
    for (let k = 0; k < 5; k++) {
      await s.move(['propose', [0, 1]]);
      await voteAll(s, false);
    }
    expect(s.state.ending).toBe('stalled');
    expect(s.result!.winners).toEqual([3, 4]);
  });

  it('takes one statement from each player', async () => {
    const m = await start(FIVE, {});
    await m.move(['propose', [0, 1]]);
    expect(m.turn).toHaveLength(5);
    expect(await m.refused(['speak', { claim: 'guard', named: [1, 2] }], 0)).toMatch(/no such/);
    expect(await m.refused(['speak', { claim: 'scout', named: [1] }], 0)).toMatch(/Choose 2/);
    expect(await m.refused(['speak', { named: [1] }], 0)).toMatch(/Claim a role/);
    expect(await m.refused(['speak', { stance: { kind: 'trust', target: 0 } }], 0)).toMatch(
      /another player/,
    );
    await m.move(
      [
        'speak',
        { lean: false, stance: { kind: 'suspect', target: 3 }, claim: 'scout', named: [3, 4] },
      ],
      0,
    );
    for (const i of [...m.turn]) await m.move(['speak', {}], i);
    expect(m.state.phase).toBe('vote');
    await voteAll(m, false);
    const v = await m.view(2);
    expect(v.rounds[0].leans[0]).toBe(false);
    expect(v.seats[0].lean).toBe(null);
    expect(v.seats[0].named).toEqual([3, 4]);
    expect(v.seats[0].stance).toEqual({ kind: 'suspect', target: 3 });
    const { odds } = believe(v, 2, 'hard');
    expect(odds[3]).toBeGreaterThan(odds[1]);
  });
});

describe('sourcomb bots', () => {
  it('suspect the crew of a soured comb', async () => {
    const m = await start();
    await comb(m, [3, 4], [3, 4]);
    const { odds } = believe(await m.view(1), 1, 'hard');
    expect(odds[3]).toBe(1);
    expect(odds[0]).toBe(0);
    await m.move(['propose', [2, 3, 4]]);
    expect(await m.bot(0, 'hard')).toEqual(['vote', false]);
  });

  it('hunt a player who claimed to be the Scout', async () => {
    const m = await start(FIVE, {});
    for (let k = 0; k < 3; k++) {
      await m.move(['propose', crewFor(m)]);
      if (k === 0) await m.move(['speak', { claim: 'scout', named: [3, 4] }], 0);
      for (const i of [...m.turn]) await m.move(['speak', {}], i);
      await voteAll(m, true);
      for (const i of [...m.turn]) await m.move(['fill', false], i);
    }
    expect(await m.bot(3, 'hard')).toEqual(['guess', 0]);
  });

  it.each([
    [5, 'easy', {}],
    [7, 'medium', { guard: true, shade: true }],
    [10, 'hard', { guard: true, shade: true, stray: true, talk: 'aloud' }],
  ])('finish a game of %i on %s', async (n, level, settings) => {
    const m = await play(game, {
      seats: n as number,
      seed: `hive${n}`,
      settings: settings as Settings,
    });
    await m.autoplay(level as Strength, 600);
    expect(m.result).not.toBe(null);
  });
});
