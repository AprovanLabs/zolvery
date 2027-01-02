// What each plan includes. Remote config can change it while the server runs.
import type { PaidPlan, Plan } from './billing';
import { type FlagClient, reachCovers, reachText, readReach } from './flags';

const ORDER: readonly Plan[] = ['free', 'pro', 'max'];
const PAID: readonly PaidPlan[] = ['pro', 'max'];

/**
 * Everything a plan can hold back, with the least plan that includes it by default.
 * `free` gives it to everyone, visitors too.
 */
export const ENTITLEMENTS = {
  /** Playing every past day of a game, however old. */
  'archive.full': 'pro',
  /** Keeping games on this device and playing them without a connection. */
  'game.offline': 'free',
  /** Looking for other players to be seated with. */
  'table.seek': 'free',
  /** Having Zolvery's server run one's casual tables and keep their secrets, and staying off direct connections. */
  'table.private': 'pro',
  /** Making games and daily puzzles with AI, paid for with monthly credits. Counts only while billing is on. */
  'ai.credits': 'max',
} as const satisfies Record<string, Plan>;
export type Entitlement = keyof typeof ENTITLEMENTS;

export const isEntitlement = (a: unknown): a is Entitlement =>
  typeof a === 'string' && Object.hasOwn(ENTITLEMENTS, a);

/** Entitlements that cost money to use, so only a paid plan includes them. */
const COSTLY: ReadonlySet<Entitlement> = new Set(['ai.credits']);

/** A number of something, or null for no limit. */
export type Limit = number | null;

/** How much of something each plan gives. */
export const LIMITS = {
  /** Different games one player may start in a day. Playing one again is free. */
  dailyGames: { free: null, pro: null, max: null },
  /** Server-run matches at tables the player opened, in a day. */
  tableMatches: { free: 20, pro: 100, max: 100 },
  /** Ranked solo matches and replays the player starts in a day. Today's dailies don't count. */
  serverMatches: { free: 100, pro: 300, max: 300 },
  /** Past days of a game open without `archive.full`. */
  archiveDays: { free: 7, pro: 7, max: 7 },
  /** AI credits given each month with `ai.credits`. Unused ones expire when the next month's arrive. */
  aiCredits: { free: 0, pro: 500, max: 500 },
  /** The most AI credits one account may spend in a day. */
  aiDailyCredits: { free: 0, pro: 150, max: 150 },
} as const satisfies Record<string, Record<Plan, Limit>>;
export type LimitKind = keyof typeof LIMITS;

/** Limits counted over one day. */
export const ALLOWANCES = ['dailyGames', 'tableMatches', 'serverMatches'] as const;
export type Allowance = (typeof ALLOWANCES)[number];

export const isAllowance = (k: unknown): k is Allowance => ALLOWANCES.includes(k as Allowance);

/** The bounds of each limit. `open` allows null. */
const BOUNDS: Record<LimitKind, { least: number; most: number; open?: true }> = {
  dailyGames: { least: 1, most: 200, open: true },
  tableMatches: { least: 1, most: 10_000, open: true },
  serverMatches: { least: 1, most: 10_000, open: true },
  archiveDays: { least: 0, most: 3650 },
  aiCredits: { least: 0, most: 5000 },
  aiDailyCredits: { least: 0, most: 2000 },
};

/** Places where players hear about a plan. `false` in config keeps one quiet. */
export const UPSELLS = ['archive', 'result', 'games', 'offline', 'seek'] as const;
export type Upsell = (typeof UPSELLS)[number];

/** Where the gates in `PLACED` and the offers in `UPSELLS` may apply. */
export const PLAN_PLACES = ['web', 'ios-internal', 'android-internal'] as const;

