import { expect, it } from 'vitest';
import { type Actor, allowanceFor, can, GUEST, moreWithPlan, needsPlan, paysForAi } from './can';
import {
  ALLOWANCES,
  allowance,
  billingOn,
  DEFAULT_PLANS,
  describeGrant,
  ENTITLEMENT_IDS,
  entitlementsOf,
  grantedBy,
  leftWords,
  PLANS,
  type PlanConfig,
  parentOf,
  planFor,
  planNeeded,
  plansElsewhere,
  plansFrom,
  readPlanConfig,
  upgradeFor,
  upgradeOffer,
  upsellOn,
  usedUpWords,
} from './plans';

const read = (raw: unknown): PlanConfig => {
  const r = readPlanConfig(raw);
  if ('refused' in r) throw new Error(r.refused);
  return r.config;
};
const bundle = (free = {}, pro = {}, max = {}) =>
  read({ tiers: { free: { grants: free }, pro: { grants: pro }, max: { grants: max } } });
const ann: Actor = { id: 'a', name: 'Ann', maker: false, moderator: false, plan: 'free' };

it('keeps the defaults for whatever is left out', () => {
  expect(read({})).toEqual(DEFAULT_PLANS);
  expect(allowance(ann, 'games.daily')).toBeNull();
  expect(can({ ...GUEST, plan: 'free' }, 'game.offline')).toBe(true);
  for (const [i, e] of ENTITLEMENT_IDS.entries()) {
    const p = parentOf(e);
    if (p) expect(ENTITLEMENT_IDS.indexOf(p), e).toBeLessThan(i);
  }
});

it('moves features between plans', () => {
  const plans = bundle({ 'game.offline': false, 'archive.days': null });
  const a = { ...ann, plans };
  expect(needsPlan(a, 'game.offline')).toBe(true);
  expect(needsPlan({ ...GUEST, plan: 'free', plans }, 'game.offline')).toBe(true);
  expect(can({ ...a, plan: 'pro' }, 'game.offline')).toBe(true);
  expect(allowanceFor({ ...GUEST, plan: 'free', plans }, 'archive.days')).toBeNull();
  expect(billingOn(a, 'archive.days')).toBe(false);
  expect(planNeeded('game.offline', a)).toBe('That comes with Zolvery Pro');
  expect(can({ ...ann, plan: undefined, plans }, 'game.offline')).toBe(true);
  // What needs a missing feature is missing too, and is offered as that feature.
  expect(allowance(a, 'game.saved')).toBe(0);
  expect(upgradeOffer(a, 'game.saved')).toMatchObject({ what: 'game.offline', plan: 'pro' });
});

it('limits each plan and carries a limit upward', () => {
  const plans = bundle({ 'games.daily': 5, 'archive.days': 3 }, { 'games.daily': 20 });
  expect(PLANS.map((p) => grantedBy(plans, p, 'games.daily'))).toEqual([5, 20, null]);
  expect(PLANS.map((p) => grantedBy(plans, p, 'archive.days'))).toEqual([3, null, null]);
  expect(grantedBy(bundle({ 'table.matches': 150 }), 'max', 'table.matches')).toBe(150);
  const a = { ...ann, plans };
  expect(allowance(a, 'games.daily')).toBe(5);
  expect(allowance({ ...a, plan: 'max' }, 'games.daily')).toBeNull();
  expect(allowanceFor(a, 'archive.days')).toBe(3);
  expect(allowanceFor({ ...a, maker: true }, 'archive.days', { ownerId: 'a' })).toBeNull();
  expect(moreWithPlan({ ...a, maker: true }, 'archive.days', { ownerId: 'a' })).toBe(false);
  expect(upgradeFor(a, 'games.daily')).toBe('pro');
  expect(upgradeFor({ ...a, plan: 'pro' }, 'games.daily')).toBe('max');
  const later = bundle({ 'table.seek': false }, { 'table.matched': 3 });
  expect(PLANS.map((p) => grantedBy(later, p, 'table.matched'))).toEqual([0, 3, null]);
});

it('keeps usual bounds while billing is off', () => {
  const off = { ...ann, plan: undefined };
  expect(allowance(off, 'game.favorites')).toBe(200);
  expect(allowance(off, 'archive.days')).toBeNull();
  expect(billingOn(ann, 'game.favorites')).toBe(false);
});

it('offers only the plans that are on', () => {
  const plans = read({ tiers: { pro: { status: 'off', grants: { 'ai.credits': 100 } } } });
  expect(plans.featured).toBe('max');
  expect(planFor(plans, 'archive.days')).toBe('max');
  expect(paysForAi({ ...ann, plan: 'pro', plans })).toBe(true);
  const later = { ...ann, plans: read({ tiers: { max: { status: 'soon' } } }) };
  expect(upgradeFor(later, 'ai.credits')).toBeNull();
  expect(upgradeOffer(later, 'ai.credits').plan).toBeNull();
  expect(planNeeded('ai.credits', later)).toBe('That comes with Zolvery Max');
  expect(
    upgradeFor({ ...ann, plans: { ...DEFAULT_PLANS, absent: ['ai.credits'] } }, 'ai.credits'),
  ).toBeNull();
});

