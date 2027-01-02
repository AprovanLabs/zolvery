// Turns paid plans on in server tests.
import type { PaidPlan } from 'zolvery/platform';
import { type App, BILLING } from '../core/app';
import { flags, switchable } from '../flags/testing';
import billing from '.';

export { billing, flags };

const FLAG = 'zolvery-billing';
/** Pass as `env` to `testServer`, with `auth`, `flags`, and `billing` among the features. */
export const BILLING_ON = { ZOLVERY_FLAGS: FLAG };
/** A flags feature with paid plans on for moderators only. */
export const billingPreview = () =>
  switchable({ [FLAG]: { mode: 'some', accounts: [], groups: ['zolvery-moderators'] } }).feature;

/** A flags feature that switches paid plans while the server runs. */
export function billingSwitch() {
  const s = switchable();
  return {
    flags: s.feature,
    on: () => s.on(FLAG),
    off: () => s.off(FLAG),
    configure: (plans: object | undefined) => s.configure('zolvery-plans', plans),
    /** Turns paid plans on for these players only. */
    only: (...players: string[]) => s.some(FLAG, players),
  };
}

/** Gives a player a plan and returns the grant's id. */
export const subscribe = async (s: { app: App }, player: string, plan: PaidPlan = 'pro') =>
  s.app.services.get(BILLING).grant({ player, plan });

/** Pass as `env` to `testServer` for paid plans with these settings. */
export const billingWith = (plans: object) => ({
  ...BILLING_ON,
  ZOLVERY_CONFIG: JSON.stringify({ 'zolvery-plans': plans }),
});
