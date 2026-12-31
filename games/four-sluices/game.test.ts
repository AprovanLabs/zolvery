import { describe, expect, it } from 'vitest';
import type { Settings, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose, plan, suspicion } from './bot';
import { game } from './game';
import {
  go,
  type Outcome,
  type Role,
  type Round,
  resolve,
  SLUICES,
  type State,
  score,
  setup,
  speak,
  suspects,
  tableFor,
  turn,
  view,
  vote,
  walks,
  work,
} from './rules';
import summary from './summary';

const ROLES: Role[] = ['pirate', 'keeper', 'keeper', 'keeper'];
const BOATS = [true, false, true, false];
const fresh = (): Round => ({ boats: BOATS, at: [], to: [], out: [] });
const past = (out: Outcome[]): Round => ({
  boats: BOATS,
  at: [0, 0, 0, 0],
  to: [0, 0, 0, 0],
  out,
});
const BOTH = past(['open', 'shut', 'open', 'shut']);
const JAM = past(['jammed', 'shut', 'shut', 'shut']);
const IDLE = past(['shut', 'shut', 'shut', 'shut']);

const start = (settings: Settings = {}, before: Round[] = []) =>
  play(
    {
      ...game,
      setup: (ctx: any): State => ({
        ...game.setup(ctx),
        roles: ROLES,
        spots: [0, 0, 2, 2],
        rounds: [...before, fresh()],
        turn: 0,
      }),
    } as typeof game,
    { seats: 4, settings },
  );
type M = Awaited<ReturnType<typeof start>>;

const place = async (m: M, at: number[]) => {
  for (const [i, s] of at.entries()) await m.move(['go', s], i);
};
const round = async (m: M, at: number[], to: number[], jam = false) => {
  await place(m, at);
  for (const [i, s] of to.entries()) await m.move(['work', { to: s, jam: jam && i === 0 }], i);
};
const ballot = async (m: M, votes: number[]) => {
  for (const [i, t] of votes.entries()) await m.move(['vote', t], i);
};
const HERE = [0, 0, 0, 0];
const lastJam = [JAM, JAM, JAM];

