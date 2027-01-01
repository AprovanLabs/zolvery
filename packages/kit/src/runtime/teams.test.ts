import { describe, expect, it } from 'vitest';
import { defineGame } from '../core';
import { lineup, lineupSeats, peopleNeeded } from '../platform/tables';
import { play } from '../test';
import {
  dealTeams,
  forfeit,
  moveToTeam,
  mustTrade,
  seatCounts,
  seatsFit,
  seatsFor,
  shuffleTeams,
  smallestTeam,
  teamOf,
  teamSeats,
  teamSizes,
  teamWins,
  winningTeam,
} from '.';

const g = {
  name: 'Pairs',
  seats: [2, 6] as [number, number],
  teams: 2,
  setup: ({ seats }: { seats: number }) => ({ seats, won: -1 }),
  turn: () => 0,
  moves: {
    win(s: { won: number }) {
      s.won = 1;
    },
  },
  end: (s: { seats: number; won: number }) => (s.won < 0 ? null : teamWins(s.won, s.seats)),
  bot: () => null,
  boards: {
    wins: { title: 'Wins', when: (_: unknown, f: { won: boolean }) => f.won, score: () => 1 },
  },
};

describe('teams', () => {
  it('plays only even teams', async () => {
    const { manifest: m } = await play(defineGame(g as any));
    expect(m.teams).toEqual(['Blue', 'Orange']);
    expect(seatCounts(m)).toEqual([2, 4, 6]);
    expect(seatsFit(m, 3)).toBe(false);
    expect(seatsFor(m, 3)).toBe(4);
    expect(seatsFor(m, 9)).toBe(6);
    await expect(play(defineGame(g as any), { seats: 3 })).rejects.toThrow(/same number/);
    await expect(play(defineGame({ ...g, seats: [2, 5] } as any))).rejects.toThrow(/multiples/);
    await expect(play(defineGame({ ...g, seats: 2 } as any))).rejects.toThrow(/at least 4/);
    await expect(play(defineGame({ ...g, teams: 1 } as any))).rejects.toThrow(/teams/);
    const named = await play(defineGame({ ...g, seats: 6, teams: ['A', 'B', 'C'] } as any));
    expect(named.manifest.teams).toEqual(['A', 'B', 'C']);
  });

  it('counts a win for the whole team and gives a forfeit to the other', async () => {
    const t = await play(defineGame(g as any), { seats: 4 });
    expect(forfeit(t.match, 2, t.manifest).result).toEqual({ winners: [1, 3], forfeit: 2 });
    await t.move(['win']);
    expect((await t.entries()).map((e) => e.seat)).toEqual([1, 3]);
    expect(teamOf(5)).toBe(1);
    expect(winningTeam([0, 1], 4, 2)).toBe(-1);
    expect(winningTeam([0, 1, 2, 3], 4, 2)).toBe(-1);
  });

  it('reads uneven teams from a list', () => {
    const split = [0, 1, 1, 0, 0];
    expect(teamOf(2, split)).toBe(1);
    expect(teamOf(7, split)).toBe(-1);
    expect(teamSeats(0, 5, split)).toEqual([0, 3, 4]);
    expect(teamWins(1, 5, undefined, split)).toEqual({ winners: [1, 2] });
    expect(winningTeam([4, 0, 3], 5, split)).toBe(0);
    expect(winningTeam([0, 3], 5, split)).toBe(-1);
  });

  it('arranges people into teams', async () => {
    const { manifest: m } = await play(defineGame(g as any));
    const bots = { strength: 'medium' as const, seats: 2 };
    const p = (id: string, team?: number) => ({ id, team });
    const ids = (l: ReturnType<typeof lineup<{ id: string; team?: number }>>) =>
      lineupSeats(l).map((x) => x?.id ?? null);
    expect(ids(lineup(m, [p('a'), p('b')], bots))).toEqual(['a', 'b']);
    expect(ids(lineup(m, [p('a', 0), p('b', 0)], bots))).toEqual(['a', null, 'b', null]);
    expect(ids(lineup(m, [p('a'), p('b'), p('c')], bots))).toEqual(['a', 'b', 'c', null]);
    // Without bots, teams stay even.
    expect(ids(lineup(m, [p('a', 0), p('b', 0)], null))).toEqual(['a', 'b']);
    expect(lineup(m, [p('a')], null, 4).open).toEqual([1, 2]);
    expect(peopleNeeded(m, null, 3)).toBe(4);
    expect(peopleNeeded(m, null, 4)).toBe(4);
    expect(peopleNeeded(m, bots, 1)).toBe(1);
  });
});

describe('arranging teams', () => {
  it('deals, seats newcomers, shuffles, and moves', () => {
    const split = dealTeams(5, 2);
    expect(split).toEqual([0, 1, 0, 1, 0]);
    expect(smallestTeam(teamSizes(split, 2))).toBe(1);
    expect(smallestTeam([2, 2])).toBe(0);
    const mixed = shuffleTeams(split, () => 0);
    expect(mixed).not.toEqual(split);
    expect(teamSizes(mixed, 2)).toEqual([3, 2]);
    expect(moveToTeam(split, 0, 1)).toEqual([1, 1, 0, 1, 0]);
    // Leaving a team short trades places with the last player there.
    expect(moveToTeam(split, 1, 0)).toEqual([0, 0, 0, 1, 1]);
    // So does crowding a full team, and anyone may choose a partner.
    expect(mustTrade(split, 1, 0, { most: 3 })).toBe(true);
    expect(mustTrade(split, 0, 1, { most: 3 })).toBe(false);
    expect(moveToTeam(split, 1, 0, { most: 3 })).toEqual([0, 0, 0, 1, 1]);
    expect(moveToTeam(split, 0, 1, { most: 3 }, 1)).toEqual([1, 0, 0, 1, 0]);
  });
});
