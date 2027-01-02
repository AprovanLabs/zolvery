// Paid plans and what each includes. Ask `can()` whether a player has an entitlement.
import { safeNext } from './accounts';
import {
  type Allowance,
  DEFAULT_PLANS,
  type Entitlement,
  gated,
  type Limit,
  type LimitKind,
  PAID_PLANS,
  type PlanConfig,
  planFor,
} from './plans';

/** Plans from least to most. Each includes everything below it. */
export const PLANS = ['free', 'pro', 'max'] as const;
export type Plan = (typeof PLANS)[number];
export type PaidPlan = Exclude<Plan, 'free'>;

export const isPlan = (p: unknown): p is Plan => PLANS.includes(p as Plan);
export const isPaidPlan = (p: unknown): p is PaidPlan => isPlan(p) && p !== 'free';
export const planRank = (p: Plan) => PLANS.indexOf(p);

/** Something a plan can give more of. */
export type Perk = Entitlement | Allowance;

interface Holder {
  plan?: Plan;
  preview?: true;
  plans?: PlanConfig;
}

/** The plans in force for this actor. */
export const plansOf = (a: Holder): PlanConfig => a.plans ?? DEFAULT_PLANS;

/** What several players share, so it waits until paid plans are on for everyone. */
export const SHARED: ReadonlySet<Perk> = new Set(['table.private', 'tableMatches']);

/**
 * Whether paid plans are in force for this actor. With `what`, whether that
 * entitlement or allowance holds anything back from someone.
 */
export const billingOn = (a: Holder, what?: Perk) =>
  a.plan !== undefined && (!what || (!(a.preview && SHARED.has(what)) && gated(plansOf(a), what)));

/** How much of `kind` the actor's plan gives, whether or not paid plans are on. */
export const limitOf = (a: Holder, kind: LimitKind): Limit =>
  plansOf(a).limits[kind][a.plan ?? 'free'];

/** The player's daily allowance, or null for no limit. */
export function allowance(a: Holder, kind: Allowance): number | null {
  return billingOn(a, kind) ? limitOf(a, kind) : null;
}

/** The least plan on offer that gives this actor more of `what`. */
export const upgradeFor = (a: Holder, what: Perk): PaidPlan | null =>
  billingOn(a, what) ? planFor(plansOf(a), what, a.plan) : null;

/** The least plan of any that gives more of `what` than the actor has. */
export const holderOf = (a: Holder, what: Perk): PaidPlan | null =>
  planFor(plansOf(a), what, a.plan, PAID_PLANS);

export const PLAN_NAMES: Record<Plan, string> = { free: 'Free', pro: 'Pro', max: 'Max' };

/** "Zolvery Pro" for the plan that gives this actor more of `what`. */
export const upgradeName = (a: Holder, what: Perk) => {
  const p = upgradeFor(a, what) ?? holderOf(a, what);
  return p ? `Zolvery ${PLAN_NAMES[p]}` : 'a paid plan';
};

/** How much of `kind` the plan that gives this actor more of `what` includes. */
export const upgradeLimit = (a: Holder, what: Perk, kind: LimitKind): Limit =>
  plansOf(a).limits[kind][upgradeFor(a, what) ?? holderOf(a, what) ?? a.plan ?? 'free'];

export const planNeeded = (e: Entitlement, a: Holder = {}) => {
  const p = holderOf(a, e);
  return p ? `That comes with Zolvery ${PLAN_NAMES[p]}` : 'That comes with a paid plan';
};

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
  /** The plans in force. Absent means the defaults. */
  plans?: PlanConfig;
}

/** `GET /api/billing/games` and `POST /api/billing/games/:slug`, while `dailyGames` is limited. */
export interface GamesToday {
  day: string;
  /** Slugs of the games started today. */
  played: string[];
  most: number;
}

/** Whether starting `game` counts toward `dailyGames`. Private games never do. */
export const countsGame = (a: Holder, game: { private?: true }, daily = false) =>
  allowance(a, 'dailyGames') !== null && !game.private && (!daily || plansOf(a).dailiesCount);

/** Why another game can't start today. Refusals have `code: 'games'`. */
export const gamesUsedUp = (most: number) =>
  `You've played ${most === 1 ? '1 game' : `${most} different games`} today. You can keep playing ${most === 1 ? 'it' : 'those'}, and play others tomorrow.`;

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
