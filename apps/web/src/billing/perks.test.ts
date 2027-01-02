import { expect, it } from 'vitest';
import { type Actor, DEFAULT_PLANS, type Plan, readPlanConfig } from 'zolvery/platform';
import { added, perkRows } from './perks';

const ann: Actor = { id: 'a', name: 'A', maker: false, moderator: false, plan: 'free' };
const all: Plan[] = ['free', 'pro', 'max'];
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

it('lists what each plan adds', () => {
  const rows = perkRows(DEFAULT_PLANS, ann, all);
  expect(ids(added(DEFAULT_PLANS, rows, 'pro'))).toEqual([
    'archive.full',
    'table.private',
    'tableMatches',
  ]);
  expect(ids(added(DEFAULT_PLANS, rows, 'max', 'pro'))).toEqual(['ai.credits']);
});

it('follows the settings', () => {
  const r = readPlanConfig({
    features: { 'archive.full': 'free', 'game.offline': 'max', 'table.seek': 'pro' },
    limits: { dailyGames: { free: 4, pro: 10 } },
  });
  if ('refused' in r) throw new Error(r.refused);
  const c = r.config;
  const rows = perkRows(c, { ...ann, plans: c }, all);
  expect(ids(rows)).not.toContain('archive.full');
  // Finding players isn't released here.
  expect(ids(rows)).not.toContain('table.seek');
  expect(rows.find((x) => x.id === 'dailyGames')!.title('pro')).toBe('10 games a day');
  expect(ids(added(c, rows, 'max', 'pro'))).toEqual(['dailyGames', 'game.offline', 'ai.credits']);
});

it('leaves out table rules during a preview', () => {
  const rows = perkRows(DEFAULT_PLANS, { ...ann, preview: true }, all);
  expect(ids(added(DEFAULT_PLANS, rows, 'pro'))).toEqual(['archive.full']);
});
