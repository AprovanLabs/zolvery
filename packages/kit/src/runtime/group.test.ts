import { describe, expect, it } from 'vitest';
import type { Game, GroupDef } from '../api';
import { defineGame, refuse } from '../core';
import { fitsPlayers, groupWords, playersOf, playerTags } from '../platform/players';
import { play } from '../test';
import {
  checkAdvanced,
  checkLimits,
  describeGroup,
  normalizeManifest,
  observe,
  regroupMove,
  resolveGroup,
  sampleGroups,
} from '.';
import { directRules } from './rules';

const limits = (d: GroupDef) => checkLimits(describeGroup(d), g.settings as any);

const g = {
  name: 'Room',
  settings: {
    pace: { type: 'toggle', label: 'Fast', default: false },
    hard: { type: 'toggle', label: 'Hard', default: false },
  },
  group: {
    players: [2, 8],
    scoring: ['players', 'teams', 'together'],
    open: true,
    anytime: ['pace'],
    hold: (s: any) => s.busy && 'Finish first',
    change(s: any, { before }: any, ctx: any) {
      if (ctx.group.players.some((p: any) => p.name === 'No')) refuse('Not No');
      s.was = before.players.length;
      s.now = ctx.group.players.length;
      s.pace = ctx.settings.pace;
    },
  },
  setup: (ctx: any) => ({ was: 0, now: ctx.group.players.length, busy: false, pace: false }),
  moves: {
    busy(s: any) {
      s.busy = !s.busy;
    },
  },
  bot: () => ['regroup', {}],
};
const game = (more: object = {}) => defineGame({ ...g, ...more } as any) as Game<any, any>;

