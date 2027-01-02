import { expect, it } from 'vitest';
import { allowance, billingOn, limitOf, planNeeded, upgradeFor } from './billing';
import { type Actor, can, GUEST, needsPlan, paysForAi } from './can';
import { DEFAULT_PLANS, type PlanConfig, planFor, readPlanConfig } from './plans';

const read = (raw: unknown): PlanConfig => {
  const r = readPlanConfig(raw);
  if ('refused' in r) throw new Error(r.refused);
  return r.config;
};
const ann: Actor = { id: 'a', name: 'Ann', maker: false, moderator: false, plan: 'free' };

it('keeps the defaults for whatever is left out', () => {
  expect(read({})).toEqual(DEFAULT_PLANS);
  expect(read(DEFAULT_PLANS)).toEqual(DEFAULT_PLANS);
  expect(allowance(ann, 'dailyGames')).toBeNull();
  expect(can({ ...GUEST, plan: 'free' }, 'game.offline')).toBe(true);
});

it('moves features between plans', () => {
  const plans = read({ features: { 'game.offline': 'pro', 'archive.full': 'free' } });
  const a = { ...ann, plans };
  expect(needsPlan(a, 'game.offline')).toBe(true);
  expect(needsPlan({ ...GUEST, plan: 'free', plans }, 'game.offline')).toBe(true);
  expect(can({ ...a, plan: 'pro' }, 'game.offline')).toBe(true);
  expect(can({ ...GUEST, plan: 'free', plans }, 'archive.full')).toBe(true);
  expect(billingOn(a, 'archive.full')).toBe(false);
  expect(planNeeded('game.offline', a)).toBe('That comes with Zolvery Pro');
  expect(can({ ...ann, plan: undefined, plans }, 'game.offline')).toBe(true);
});

it('limits each plan and carries a limit upward', () => {
  const plans = read({ limits: { dailyGames: { free: 5, pro: 20 }, archiveDays: { free: 3 } } });
  expect(plans.limits.dailyGames).toEqual({ free: 5, pro: 20, max: null });
  expect(plans.limits.archiveDays).toEqual({ free: 3, pro: 7, max: 7 });
  expect(read({ limits: { tableMatches: { free: 150 } } }).limits.tableMatches.max).toBe(150);
  const a = { ...ann, plans };
  expect(allowance(a, 'dailyGames')).toBe(5);
  expect(allowance({ ...a, plan: 'max' }, 'dailyGames')).toBeNull();
  expect(limitOf(a, 'archiveDays')).toBe(3);
  expect(upgradeFor(a, 'dailyGames')).toBe('pro');
  expect(upgradeFor({ ...a, plan: 'pro' }, 'dailyGames')).toBe('max');
});

it('offers only the plans shown', () => {
  const plans = read({ shown: ['max'], features: { 'ai.credits': 'pro' } });
  expect(plans.featured).toBe('max');
  expect(planFor(plans, 'archive.full')).toBe('max');
  expect(paysForAi({ ...ann, plan: 'pro', plans })).toBe(true);
  const later = read({ shown: ['pro'], soon: ['max'] });
  expect(upgradeFor({ ...ann, plans: later }, 'ai.credits')).toBeNull();
  expect(planNeeded('ai.credits', { ...ann, plans: later })).toBe('That comes with Zolvery Max');
});

it('refuses a config it cannot follow', () => {
  for (const bad of [
    null,
    [],
    { tiers: [] },
    { where: ['ios'] },
    { where: ['android@2.0'] },
    { where: 'web' },
    { shown: ['free'] },
    { shown: ['pro'], soon: ['pro'] },
    { featured: 'gold' },
    { features: { nope: 'pro' } },
    { features: { 'ai.credits': 'free' } },
    { features: { 'game.offline': true } },
    { limits: { dailyGames: { free: 0 } } },
    { limits: { dailyGames: { free: 2.5 } } },
    { limits: { dailyGames: { free: 10, pro: 5 } } },
    { limits: { aiCredits: { max: null } } },
    { limits: { aiCredits: { max: 1e6 } } },
    { dailiesCount: 'yes' },
    { upsells: { archive: 1 } },
  ])
    expect(readPlanConfig(bad), JSON.stringify(bad)).toHaveProperty('refused');
});
