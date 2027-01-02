// What each plan includes. Remote config bundles entitlements into tiers while the server runs.
import { number, plural } from '../browse/words';
import {
  type AllowanceSpec,
  ENTITLEMENTS,
  type EntitlementSpec,
  type Granted,
  type Limit,
} from './entitlements';
import { type FlagClient, reachCovers, reachText, readReach } from './flags';

/** Plans from least to most. Each includes everything below it. */
export const PLANS = ['free', 'pro', 'max'] as const;
export type Plan = (typeof PLANS)[number];
export type PaidPlan = Exclude<Plan, 'free'>;

export const isPlan = (p: unknown): p is Plan => PLANS.includes(p as Plan);
export const isPaidPlan = (p: unknown): p is PaidPlan => isPlan(p) && p !== 'free';
export const planRank = (p: Plan) => PLANS.indexOf(p);
export const PAID_PLANS: readonly PaidPlan[] = PLANS.filter(isPaidPlan);
export const PLAN_NAMES: Record<Plan, string> = { free: 'Free', pro: 'Pro', max: 'Max' };
/** "Zolvery Pro". */
export const planName = (p: Plan | null) => (p ? `Zolvery ${PLAN_NAMES[p]}` : 'a paid plan');

type Registry = typeof ENTITLEMENTS;
export type Entitlement = keyof Registry;
export type FeatureGate = {
  [K in Entitlement]: Registry[K]['kind'] extends 'feature' ? K : never;
}[Entitlement];
export type Allowance = Exclude<Entitlement, FeatureGate>;
/** What one plan gives of everything. */
export type Grants = { [K in Entitlement]: K extends FeatureGate ? boolean : Limit };

export const ENTITLEMENT_IDS = Object.keys(ENTITLEMENTS) as Entitlement[];
export const isEntitlement = (a: unknown): a is Entitlement =>
  typeof a === 'string' && Object.hasOwn(ENTITLEMENTS, a);
export const specOf = (e: Entitlement): EntitlementSpec => ENTITLEMENTS[e];
export const isAllowance = (e: unknown): e is Allowance =>
  isEntitlement(e) && ENTITLEMENTS[e].kind === 'allowance';
export const ALLOWANCES = ENTITLEMENT_IDS.filter(isAllowance);
export const allowanceSpec = (e: Allowance) => ENTITLEMENTS[e] as AllowanceSpec;
/** The entitlement this one comes with. */
export const parentOf = (e: Entitlement) => specOf(e).needs as Entitlement | undefined;

const size = (g: Granted) => (g === null ? Infinity : Number(g));
/** Whether a grant gives anything at all. */
export const hasAny = (g: Granted) => size(g) > 0;
const nothing = (e: Entitlement): Granted => (isAllowance(e) ? 0 : false);
/** What everyone has while paid plans hold nothing back. */
export const unheldGrant = (e: Entitlement): Granted =>
  isAllowance(e) ? (allowanceSpec(e).usual ?? null) : true;

type Loose = Record<Entitlement, Granted>;
const grantsFrom = (of: (e: Entitlement) => Granted) =>
  Object.fromEntries(ENTITLEMENT_IDS.map((e) => [e, of(e)])) as Grants;

/** `on` is offered, `soon` is shown as coming later, and `off` is kept only by its holders. */
export type TierStatus = 'on' | 'soon' | 'off';

export interface Tier {
  status: TierStatus;
  /** Who the plan is for, in a line. */
  pitch: string;
  grants: Grants;
}

/** Offers to upgrade that settings can change: one for each entitlement, and `result` after games. */
export type Upsell = Entitlement | 'result';

/** Where gates that don't apply everywhere, and optional offers, may apply. */
export const PLAN_PLACES = ['web', 'ios-internal', 'android-internal'] as const;

/** The plans in force. */
export interface PlanConfig {
  /** The places, among `PLAN_PLACES`, where every gate and offer applies. */
  where: string[];
  tiers: Record<Plan, Tier>;
  /** The plan the plans page puts forward. */
  featured: PaidPlan | null;
  /** Whether today's daily puzzles count toward `games.daily`. */
  dailiesCount: boolean;
  /** False keeps an offer quiet. Text replaces its words. */
  upsells: Partial<Record<Upsell, boolean | string>>;
  /** Entitlements this server doesn't provide to the reader. */
  absent?: Entitlement[];
}

const PITCH: Record<Plan, string> = {
  free: 'Everything you need for a daily habit.',
  pro: 'For players who want more than today.',
  max: 'For players with game ideas of their own.',
};