/** The plans in force. */
export interface PlanConfig {
  /** The places, among `PLAN_PLACES`, where `PLACED` gates and `UPSELLS` apply. */
  where: string[];
  /** Paid plans offered, from least to most. Holders of others keep them. */
  shown: PaidPlan[];
  /** Paid plans shown as coming later, which nobody can buy yet. */
  soon: PaidPlan[];
  /** The plan the plans page puts forward. */
  featured: PaidPlan | null;
  /** The least plan that includes each entitlement. */
  features: Record<Entitlement, Plan>;
  limits: Record<LimitKind, Record<Plan, Limit>>;
  /** Whether today's daily puzzles count toward `dailyGames`. */
  dailiesCount: boolean;
  upsells: Record<Upsell, boolean>;
}

const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];

export const DEFAULT_PLANS: PlanConfig = {
  where: [...PLAN_PLACES],
  shown: [...PAID],
  soon: [],
  featured: 'pro',
  features: { ...ENTITLEMENTS },
  limits: Object.fromEntries(
    keys(LIMITS).map((k) => [k, { ...LIMITS[k] }]),
  ) as PlanConfig['limits'],
  dailiesCount: false,
  upsells: Object.fromEntries(UPSELLS.map((u) => [u, true])) as PlanConfig['upsells'],
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

class Bad extends Error {}
const bad = (why: string): never => {
  throw new Bad(why);
};

function only(v: unknown, at: string, known: readonly string[]): Record<string, unknown> {
  if (!isObject(v)) return bad(`${at} must be an object.`);
  for (const k of Object.keys(v))
    if (!known.includes(k)) bad(`${at} has no "${k.slice(0, 40)}". Use ${known.join(', ')}.`);
  return v;
}

function paidList(v: unknown, at: string): PaidPlan[] {
  if (!Array.isArray(v) || !v.every((p) => PAID.includes(p)))
    return bad(`${at} is a list of ${PAID.join(' and ')}.`);
  return PAID.filter((p) => v.includes(p));
}

const size = (l: Limit) => l ?? Infinity;

function read(raw: unknown): PlanConfig {
  const o = only(raw, 'The config', keys(DEFAULT_PLANS));
  const c: PlanConfig = structuredClone(DEFAULT_PLANS);
  if (o.where !== undefined) {
    if (!Array.isArray(o.where)) bad('where is a list of places.');
    c.where = [
      ...new Set(
        (o.where as unknown[]).map((w) => {
          const r = readReach(w);
          if (!r) return bad(`where takes ${PLAN_PLACES.join(', ')}.`);
          if (r.platform !== 'web' && !r.channel)
            bad(
              'App store builds need in-app purchase first. Use web, ios-internal, or android-internal.',
            );
          return reachText(r);
        }),
      ),
    ];
  }
  if (o.shown !== undefined) c.shown = paidList(o.shown, 'shown');
  if (o.soon !== undefined) c.soon = paidList(o.soon, 'soon');
  const both = c.soon.find((p) => c.shown.includes(p));
  if (both) bad(`${both} can't be in both shown and soon.`);
  if (o.featured !== undefined) {
    if (o.featured !== null && !PAID.includes(o.featured as PaidPlan))
      bad('featured is pro, max, or null.');
    c.featured = o.featured as PaidPlan | null;
  } else if (c.featured && !c.shown.includes(c.featured)) c.featured = c.shown[0] ?? null;

  if (o.features !== undefined)
    for (const [k, v] of Object.entries(only(o.features, 'features', keys(ENTITLEMENTS)))) {
      const e = k as Entitlement;
      if (!ORDER.includes(v as Plan)) bad(`features.${e} is free, pro, or max.`);
      if (v === 'free' && COSTLY.has(e)) bad(`${e} needs a paid plan.`);
      c.features[e] = v as Plan;
    }

  if (o.limits !== undefined)
    for (const [k, v] of Object.entries(only(o.limits, 'limits', keys(LIMITS)))) {
      const kind = k as LimitKind;
      const b = BOUNDS[kind];
      const given = only(v, `limits.${kind}`, ORDER);
      let carried: Limit | undefined;
      for (const p of ORDER) {
        if (given[p] !== undefined) {
          const n = given[p];
          const fits = Number.isInteger(n) && (n as number) >= b.least && (n as number) <= b.most;
          if (!fits && !(n === null && b.open))
            bad(
              `limits.${kind}.${p} is a whole number from ${b.least} to ${b.most}${b.open ? ', or null for no limit' : ''}.`,
            );
          carried = n as Limit;
          c.limits[kind][p] = carried;
        } else if (carried !== undefined) {
          // A plan left out gets at least what the one below it was given.
          const had = c.limits[kind][p];
          c.limits[kind][p] = size(carried) > size(had) ? carried : had;
        }
      }
      for (let i = 1; i < ORDER.length; i++)
        if (size(c.limits[kind][ORDER[i]]) < size(c.limits[kind][ORDER[i - 1]]))
          bad(`limits.${kind}.${ORDER[i]} can't be less than ${ORDER[i - 1]}'s.`);
    }

  if (o.dailiesCount !== undefined) {
    if (typeof o.dailiesCount !== 'boolean') bad('dailiesCount is true or false.');
    c.dailiesCount = o.dailiesCount as boolean;
  }
  if (o.upsells !== undefined)
    for (const [k, v] of Object.entries(only(o.upsells, 'upsells', UPSELLS))) {
      if (typeof v !== 'boolean') bad(`upsells.${k} is true or false.`);
      c.upsells[k as Upsell] = v as boolean;
    }
  return c;
}

/**
 * Reads config laid over the defaults. Anything left out keeps its default.
 * Returns why it can't be used, so a mistake never half applies.
 */
export function readPlanConfig(raw: unknown): { config: PlanConfig } | { refused: string } {
  try {
    return { config: read(raw) };
  } catch (e) {
    if (e instanceof Bad) return { refused: e.message };
    throw e;
  }
}

const rank = (p: Plan) => ORDER.indexOf(p);

/** Whether `plan` includes the entitlement under this config. */
export const planIncludes = (plan: Plan, e: Entitlement, c: PlanConfig = DEFAULT_PLANS) =>
  rank(plan) >= rank(c.features[e]);

/** Whether something is held back from anyone under this config. */
export const gated = (c: PlanConfig, what: Entitlement | Allowance) =>
  isAllowance(what) ? c.limits[what].free !== null : c.features[what] !== 'free';

/**
 * The least paid plan above `from` that gives more of `what`, among `among`.
 * Null when none does.
 */
export function planFor(
  c: PlanConfig,
  what: Entitlement | Allowance,
  from: Plan = 'free',
  among: readonly PaidPlan[] = c.shown,
): PaidPlan | null {
  const more = (p: PaidPlan) =>
    isAllowance(what)
      ? size(c.limits[what][p]) > size(c.limits[what][from])
      : !planIncludes(from, what, c) && planIncludes(p, what, c);
  return PAID.find((p) => rank(p) > rank(from) && among.includes(p) && more(p)) ?? null;
}

/** Every paid plan, for asking what any plan gives. */
export const PAID_PLANS = PAID;

/**
 * Gates kept to the places in `where`. Elsewhere, as in app store builds, they hold
 * nothing back.
 */
export const PLACED = ['game.offline', 'table.seek', 'dailyGames'] as const;

export const plansReach = (c: PlanConfig, client: FlagClient) =>
  reachCovers(
    c.where.flatMap((w) => readReach(w) ?? []),
    client,
  );

/** The plans as they apply outside `where`. */
export function plansElsewhere(c: PlanConfig): PlanConfig {
  const out = structuredClone(c);
  for (const g of PLACED)
    if (isAllowance(g)) out.limits[g] = { free: null, pro: null, max: null };
    else out.features[g] = 'free';
  for (const u of UPSELLS) out.upsells[u] = false;
  return out;
}
