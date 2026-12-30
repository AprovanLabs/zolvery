// Turns paid plans on in server tests.
import type { PaidPlan } from 'zolvery/platform';
import { type App, BILLING } from '../core/app';
import billing from '.';

export { billing };

/** Pass as `env` to `testServer`, with `auth` and `billing` among the features. */
export const BILLING_ON = { ZOLVERY_BILLING: '1' };

/** Gives a player a plan and returns the grant's id. */
export const subscribe = (s: { app: App }, player: string, plan: PaidPlan = 'pro') =>
  s.app.services.get(BILLING).grant({ player, plan });