/** Takes away what depends on something missing. Parents come before what needs them. */
function settle(g: Loose): Grants {
  const out = { ...g };
  for (const e of ENTITLEMENT_IDS) {
    const p = parentOf(e);
    if (p && !hasAny(out[p])) out[e] = nothing(e);
  }
  return out as Grants;
}

const defaults = (p: Plan) => grantsFrom((e) => specOf(e).grants[planRank(p)]) as Loose;

export const DEFAULT_PLANS: PlanConfig = {
  where: [...PLAN_PLACES],
  tiers: Object.fromEntries(
    PLANS.map((p) => [p, { status: 'on', pitch: PITCH[p], grants: settle(defaults(p)) }]),
  ) as Record<Plan, Tier>,
  featured: 'pro',
  dailiesCount: false,
  upsells: {},
};

/** The paid plans with this status, from least to most. */
export const plansWith = (c: PlanConfig, status: TierStatus) =>
  PAID_PLANS.filter((p) => c.tiers[p].status === status);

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

const words = (v: unknown, at: string, most: number) =>
  typeof v === 'string' && v.trim() && v.length <= most
    ? v.trim()
    : bad(`${at} is text of up to ${most} characters.`);

const yesNo = (v: unknown, at: string) =>
  typeof v === 'boolean' ? v : bad(`${at} is true or false.`);

function readGrant(e: Entitlement, v: unknown, at: string, p: Plan): Granted {
  const s = specOf(e);
  if (s.kind === 'feature') return yesNo(v, at);
  if (v === null && s.open) return null;
  if (!Number.isInteger(v) || (v as number) < s.least || (v as number) > s.most)
    return bad(
      `${at} is a whole number from ${s.least} to ${s.most}${s.open ? ', or null for no limit' : ''}.`,
    );
  if (s.paid && p === 'free' && v !== 0) bad(`${e} needs a paid plan.`);
  return v as number;
}