it('words offers from the plans in force', () => {
  const plans = bundle(
    { 'games.daily': 5, 'voice.commands': 50 },
    { 'games.daily': 20, 'ai.credits': 100, 'archive.days': 30 },
  );
  const a = { ...ann, plans };
  expect(upgradeOffer(a, 'games.daily')).toMatchObject({
    plan: 'pro',
    title: '20 games a day',
    note: 'With Zolvery Pro, you get 20 games a day.',
  });
  expect(upgradeOffer({ ...a, plan: 'pro' }, 'games.daily').title).toBe('Unlimited gameplay');
  expect(upgradeOffer(a, 'archive.days').note).toBe(
    'With Zolvery Pro, you can play the last 30 days.',
  );
  expect(upgradeOffer(a, 'voice.commands').note).toBe(
    'With Zolvery Pro, you get 1,500 voice commands a day.',
  );
  expect(upgradeOffer(a, 'ai.credits').about).toContain('100 AI credits a month, up to 150 a day');
  expect(upgradeOffer({ ...a, plan: 'pro' }, 'ai.credits').title).toBe('500 AI credits a month');
  expect(leftWords('games.daily', 1, 5)).toBe('You can start 1 more game today.');
  expect(leftWords('games.daily', 0, 5)).toBe(usedUpWords('games.daily', 5));

  for (const e of ENTITLEMENT_IDS)
    for (const p of PLANS) {
      const d = describeGrant(plans, p, e);
      const o = upgradeOffer({ ...a, plan: p }, e);
      expect(JSON.stringify([d, o]), e).not.toMatch(/\{[a-z.]+\}|undefined/);
    }
  for (const e of ALLOWANCES) expect(usedUpWords(e, 3)).not.toMatch(/\{/);
});

it('lets settings reword or quiet an offer', () => {
  const plans = read({
    upsells: { 'archive.days': 'Catch up with {plan}', 'games.daily': false },
  });
  const a = { ...ann, plans };
  expect(upgradeOffer(a, 'archive.days')).toMatchObject({
    note: 'Catch up with Zolvery Pro',
    custom: true,
  });
  expect(upsellOn(a, 'games.daily')).toBe(false);
  expect(upsellOn(a, 'result')).toBe(true);
  expect(upsellOn({ ...ann, plans: plansElsewhere(plans) }, 'result')).toBe(false);
});

it('tells clients all they need', () => {
  const plans = read({
    tiers: { free: { grants: { 'voice.play': false } }, max: { status: 'soon', pitch: 'Later' } },
    dailiesCount: true,
  });
  const a = { ...ann, plans: { ...plans, absent: ['table.seek' as const] } };
  const e = entitlementsOf(a, { 'match.ranked': { used: 2, most: 100 } }, ['pro']);
  expect(e.grants['voice.play']).toBe(false);
  expect(e.upgrades['voice.play']).toBe('pro');
  expect(e.tiers.map((t) => t.buy)).toEqual([false, true, false]);
  expect(plansFrom(JSON.parse(JSON.stringify(e)))).toEqual({ ...a.plans, where: [] });
  expect(entitlementsOf({})).toMatchObject({ on: false, tiers: [], upgrades: {} });
});

it('refuses a config it cannot follow', () => {
  const free = (grants: object) => ({ tiers: { free: { grants } } });
  const max = (grants: object) => ({ tiers: { max: { grants } } });
  for (const bad of [
    null,
    [],
    { tiers: [] },
    { where: ['ios'] },
    { where: ['android@2.0'] },
    { where: 'web' },
    { tiers: { free: { status: 'off' } } },
    { tiers: { pro: { status: 'maybe' } } },
    { tiers: { pro: { pitch: '' } } },
    { featured: 'gold' },
    free({ nope: true }),
    free({ 'ai.credits': 10 }),
    free({ 'game.offline': 'pro' }),
    free({ 'games.daily': 0 }),
    free({ 'games.daily': 2.5 }),
    { tiers: { free: { grants: { 'games.daily': 10 } }, pro: { grants: { 'games.daily': 5 } } } },
    max({ 'ai.credits': null }),
    max({ 'ai.credits': 1e6 }),
    max({ 'voice.play': false }),
    { dailiesCount: 'yes' },
    { upsells: { 'archive.days': 1 } },
    { upsells: { result: 'Buy now' } },
  ])
    expect(readPlanConfig(bad), JSON.stringify(bad)).toHaveProperty('refused');
});