describe('four sluices', () => {
  it('deals one pirate and shares sightings evenly', () => {
    const random = chance('ab'.repeat(32));
    for (const n of [4, 5, 6]) {
      const s = setup(n, {}, random);
      expect(s.roles.filter((r) => r === 'pirate')).toHaveLength(1);
      const boats = SLUICES.filter((x) => s.rounds[0].boats[x]);
      expect(boats).toHaveLength(tableFor(n).boats);
      const counts = boats.map((b) => s.spots.filter((x) => x === b).length);
      expect(counts.reduce((a, b) => a + b, 0)).toBe(n);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
  });

  it('keeps secrets on the server', async () => {
    const m = await start();
    expect(m.manifest.serverHosted).toBe(true);
    expect(m.manifest.shared).toBe(false);
    await m.move(['go', 0], 0);
    const v = await m.view(2);
    expect(v).not.toHaveProperty('spots');
    expect(v).not.toHaveProperty('ballots');
    expect(v.roles).toEqual([null, null, 'keeper', null]);
    expect(v.rounds[0].boats).toEqual([null, null, true, null]);
    expect(v.mine).toBe(null);
    expect(v.acted).toEqual([true, false, false, false]);
    expect((await m.view(0)).mine).toBe(0);
    expect((await m.view(null)).rounds[0].boats).toEqual([null, null, null, null]);

    for (const i of [1, 2, 3]) await m.move(['go', 0], i);
    expect((await m.view(2)).rounds[0].boats).toEqual(BOATS);
    await m.move(['work', { to: 0, jam: true }], 0);
    expect((await m.view(0)).mineJam).toBe(true);
    expect((await m.view(1)).mineJam).toBe(false);
    for (const i of [1, 2, 3]) await m.move(['work', { to: 1 }], i);
    const after = (await m.view(1)).rounds[0];
    expect(after.out).toEqual(['jammed', 'open', 'shut', 'shut']);
    expect(after.to).toEqual([null, 1, null, null]);
  });

  it('opens a sluice with two hands and shuts a jammed one', () => {
    expect(resolve([0, 0, 1, 2, 2], 2)).toEqual(['open', 'shut', 'jammed', 'shut']);
  });

  it('limits where players go and help', async () => {
    const m = await start();
    expect(walks(m.state.rounds, 0)).toEqual(SLUICES);
    expect(await m.refused(['go', 4], 0)).toMatch(/Choose a sluice/);
    expect(await m.refused(['work', { to: 0 }], 0)).toMatch(/Nobody/);
    await place(m, [0, 3, 2, 2]);
    expect(await m.refused(['work', { to: 3 }], 0)).toMatch(/downstream/);
    expect(await m.refused(['work', null], 0)).toMatch(/downstream/);
    expect(await m.refused(['work', { to: 0, jam: 'yes' }], 0)).toMatch(/help or jam/);
    expect(await m.refused(['work', { to: 0, jam: true }], 1)).toMatch(/Keepers/);
    for (const [i, to] of [0, 0, 2, 2].entries()) await m.move(['work', { to }], i);
    expect(score(m.state.rounds)).toEqual({ boats: 2, jams: 0 });
    expect(walks(m.state.rounds, 0)).toEqual([3, 0, 1]);
    expect(await m.refused(['go', 2], 0)).toMatch(/one sluice/);
  });

  it('ends at once when enough boats get through', async () => {
    const m = await start({}, [BOTH, BOTH, BOTH, BOTH]);
    await round(m, HERE, HERE);
    expect(m.state.tried).toBe(false);
    expect(m.result?.winners).toEqual([1, 2, 3]);
    expect((await m.view(null)).roles).toEqual(ROLES);
  });

  it('holds a discussion after the fourth jam and rewards catching the pirate', async () => {
    const m = await start({}, lastJam);
    await round(m, HERE, HERE, true);
    expect(m.state.phase).toBe('talk');
    expect(await m.refused(['speak', { stance: { kind: 'suspect', target: 0 } }])).toMatch(
      /another/,
    );
    await m.move(['speak', { stance: { kind: 'suspect', target: 1 } }]);
    for (let k = 0; k < 3; k++) await m.move(['speak', {}]);
    expect(await m.refused(['vote', 1], 1)).toMatch(/someone else/);
    await m.move(['vote', 0], 1);
    expect((await m.view(2)).votes).toEqual([null, null, null, null]);
    await m.move(['vote', 1], 0);
    await m.move(['vote', 0], 2);
    await m.move(['vote', 0], 3);
    expect(m.result?.winners).toEqual([1, 2, 3]);
    expect((await m.entries()).map((e) => e.seat)).toEqual([1, 2, 3]);
  });

  it('gives the pirate the win on a miss or a tie', async () => {
    const six = [IDLE, IDLE, IDLE, IDLE, IDLE];
    const miss = await start({ talk: 'aloud' }, six);
    await round(miss, HERE, HERE);
    expect(miss.state.phase).toBe('vote');
    await ballot(miss, [1, 2, 1, 1]);
    expect(miss.result?.winners).toEqual([0]);
    const tie = await start({ talk: 'aloud' }, six);
    await round(tie, HERE, HERE);
    await ballot(tie, [1, 0, 0, 1]);
    expect(tie.state.named).toBe(null);
    expect(tie.result?.winners).toEqual([0]);
  });

  it('summarizes only what everyone knows', async () => {
    const m = await start();
    expect(await m.summary(summary)).toEqual({
      note: 'Round 1/6 · 0/9 boats · 0/4 jams',
    });
    await round(m, HERE, HERE);
    expect(await m.summary(summary)).toEqual({
      note: 'Round 2/6 · 1/9 boats · 0/4 jams',
    });
  });
});

describe('four sluices bots', () => {
  const random = chance('cd'.repeat(32));

  it('go within reach of the boat they spotted', async () => {
    const m = await start();
    const act = choose(await m.view(2), 2, 'hard', random);
    expect([1, 2]).toContain(act[1]);
  });

  it('split their help to get every boat through', () => {
    expect(plan([3, 0, 1, 2], [1, 0, 1, 0])).toEqual({ value: 2, to: [0, 0, 2, 2] });
  });

  it('suspect only those near a jam', async () => {
    const m = await start();
    await round(m, [0, 3, 2, 2], [0, 0, 2, 2], true);
    expect(suspects(m.state.rounds[0])).toEqual([0, 1]);
    expect(suspicion(await m.view(1), 'hard').odds[0]).toBe(1);
    expect(suspicion(await m.view(2), 'hard').odds[3]).toBe(0);
  });

  it('jam to stop a winning round', async () => {
    const m = await start({}, [BOTH, BOTH, BOTH, BOTH]);
    await place(m, HERE);
    expect(choose(await m.view(0), 0, 'hard', random)).toEqual(['work', { to: 0, jam: true }]);
  });

  it('beat a rigid plan', () => {
    const hauled = (rigid: boolean) => {
      const r = chance('ef'.repeat(32));
      let won = 0;
      for (let g = 0; g < 30; g++) {
        const s = setup(4, {}, r);
        while (s.phase !== 'over') {
          for (const i of turn(s)) {
            const v = view(s, i);
            const act = choose(v, i, 'hard', r);
            const fixed = rigid && s.roles[i] === 'keeper';
            if (act[0] === 'go') go(s, i, fixed ? (i < 2 ? 0 : 2) : act[1]);
            else if (act[0] === 'work')
              work(s, i, fixed ? { to: s.rounds[s.rounds.length - 1].at[i] } : act[1], r);
            else if (act[0] === 'speak') speak(s, i, act[1]);
            else vote(s, i, act[1]);
          }
        }
        won += score(s.rounds).boats;
      }
      return won;
    };
    expect(hauled(false)).toBeGreaterThan(hauled(true));
  });

  it.each([
    [4, 'easy'],
    [5, 'medium'],
    [6, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `boats${n}` });
    await m.autoplay(level as Strength, 100);
    expect(m.result).not.toBeNull();
  });
});