function read(raw: unknown): PlanConfig {
  const o = only(raw, 'The config', ['where', 'tiers', 'featured', 'dailiesCount', 'upsells']);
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

  const tiers = o.tiers === undefined ? {} : only(o.tiers, 'tiers', PLANS);
  const carried = new Map<Entitlement, Granted>();
  let below: Loose | undefined;
  for (const [i, p] of PLANS.entries()) {
    const at = `tiers.${p}`;
    const t =
      tiers[p] === undefined
        ? {}
        : only(tiers[p], at, p === 'free' ? ['pitch', 'grants'] : ['status', 'pitch', 'grants']);
    if (t.status !== undefined) {
      if (!['on', 'soon', 'off'].includes(t.status as string))
        bad(`${at}.status is on, soon, or off.`);
      c.tiers[p].status = t.status as TierStatus;
    }
    if (t.pitch !== undefined) c.tiers[p].pitch = words(t.pitch, `${at}.pitch`, 80);
    const asked = t.grants === undefined ? {} : only(t.grants, `${at}.grants`, ENTITLEMENT_IDS);
    const g = defaults(p);
    for (const e of ENTITLEMENT_IDS) {
      const low = carried.get(e);
      const parent = parentOf(e);
      // What the plan below lacks altogether bounds nothing here.
      const bound = below && (!parent || hasAny(below[parent])) ? below[e] : undefined;
      if (asked[e] !== undefined) {
        g[e] = readGrant(e, asked[e], `${at}.grants.${e}`, p);
        carried.set(e, g[e]);
      } else if (low !== undefined && size(low) > size(g[e])) {
        // A plan left out gets at least what the one below it was given.
        g[e] = low;
      }
      if (bound !== undefined && size(g[e]) < size(bound))
        bad(`${at}.grants.${e} can't be less than ${PLANS[i - 1]}'s.`);
    }
    c.tiers[p].grants = settle(g);
    below = c.tiers[p].grants;
  }

  const on = plansWith(c, 'on');
  if (o.featured !== undefined) {
    if (o.featured !== null && !isPaidPlan(o.featured)) bad('featured is pro, max, or null.');
    c.featured = o.featured as PaidPlan | null;
  } else if (c.featured && !on.includes(c.featured)) c.featured = on[0] ?? null;

  if (o.dailiesCount !== undefined) c.dailiesCount = yesNo(o.dailiesCount, 'dailiesCount');
  if (o.upsells !== undefined)
    for (const [k, v] of Object.entries(
      only(o.upsells, 'upsells', [...ENTITLEMENT_IDS, 'result']),
    )) {
      const at = `upsells.${k}`;
      c.upsells[k as Upsell] =
        typeof v === 'boolean' || k === 'result' ? yesNo(v, at) : words(v, at, 160);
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

/** What `plan` gives of an entitlement under this config. */
export const grantedBy = <E extends Entitlement>(c: PlanConfig, plan: Plan, e: E): Grants[E] =>
  c.tiers[plan].grants[e];

/** Whether `plan` gives any of the entitlement under this config. */
export const planIncludes = (plan: Plan, e: Entitlement, c: PlanConfig = DEFAULT_PLANS) =>
  hasAny(grantedBy(c, plan, e));

/** Whether something is held back from anyone under this config. */
export const gated = (c: PlanConfig, e: Entitlement) =>
  size(grantedBy(c, 'free', e)) < size(unheldGrant(e));

/** Whether `plan` gives more of something than `from` does. */
export const givesMore = (c: PlanConfig, e: Entitlement, plan: Plan, from: Plan) =>
  size(grantedBy(c, plan, e)) > size(grantedBy(c, from, e));

/**
 * The least paid plan above `from` that gives more of `what`, among `among`.
 * Null when none does.
 */
export const planFor = (
  c: PlanConfig,
  what: Entitlement,
  from: Plan = 'free',
  among: readonly PaidPlan[] = plansWith(c, 'on'),
): PaidPlan | null =>
  PAID_PLANS.find(
    (p) => planRank(p) > planRank(from) && among.includes(p) && givesMore(c, what, p, from),
  ) ?? null;

export const plansReach = (c: PlanConfig, client: FlagClient) =>
  reachCovers(
    c.where.flatMap((w) => readReach(w) ?? []),
    client,
  );

const everywhere = (e: Entitlement): boolean => {
  const p = parentOf(e);
  return !!specOf(e).everywhere || (!!p && everywhere(p));
};

/** The plans as they apply outside `where`. */
export function plansElsewhere(c: PlanConfig): PlanConfig {
  const out = structuredClone(c);
  for (const p of PLANS) {
    const g = { ...out.tiers[p].grants } as Loose;
    for (const e of ENTITLEMENT_IDS) if (!everywhere(e)) g[e] = unheldGrant(e);
    out.tiers[p].grants = settle(g);
  }
  out.upsells = Object.fromEntries([...ENTITLEMENT_IDS, 'result'].map((u) => [u, false]));
  return out;
}

/** Whether this server provides the entitlement to the reader. */
export const isProvided = (c: PlanConfig, e: Entitlement): boolean => {
  const p = parentOf(e);
  return !c.absent?.includes(e) && (!p || isProvided(c, p));
};

/** What of an actor decides their entitlements. */
export interface PlanHolder {
  plan?: Plan;
  preview?: true;
  plans?: PlanConfig;
}

/** The plans in force for this actor. */
export const plansOf = (a: PlanHolder): PlanConfig => a.plans ?? DEFAULT_PLANS;

/** Whether paid plans decide this entitlement for the actor. */
export const inForce = (a: PlanHolder, e: Entitlement) =>
  a.plan !== undefined && !(a.preview && specOf(e).shared);

/**
 * Whether paid plans are in force for this actor. With `what`, whether that
 * entitlement holds anything back from someone.
 */
export const billingOn = (a: PlanHolder, what?: Entitlement) =>
  what ? inForce(a, what) && gated(plansOf(a), what) : a.plan !== undefined;

/** What the actor has of an entitlement. */
export const grantOf = <E extends Entitlement>(a: PlanHolder, e: E): Grants[E] =>
  inForce(a, e) ? grantedBy(plansOf(a), a.plan!, e) : (unheldGrant(e) as Grants[E]);

/** The player's allowance, or null for no limit. */
export const allowance = (a: PlanHolder, kind: Allowance): Limit => grantOf(a, kind);

/** The least plan on offer that gives this actor more of `what`. */
export const upgradeFor = (a: PlanHolder, what: Entitlement): PaidPlan | null =>
  inForce(a, what) && isProvided(plansOf(a), what) ? planFor(plansOf(a), what, a.plan) : null;

/** The least plan of any that gives more of `what` than the actor has. */
export const holderOf = (a: PlanHolder, what: Entitlement): PaidPlan | null =>
  inForce(a, what) ? planFor(plansOf(a), what, a.plan, PAID_PLANS) : null;

/** "Zolvery Pro" for the plan that gives this actor more of `what`. */
export const upgradeName = (a: PlanHolder, what: Entitlement) =>
  planName(upgradeFor(a, what) ?? holderOf(a, what));

export const planNeeded = (e: Entitlement, a: PlanHolder = {}) =>
  `That comes with ${planName(holderOf(a, e))}`;

/** Whether settings let an optional offer show. */
export const upsellOn = (a: PlanHolder, u: Upsell) => plansOf(a).upsells[u] !== false;

/** "10 games". */
export const countWords = (e: Allowance, n: number) => plural(n, ...allowanceSpec(e).unit);

/** "10 games a day", or "Unlimited". */
export function amountWords(e: Allowance, n: Limit) {
  const s = allowanceSpec(e);
  if (n === null) return s.all?.cell ?? 'Unlimited';
  return `${countWords(e, n)}${s.per ? ` a ${s.per}` : ''}`;
}

/** Fills in words about `plan` giving `g` of an entitlement. */
function fill(
  text: string,
  e: Entitlement,
  g: Granted,
  o: { plan?: Plan | null; had?: Granted; grants?: Grants } = {},
) {
  return text.replace(/\{([a-z.]+)\}/g, (whole, k: string) => {
    if (k === 'plan') return planName(o.plan ?? null);
    if (isAllowance(k) && o.grants) {
      const v = o.grants[k];
      return v === null ? 'unlimited' : number.format(v);
    }
    if (k === 'had') return typeof o.had === 'number' ? number.format(o.had) : whole;
    if (g === null && (k === 'amount' || k === 'count' || k === 'n')) return 'unlimited';
    if (typeof g !== 'number' || !isAllowance(e)) return whole;
    if (k === 'n') return number.format(g);
    if (k === 'count') return countWords(e, g);
    if (k === 'amount') return amountWords(e, g);
    return whole;
  });
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** How `plan` puts what it gives of an entitlement over `from`. */
export function describeGrant(c: PlanConfig, plan: Plan, e: Entitlement, from: Plan = 'free') {
  const s = specOf(e);
  const grants = c.tiers[plan].grants;
  const g = grants[e];
  const had = grantedBy(c, from, e);
  const say = (t: string) => capital(fill(t, e, g, { plan, had, grants }));
  if (s.kind === 'feature')
    return {
      title: say(s.title ?? s.label),
      about: say(s.about),
      cell: g as string | boolean,
      free: s.label,
    };
  const n = g as Limit;
  const all = n === null ? (s.all ?? {}) : null;
  const title = all
    ? (all.title ?? `Unlimited ${s.unit[1]}`)
    : s.opens && hasAny(had)
      ? '{amount}'
      : (s.title ?? '{amount}');
  return {
    title: say(title),
    about: say(all?.about ?? s.about),
    cell: (n === 0 ? false : all ? (all.cell ?? 'Unlimited') : say(s.cell ?? '{n}')) as
      | string
      | boolean,
    free: say(all ? title : (s.free ?? '{amount}')),
  };
}

/** Names the use of an allowance: "Games today". */
export function usageWords(e: Allowance) {
  const { label, per } = allowanceSpec(e);
  if (!per) return label;
  const what = label.replace(/ a (day|month)$/, '');
  return `${what} ${per === 'day' ? 'today' : 'this month'}`;
}

/** Why no more of an allowance is left. */
export function usedUpWords(e: Allowance, most: number) {
  const s = allowanceSpec(e);
  const usual = s.per
    ? `You've used ${s.per === 'day' ? "today's" : "this month's"} {count}.`
    : 'You can keep up to {count}. Remove one first.';
  return fill(s.full ?? usual, e, most);
}

/** What is left of an allowance: "You can start 2 more games today." */
export function leftWords(e: Allowance, left: number, most: number) {
  const s = allowanceSpec(e);
  if (left <= 0) return usedUpWords(e, most);
  const when = s.per === 'day' ? ' today' : s.per === 'month' ? ' this month' : '';
  return `You can ${s.verb ?? 'play'} ${number.format(left)} more ${s.unit[left === 1 ? 0 : 1]}${when}.`;
}

/** An offer of the plan that gives more of something. */
export interface UpgradeOffer {
  what: Entitlement;
  /** The plan offered, or null when no plan on offer gives more. */
  plan: PaidPlan | null;
  title: string;
  about: string;
  /** One sentence offering it. */
  note: string;
  /** Set when plan settings wrote `note`. */
  custom: boolean;
  icon: EntitlementSpec['icon'];
}

/** The offer to make this actor about an entitlement, in words that follow the plans in force. */
export function upgradeOffer(a: PlanHolder, e: Entitlement): UpgradeOffer {
  const c = plansOf(a);
  const from = a.plan ?? 'free';
  // What is missing only with what it needs is offered as that.
  const p = parentOf(e);
  if (p && !hasAny(grantedBy(c, from, p))) return upgradeOffer(a, p);
  const plan = upgradeFor(a, e);
  const to = plan ?? holderOf(a, e);
  const s = specOf(e);
  const had = grantedBy(c, from, e);
  const g = to ? grantedBy(c, to, e) : had;
  const custom = c.upsells[e];
  const more = 'With {plan}, you get {amount}.';
  const usual =
    s.kind === 'feature'
      ? (s.upsell ?? `${s.label} comes with {plan}.`)
      : g === null
        ? (s.all?.upsell ?? `With {plan}, there's no limit on ${s.unit[1]}.`)
        : s.opens && hasAny(had)
          ? more
          : (s.upsell ?? more);
  const d = describeGrant(c, to ?? from, e, from);
  return {
    what: e,
    plan,
    title: d.title,
    about: d.about,
    note: capital(
      fill(typeof custom === 'string' ? custom : usual, e, g, {
        plan: to,
        had,
        grants: c.tiers[to ?? from].grants,
      }),
    ),
    custom: typeof custom === 'string',
    icon: s.icon,
  };
}

/** How much of an allowance is used. */
export interface AllowanceUsage {
  used: number;
  most: number;
  /** What was counted, where each thing counts once. */
  items?: string[];
}

export interface TierOffer extends Tier {
  plan: Plan;
  /** Whether this reader can buy it now. */
  buy: boolean;
}

/** `GET /api/entitlements`: all a client needs to know about what its player may do. */
export interface Entitlements {
  /** Whether paid plans are in force. Without them nothing is held back and `tiers` is empty. */
  on: boolean;
  plan: Plan;
  /** What this player has of each entitlement. */
  grants: Grants;
  /** Use of each counted allowance that limits this player. */
  usage: Partial<Record<Allowance, AllowanceUsage>>;
  /** The plan to offer for more of each entitlement. */
  upgrades: Partial<Record<Entitlement, PaidPlan>>;
  /** Every plan, from least to most. */
  tiers: TierOffer[];
  featured: PaidPlan | null;
  dailiesCount: boolean;
  upsells: PlanConfig['upsells'];
  absent: Entitlement[];
}

/** The entitlements of an actor, as clients are told them. */
export function entitlementsOf(
  a: PlanHolder,
  usage: Entitlements['usage'] = {},
  buy: readonly PaidPlan[] = [],
): Entitlements {
  const grants = grantsFrom((e) => grantOf(a, e));
  if (a.plan === undefined)
    return {
      on: false,
      plan: 'free',
      grants,
      usage: {},
      upgrades: {},
      tiers: [],
      featured: null,
      dailiesCount: false,
      upsells: {},
      absent: [],
    };
  const c = plansOf(a);
  const upgrades: Entitlements['upgrades'] = {};
  for (const e of ENTITLEMENT_IDS) {
    const p = upgradeFor(a, e);
    if (p) upgrades[e] = p;
  }
  return {
    on: true,
    plan: a.plan,
    grants,
    usage,
    tiers: PLANS.map((plan) => ({
      plan,
      ...c.tiers[plan],
      buy: isPaidPlan(plan) && buy.includes(plan),
    })),
    upgrades,
    featured: c.featured,
    dailiesCount: c.dailiesCount,
    upsells: c.upsells,
    absent: c.absent ?? [],
  };
}

/** The plans an answer describes, for a client to carry on its actor. */
export function plansFrom(e: Entitlements): PlanConfig {
  const tiers = { ...DEFAULT_PLANS.tiers };
  // A server of another age may leave out what this client knows.
  for (const { plan, status, pitch, grants } of e.tiers)
    if (isPlan(plan))
      tiers[plan] = { status, pitch, grants: { ...DEFAULT_PLANS.tiers[plan].grants, ...grants } };
  return {
    where: [],
    tiers,
    featured: e.featured,
    dailiesCount: e.dailiesCount,
    upsells: e.upsells,
    ...(e.absent.length ? { absent: e.absent } : {}),
  };
}
