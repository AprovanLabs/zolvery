// Paid plans and how they are sold. `plans.ts` says what each includes.
import { safeNext } from './accounts';
import {
  allowance,
  isPaidPlan,
  type PaidPlan,
  PLANS,
  type Plan,
  type PlanHolder,
  plansOf,
} from './plans';

export type Interval = 'month' | 'year';

/** One plan at one price, in US cents. */
export interface Offer {
  id: string;
  plan: PaidPlan;
  interval: Interval;
  cents: number;
}

export const OFFERS: readonly Offer[] = [
  { id: 'pro-month', plan: 'pro', interval: 'month', cents: 500 },
  { id: 'pro-year', plan: 'pro', interval: 'year', cents: 5000 },
  { id: 'max-month', plan: 'max', interval: 'month', cents: 1000 },
  { id: 'max-year', plan: 'max', interval: 'year', cents: 10_000 },
];

/** Plans always on sale. Others, such as Max, go on sale once the feature they pay for is set up. */
export const SOLD: readonly PaidPlan[] = ['pro'];

export const offerOf = (id: unknown): Offer | undefined => OFFERS.find((o) => o.id === id);

/** "$5" or "$4.50". */
export const dollars = (cents: number) =>
  `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;

/** Days after a first payment in which a full refund is offered. */
export const REFUND_DAYS = 14;

/** The subscription terms buyers agree to. Raise it when they change. */
export const BILLING_TERMS = 1;
/** While the terms are a draft, the server refuses keys that take real money. */
export const BILLING_TERMS_DRAFT = true;

/** The page where players choose and manage a plan. `next` is where to return afterward. */
export const PLANS_PATH = '/plans';
export const BILLING_TERMS_PATH = '/plans/terms';
export const plansPath = (next?: string, more: Record<string, string> = {}) => {
  const to = safeNext(next);
  const q = new URLSearchParams({ ...(to === '/' ? {} : { next: to }), ...more }).toString();
  return q ? `${PLANS_PATH}?${q}` : PLANS_PATH;
};

/** Marks every address the Android app opens. Nothing is sold there. */
export const SHELL_PARAM = 'shell';
export const ANDROID_SHELL = 'android';
/** Marks an address a notification opens in a new window, which may be the Android app's. */
export const ALERT_SHELL = 'alert';

/** `url` with the notification mark added or taken off. */
export function markAlert(url: URL, on = true): URL {
  const u = new URL(url);
  if (on) u.searchParams.set(SHELL_PARAM, ALERT_SHELL);
  else if (u.searchParams.get(SHELL_PARAM) === ALERT_SHELL) u.searchParams.delete(SHELL_PARAM);
  return u;
}
/** Part of the user agent of the iOS app's web view. */
export const IOS_AGENT = 'ZolveryApp/';
/** Application id of the Android app, as in `apps/android/twa-manifest.json`. */
export const ANDROID_PACKAGE = 'app.aprovan.zolvery';

export interface Subscription {
  plan: PaidPlan;
  interval: Interval;
  cents: number;
  /** `late` while a renewal payment is being retried. */
  status: 'active' | 'late';
  /** When the paid period ends. */
  until: number;
  /** False once cancelled. The plan lasts until `until`. */
  renews: boolean;
}

/** A plan given at no charge. */
export interface Gift {
  plan: PaidPlan;
  until: number | null;
}

/** `GET /api/billing`, and the answer of each action that changes it. */
export interface BillingState {
  plan: Plan;
  /** What can be bought here. Empty when payments aren't set up. */
  offers: Offer[];
  subscription: Subscription | null;
  gift: Gift | null;
  /** Whether the payment provider's own page is available. */
  portal: boolean;
  /** True when payments are pretend, in development. */
  pretend?: true;
  /** True while paid plans are off for this subscriber, who may only look and cancel. */
  off?: true;
}

/** Whether starting `game` counts toward `games.daily`. Private games never do. */
export const countsGame = (a: PlanHolder, game: { private?: true }, daily = false) =>
  allowance(a, 'games.daily') !== null && !game.private && (!daily || plansOf(a).dailiesCount);

/**
 * The plans this account can buy now, from least to most. An account that holds
 * a paid plan or a subscription buys none until that ends.
 */
export const plansOnSale = (s: BillingState): PaidPlan[] =>
  s.off || s.subscription || isPaidPlan(s.plan)
    ? []
    : PLANS.filter(isPaidPlan).filter((p) => s.offers.some((o) => o.plan === p));

/** `POST /api/billing/checkout`. `agree` is the `BILLING_TERMS` the buyer agreed to. */
export interface StartCheckout {
  offer: string;
  agree: number;
  next?: string;
}

/** `POST /api/billing/renew`. False cancels at the end of the paid period. */
export interface SetRenewal {
  renews: boolean;
}

/** Where to send the browser. */
export interface BillingRedirect {
  to: string;
}

/** `GET /api/billing/gifts`, for moderators. */
export interface Gifts {
  gifts: (Gift & { player: string; name: string })[];
  subscribers: number;
  /** True while paid plans are off for everyone, or for the player asked about. */
  closed?: true;
  /** Plans that can be given. */
  plans: PaidPlan[];
}

/** `POST /api/billing/gifts/:player`. Null `plan` takes the gift back. */
export interface SetGift {
  plan: PaidPlan | null;
  /** How long it lasts. Null lasts until taken back. */
  days?: number | null;
}

/** Longest a gift with an end may last. */
export const GIFT_DAYS = 366;

/** `GET /api/dev/checkout/:id`, the pretend checkout of development servers. */
export interface PretendCheckout {
  offer: Offer;
  back: string;
}