describe('group', () => {
  it('checks what a game allows', async () => {
    expect(limits({ players: [3, 6] })).toEqual({ min: 3, max: 6, start: 4, scoring: ['players'] });
    expect(limits({ players: [2, 6], scoring: ['teams', 'players'] })).toMatchObject({
      start: 4,
      teams: { min: 2, names: ['Blue', 'Orange', 'Green'] },
    });
    expect(() => limits({ players: [1, 4] })).toThrow(/2 to 16/);
    expect(() => limits({ players: [2, 17] })).toThrow(/2 to 16/);
    expect(() => limits({ players: [2, 8], scoring: ['teams'] })).toThrow(/at least 4/);
    expect(() => limits({ players: [4, 8], scoring: ['teams'], teams: 7 })).toThrow(/2 to 6/);
    expect(() => limits({ players: [2, 8], teams: 2 })).toThrow(/scoring/);
    expect(() => limits({ players: [2, 8], open: true })).toThrow(/together/);
    expect(() => limits({ players: [2, 8], hold: () => null })).toThrow(/change/);
    await expect(play(game({ seats: 2 }))).rejects.toThrow(/one seat/);
    await expect(play(game({ moves: { regroup() {} } }))).rejects.toThrow(/taken/);
    const { manifest } = await play(game());
    expect(normalizeManifest(JSON.parse(JSON.stringify(manifest)))).toEqual(manifest);
  });

  it('fills in names and teams', () => {
    const l = limits(g.group as unknown as GroupDef);
    const r = resolveGroup(l, { players: [' Sam ', '', 'sam'] });
    expect(r.players.map((p) => p.name)).toEqual(['Sam', 'Player 2', 'sam 2']);
    expect(() => resolveGroup(l, { players: 9 })).toThrow(/2 to 8/);
    expect(() => resolveGroup(l, { players: ['x'.repeat(17), 'y'] })).toThrow(/16/);
    expect(() => resolveGroup(l, null)).toThrow();
    expect(resolveGroup(l, { scoring: 'together' }).players).toEqual([]);
    const t = resolveGroup(l, { scoring: 'teams', players: 6, teams: 3 });
    expect(t.teams).toEqual(['Blue', 'Orange', 'Green']);
    expect(t.split).toEqual([0, 1, 2, 0, 1, 2]);
    expect(() => resolveGroup(l, { scoring: 'teams', players: 3 })).toThrow(/4 to 8/);
    expect(() => resolveGroup(l, { ...t, split: [0, 0, 0, 1, 1, 2] })).toThrow(/Green needs/);
    for (const c of sampleGroups(l)) expect(resolveGroup(l, resolveGroup(l, c))).toBeTruthy();
  });

  it('keeps ids through changes and never reuses one', async () => {
    const m = await play(game(), { group: { players: ['Ana', 'Bo', 'Cy'] } });
    expect(m.state.now).toBe(3);
    await m.regroup({ players: m.group.players.slice(0, 2) });
    expect(m.state).toMatchObject({ was: 3, now: 2 });
    await m.regroup({ players: 3 });
    expect(m.group.players[2]).toEqual({ id: 3, name: 'Player 4' });
    await expect(m.regroup({ players: [{ id: 2, name: 'Cy' }, 'Bo'] })).rejects.toThrow(/left/);
    await expect(m.regroup({ scoring: 'together' })).rejects.toThrow(/Scoring/);
    await expect(m.regroup({ players: ['No', 'Bo'] })).rejects.toThrow(/Not No/);
    expect(m.group.players[0].name).toBe('Ana');
    await m.regroup(undefined, { pace: true });
    expect(m.state.pace).toBe(true);
    expect(m.match.settings.pace).toBe(true);
    await expect(m.regroup(undefined, { hard: true })).rejects.toThrow(/Hard stays/);
    await m.move(['busy'] as any);
    await expect(m.regroup({ players: 4 })).rejects.toThrow(/Finish first/);
    const seen = await observe(directRules(game()), m.match, 0, [0]);
    expect(seen).toMatchObject({ group: m.group, hold: 'Finish first' });
  });

  it('seats newcomers on the smallest team', async () => {
    const m = await play(game(), {
      group: { scoring: 'teams', players: 5, split: [1, 1, 1, 0, 0] },
    });
    await m.regroup({ players: 6 });
    expect(m.group.split).toEqual([1, 1, 1, 0, 0, 0]);
    await expect(m.regroup({ teams: 3, players: 6 })).rejects.toThrow(/teams stay/);
  });

  it('lets teams play without naming players', async () => {
    const m = await play(game(), { group: { scoring: 'teams', teams: 3 } });
    expect(m.group).toEqual({
      scoring: 'teams',
      players: [],
      teams: ['Blue', 'Orange', 'Green'],
      split: [],
    });
    expect(resolveGroup(m.manifest.group!, m.group)).toEqual(m.group);
    expect(groupWords(m.group)).toBe('3 teams');
    await m.regroup(undefined, { pace: true });
    expect(m.group.players).toEqual([]);
    await m.regroup({ players: 6 });
    expect(m.group.split).toEqual([0, 1, 2, 0, 1, 2]);
    await m.regroup({ players: [] });
    expect(m.group.players).toEqual([]);
    await m.regroup({ players: 6 });
    expect(m.group.players[0].id).toBe(6);
    expect(() => resolveGroup(m.manifest.group!, { players: [] })).toThrow(/2 to 8/);
  });

  it('stays fixed without change and out of reach of bots', async () => {
    const m = await play(game({ group: { players: [2, 4] } }));
    await expect(m.regroup({ players: 3 })).rejects.toThrow(/stay the same/);
    const rules = directRules(game());
    const t = await play(game());
    await expect(rules.call('bot', { match: t.match, seat: 0 })).rejects.toThrow(/Bots/);
  });

  it('takes a new group from the rules only on a regroup', async () => {
    const m = await play(game());
    const after = {
      ...m.match,
      group: { ...m.group, players: m.group.players.slice(0, 2) },
      settings: { ...m.match.settings, pace: true },
    };
    const plain = checkAdvanced(m.match, after, 1, [{ seat: 0, move: ['busy'] }]);
    expect(plain.group).toEqual(m.group);
    expect(plain.settings.pace).toBe(false);
    const moved = checkAdvanced(m.match, after, 1, [{ seat: 0, move: regroupMove({}) }]);
    expect(moved.group?.players).toHaveLength(2);
    expect(moved.settings.pace).toBe(true);
  });
});

describe('players', () => {
  it('counts the people in a group, not its seat', async () => {
    const { manifest } = await play(game());
    const p = playersOf(manifest);
    expect(p).toMatchObject({ min: 2, max: 8, solo: false, multiplayer: true, inPerson: true });
    expect(p.label).toBe('In person · Team · 2–8 players');
    expect(fitsPlayers(p, 8)).toBe(true);
    expect(fitsPlayers(p, 9, true)).toBe(false);
    expect(playerTags(p)).toContain('teams');
    const sides = playersOf({ seats: { min: 4, max: 4 }, teams: ['Blue', 'Orange'] });
    expect(sides).toMatchObject({ teams: true, label: '4 players' });
    expect(playerTags(sides)).toEqual(['teams']);
    const solo = playersOf({ seats: { min: 1, max: 1 } });
    expect(solo).toMatchObject({ solo: true, multiplayer: false, label: '1 player' });
    expect(groupWords({ players: [1, 2, 3, 4], teams: ['a', 'b'] })).toBe('4 players · 2 teams');
  });
});
