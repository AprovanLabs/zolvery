import { expect, it } from 'vitest';
import { lineup } from 'zolvery/platform';
import { checkSquad, normalizeManifest, RUNTIME_VERSION, squadSetting } from 'zolvery/runtime';
import { choicesFor, summarize } from './model';

const squad = checkSquad({ size: 3 }, 3);
const manifest = async () => ({
  ...normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: 'Q',
    seats: { min: 2, max: 6 },
    teams: ['Blue', 'Orange'],
    hasBot: true,
    moves: [],
    settings: { squad: squadSetting(squad) },
  }),
  realtime: { rate: 30, maxSteps: 100 },
  squad,
});

it('sums up a squad by the players on each side', async () => {
  const m = await manifest();
  const c = choicesFor(m);
  expect(summarize(m, c)).toEqual(['3 v 3', 'medium computer', 'switching on']);
  expect(summarize(m, { ...c, settings: { squad: 'fixed' } })).toEqual([
    '3 v 3',
    'medium computer',
    'permanent teammates',
  ]);
});

it('takes only the seats people need at a table', async () => {
  const m = await manifest();
  const bots = { strength: 'easy', seats: 6 } as const;
  expect(lineup(m, [{}], bots).seats).toBe(2);
  expect(lineup(m, [{ team: 0 }, { team: 0 }], bots).seats).toBe(4);
});
