// Paid plans and what each includes. Ask `can()` whether a player has an entitlement.
import { safeNext } from './accounts';

/** Plans from least to most. Each includes everything below it. */
export const PLANS = ['free', 'pro', 'max'] as const;
export type Plan = (typeof PLANS)[number];
export type PaidPlan = Exclude<Plan, 'free'>;

export const isPlan = (p: unknown): p is Plan => PLANS.includes(p as Plan);
export const isPaidPlan = (p: unknown): p is PaidPlan => isPlan(p) && p !== 'free';
export const planRank = (p: Plan) => PLANS.indexOf(p);

/** What paid plans open, with the least plan that includes it. */
export const ENTITLEMENTS = {
  /** Playing every past day of a game, however old. */
  'archive.full': 'pro',
  /** Having Zolvery's server run one's casual tables and keep their secrets, and staying off direct connections. */
  'table.private': 'pro',
  /** Making games and daily puzzles with AI, paid for with monthly credits. Counts only while billing is on. */
  'ai.credits': 'max',
} as const satisfies Record<string, PaidPlan>;
export type Entitlement = keyof typeof ENTITLEMENTS;

export const isEntitlement = (a: unknown): a is Entitlement =>
  typeof a === 'string' && Object.hasOwn(ENTITLEMENTS, a);

export const planIncludes = (plan: Plan, e: Entitlement) =>
  planRank(plan) >= planRank(ENTITLEMENTS[e]);

/** Past days of a game everyone may play while billing is on. */
export const FREE_ARCHIVE_DAYS = 7;

/** How much of something one player may start in a day. */
export const ALLOWANCES = {
  /** Server-run matches at tables the player opened. */
  tableMatches: { free: 20, paid: 100 },
  /** Ranked solo matches and replays the player starts. Today's dailies don't count. */
  serverMatches: { free: 100, paid: 300 },
} as const;
export type Allowance = keyof typeof ALLOWANCES;

/** AI credits that come with `ai.credits`. One credit pays for half a cent of model use. */
export const AI_CREDITS = {
  /** Given each month. Unused ones expire when the next month's arrive. */
  month: 500,
  /** The most one account may spend in a day. */
  day: 150,
} as const;

interface Holder {
  plan?: Plan;
  preview?: true;
}

/** What several players share, so it waits until paid plans are on for everyone. */
export const SHARED: ReadonlySet<Entitlement | Allowance> = new Set([
  'table.private',
  'tableMatches',
]);

/**
 * Whether paid plans are in force for this actor. With `what`, whether that
 * entitlement or allowance is.
 */
export const billingOn = (a: Holder, what?: Entitlement | Allowance) =>
  a.plan !== undefined && !(a.preview && what && SHARED.has(what));

/** The player's daily allowance, or null for no limit while billing is off. */
export function allowance(a: Holder, kind: Allowance): number | null {
  if (!billingOn(a, kind)) return null;
  return isPaidPlan(a.plan) ? ALLOWANCES[kind].paid : ALLOWANCES[kind].free;
}

export const PLAN_NAMES: Record<Plan, string> = { free: 'Free', pro: 'Pro', max: 'Max' };

export const planNeeded = (e: Entitlement) =>
  `That comes with Zolvery ${PLAN_NAMES[ENTITLEMENTS[e]]}`;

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
