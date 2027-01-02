// Which entitlements the plans page compares. Their words come from the registry.
import {
  type Actor,
  describeGrant,
  ENTITLEMENT_IDS,
  type Entitlement,
  givesMore,
  grantedBy,
  hasAny,
  inForce,
  isEntitlement,
  isProvided,
  PLAN_NAMES,
  type Plan,
  type PlanConfig,
  parentOf,
  planRank,
  specOf,
} from 'zolvery/platform';
import type { IconName } from '../app/icons';
import { PLATFORM } from '../app/shell';

/** What one plan has of a perk: yes, no, or an amount. */
export type Cell = boolean | string;

export interface PerkRow {
  id: Entitlement | 'today' | 'games' | 'ads';
  icon: IconName;
  /** The row's name in the comparison. */
  label: string;
  cell(plan: Plan): Cell;
  /** How a plan that adds this perk over `from` puts it. */
  title(plan: Plan, from?: Plan): string;
  about(plan: Plan, from?: Plan): string;
  /** How the free plan puts what it has. */
  free?: string;
}

const always = (
  id: PerkRow['id'],
  icon: IconName,
  label: string,
  free: string,
  v: Cell = true,
) => ({
  id,
  icon,
  label,
  cell: () => v,
  title: () => label,
  about: () => '',
  free,
});

const root = (e: Entitlement): Entitlement => {
  const p = parentOf(e);
  return p ? root(p) : e;
};

/** Whether the plans page speaks of this entitlement. Phone apps leave out making games. */
export const listed = (c: PlanConfig, e: Entitlement) =>
  isProvided(c, e) && !(PLATFORM && root(e) === 'ai.credits');

/** Every perk worth comparing among `plans`, in the order shown. */
export function perkRows(c: PlanConfig, actor: Actor, plans: readonly Plan[]): PerkRow[] {
  const who = { ...actor, plan: actor.plan ?? 'free' };
  /** Whether some plan gives more of it than a lower one does on its own. */
  const differs = (e: Entitlement) => {
    const p = parentOf(e);
    return plans.some((a, i) =>
      plans.slice(i + 1).some((b) => (!p || hasAny(grantedBy(c, a, p))) && givesMore(c, e, b, a)),
    );
  };
  const rows: PerkRow[] = [
    always('today', 'grid', "Today's daily puzzles", "All of today's daily puzzles"),
  ];
  for (const e of ENTITLEMENT_IDS) {
    const s = specOf(e);
    if (s.quiet || s.within || !listed(c, e) || !inForce(who, e) || !differs(e)) {
      if (e === 'games.daily')
        rows.push(
          always('games', 'play', 'Games to play', 'As many games as you like', 'Unlimited'),
        );
      continue;
    }
    rows.push({
      id: e,
      icon: s.icon,
      label: s.label,
      cell: (p) => describeGrant(c, p, e).cell,
      title: (p, from) => describeGrant(c, p, e, from).title,
      about: (p, from) => describeGrant(c, p, e, from).about,
      free: hasAny(grantedBy(c, 'free', e)) ? describeGrant(c, 'free', e).free : undefined,
    });
  }
  rows.push(always('ads', 'block', 'No ads', 'No ads'));
  return rows;
}

/** The perks `plan` adds over `below`. */
export const added = (c: PlanConfig, rows: PerkRow[], plan: Plan, below: Plan = 'free') =>
  planRank(plan) <= planRank(below)
    ? []
    : rows.filter((r) => {
        if (!isEntitlement(r.id) || !givesMore(c, r.id, plan, below)) return false;
        const p = parentOf(r.id);
        return !p || hasAny(grantedBy(c, below, p));
      });

export const over = (below: Plan) => `Everything in ${PLAN_NAMES[below]}, plus`;
