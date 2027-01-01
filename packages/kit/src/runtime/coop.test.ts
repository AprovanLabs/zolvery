import { describe, expect, it } from 'vitest';
import type { Result } from '../api';
import { defineGame } from '../core';
import { contextOf, simulate } from '../realtime/sim';
import { startOf } from '../realtime/tape';
import { play } from '../test';
import { checkResult } from './check';
import {
  coopHeadline,
  coopResult,
  coopVerdict,
  directRules,
  forfeit,
  sameResult,
  victors,
} from './index';

const crew = (end: Result, coop = true) =>
  defineGame({
    name: 'Crew',
    seats: 3,
    coop,
    setup: () => ({ over: false }),
    moves: {
      stop(s) {
        s.over = true;
      },
    },
    end: (s) => (s.over ? end : null),
    boards: { wins: { title: 'Wins', forfeits: true, score: (_, f) => +f.won } },
  });

async function finish(end: Result, coop = true) {
  const m = await play(crew(end, coop));
  await m.move(['stop'], 0);
  return m;
}

describe('cooperative games', () => {
  it('builds results for the whole table', () => {
    expect(coopResult(2, true)).toEqual({ winners: [0, 1], coop: 'won' });
    expect(coopResult(2, false, 'Sunk')).toEqual({ winners: [], label: 'Sunk', coop: 'lost' });
    expect(coopResult(2, 'done')).toEqual({ winners: [], coop: 'done' });
  });

  it('marks every result and credits every winner', async () => {
    const m = await finish({ winners: [0, 1, 2] });
    expect(m.manifest.coop).toBe(true);
    expect(m.result).toEqual({ winners: [0, 1, 2], coop: 'won' });
    expect(await m.entries()).toMatchObject([{ value: 1 }, { value: 1 }, { value: 1 }]);
    expect((await finish({ winners: [] })).result).toEqual({ winners: [], coop: 'lost' });
    expect((await finish(coopResult(3, 'done'))).result?.coop).toBe('done');
  });

  it('refuses a result only some seats win', async () => {
    await expect(finish({ winners: [0] })).rejects.toThrow(/every seat wins/);
    expect(() => checkResult({ winners: [], coop: 'won' }, 2)).toThrow(/every seat wins/);
    expect(() => checkResult({ winners: [], coop: 'tie' }, 2)).toThrow(/must be one of/);
    await expect(play(crew({ winners: [] }, 'yes' as any))).rejects.toThrow(/coop must be/);
    const split = { ...crew({ winners: [] }), seats: 4, teams: 2 };
    await expect(play(split)).rejects.toThrow(/no teams/);
  });

  it('leaves other games as they were, unless one result says otherwise', async () => {
    const m = await finish({ winners: [0, 1, 2] }, false);
    expect('coop' in m.manifest).toBe(false);
    expect(m.result).toEqual({ winners: [0, 1, 2] });
    expect(await m.entries()).toMatchObject([{ value: 0 }, { value: 0 }, { value: 0 }]);
    expect(victors({ winners: [1] }, 3)).toEqual([1]);
    expect(victors(m.result!, 3)).toEqual([]);
    const some = await finish(coopResult(3, true), false);
    expect(victors(some.result!, 3)).toEqual([0, 1, 2]);
  });

  it('gives nobody a win by forfeit', async () => {
    const g = crew({ winners: [] });
    const m = await play(g);
    const quit = forfeit(m.match, 0, m.manifest);
    expect(quit.result).toEqual({ winners: [], coop: 'lost', forfeit: 0 });
    expect(await directRules(g).call('entries', { match: quit })).toMatchObject([
      { seat: 1, value: 0 },
      { seat: 2, value: 0 },
    ]);
  });

  it('tells a loss from a plain finish', () => {
    expect(sameResult(coopResult(2, false), coopResult(2, 'done'))).toBe(false);
  });

  it('marks real-time results the same in the run and the engine', async () => {
    const g = defineGame({
      name: 'Run',
      coop: true,
      setup: () => ({ n: 0 }),
      moves: {},
      realtime: {
        rate: 10,
        maxSteps: 2,
        tick(s) {
          s.n++;
        },
      },
    });
    const m = await play(g);
    const sim = simulate(g, contextOf(m.match, null), startOf(m.match), {
      n: 0,
    });
    sim.tick([]);
    sim.tick([]);
    await m.advance([[], []]);
    expect(m.result).toEqual({ winners: [], label: "Time's up", coop: 'lost' });
    expect(JSON.stringify(sim.result)).toBe(JSON.stringify(m.result));
  });

  it('says how it ended', () => {
    expect(coopVerdict({ coop: 'won' }, 2)).toBe('You won together');
    expect(coopVerdict({ coop: 'lost' }, 1)).toBe('You lost');
    expect(coopVerdict({ coop: 'done' }, 2)).toBe('Game over');
    expect(coopVerdict({ coop: 'lost', forfeit: 0 }, 2)).toBe('Game ended early');
    expect(coopHeadline({ coop: 'won' }, 2)).toBe('Won together');
    expect(coopHeadline({ coop: 'done' }, 2)).toBe('Game over');
  });
});
