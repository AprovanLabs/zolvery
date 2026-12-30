// Paid plans and what each includes. Ask `can()` whether a player has an entitlement.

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
  /** Having Zolvery's server run one's casual tables, and staying off direct connections. */
  'table.private': 'pro',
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
  /** Every match the server runs for the player. */
  serverMatches: { free: 100, paid: 300 },
} as const;
export type Allowance = keyof typeof ALLOWANCES;

interface Holder {
  plan?: Plan;
}

/** Whether paid plans are in force on this server. */
export const billingOn = (a: Holder) => a.plan !== undefined;

/** The player's daily allowance, or null for no limit while billing is off. */
export function allowance(a: Holder, kind: Allowance): number | null {
  if (a.plan === undefined) return null;
  return isPaidPlan(a.plan) ? ALLOWANCES[kind].paid : ALLOWANCES[kind].free;
}

export const PLAN_NEEDED = 'That comes with Zolvery Pro';
