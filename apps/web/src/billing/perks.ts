// How the plans page words what each plan includes. Everything follows the plan settings.
import {
  type Actor,
  billingOn,
  gated,
  isAllowance,
  type Limit,
  MATCHMAKING_FLAG,
  type Perk,
  PLAN_NAMES,
  type Plan,
  type PlanConfig,
  planFor,
  planIncludes,
  planRank,
} from 'zolvery/platform';
import { number, plural } from '../app/format';
import type { IconName } from '../app/icons';
import { PLATFORM } from '../app/shell';

export const PITCH: Record<Plan, string> = {
  free: 'Everything you need for a daily habit.',
  pro: 'For players who want more than today.',
  max: 'For players with game ideas of their own.',
};

/** What one plan has of a perk: yes, no, or an amount. */
export type Cell = boolean | string;

export interface PerkRow {
  id: Perk | 'today' | 'ads';
  icon: IconName;
  /** The row's name in the comparison. */
  label: string;
  cell(plan: Plan): Cell;
  /** How a plan that adds this perk puts it. */
  title(plan: Plan): string;
  about(plan: Plan): string;
  /** How the free plan puts what it has. */
  free?: string;
}

const amount = (n: Limit, unit = '') => (n === null ? 'Unlimited' : `${number.format(n)}${unit}`);
const days = (n: Limit) => (n ? `Latest ${plural(n, 'day')}` : false);

/** Every perk worth comparing among `plans`, in the order shown. */
export function perkRows(
  c: PlanConfig,
  actor: Actor,
  plans: readonly Plan[],
  flags: string[] = [],
) {
  const l = c.limits;
  const has = (e: Parameters<typeof planIncludes>[1]) => (p: Plan) => planIncludes(p, e, c);
  const differs = (k: 'dailyGames' | 'tableMatches') =>
    billingOn(actor, k) && plans.some((p) => planFor(c, k, 'free', [p as 'pro']));
  const live = (e: Perk) =>
    !isAllowance(e) &&
    gated(c, e) &&
    billingOn(actor, e) &&
    plans.some((p) => planIncludes(p, e, c));
  const rows: (PerkRow | false)[] = [
    {
      id: 'today',
      icon: 'grid',
      label: "Today's daily puzzles",
      cell: () => true,
      title: () => "Today's daily puzzles",
      about: () => '',
      free: "All of today's daily puzzles",
    },
    differs('dailyGames')
      ? {
          id: 'dailyGames',
          icon: 'play',
          label: 'Games a day',
          cell: (p) => amount(l.dailyGames[p]),
          title: (p) =>
            l.dailyGames[p] === null ? 'Unlimited gameplay' : `${l.dailyGames[p]} games a day`,
          about: (p) =>
            l.dailyGames[p] === null
              ? 'Play as many different games as you like, every day.'
              : `Play up to ${l.dailyGames[p]} different games a day. Free accounts get ${l.dailyGames.free}.`,
          free: `${plural(l.dailyGames.free!, 'game')} a day`,
        }
      : {
          id: 'dailyGames',
          icon: 'play',
          label: 'Games to play',
          cell: () => 'Unlimited',
          title: () => 'Unlimited gameplay',
          about: () => '',
          free: 'As many games as you like',
        },
    live('archive.full') && {
      id: 'archive.full',
      icon: 'clock',
      label: 'Puzzle archive',
      cell: (p) => (has('archive.full')(p) ? 'Full archive' : days(l.archiveDays[p])),
      title: () => 'The full archive',
      about: () => 'Catch up on any past daily puzzle, whenever you like.',
      free: l.archiveDays.free
        ? `The last ${plural(l.archiveDays.free, 'day')} of puzzles`
        : undefined,
    },
    live('game.offline') && {
      id: 'game.offline',
      icon: 'download',
      label: 'Offline play',
      cell: has('game.offline'),
      title: () => 'Play offline',
      about: () => 'Save games to your device and play on a plane, a train, or anywhere else.',
    },
    live('table.seek') &&
      flags.includes(MATCHMAKING_FLAG) && {
        id: 'table.seek',
        icon: 'people',
        label: 'Find players',
        cell: has('table.seek'),
        title: () => 'Find players',
        about: () => 'Get matched with other players when nobody you know is around.',
      },
    live('table.private') && {
      id: 'table.private',
      icon: 'shield',
      label: 'Private tables',
      cell: has('table.private'),
      title: () => 'Private tables',
      about: () =>
        "Tables you open run on Zolvery's server, keeping hidden cards and IP addresses private. At other tables you can hide your own.",
    },
    differs('tableMatches') && {
      id: 'tableMatches',
      icon: 'trophy',
      label: 'Hosted online games a day',
      cell: (p) => amount(l.tableMatches[p]),
      title: (p) =>
        l.tableMatches[p] === null
          ? 'Unlimited hosted games'
          : `Host ${l.tableMatches[p]} online games a day`,
      about: () => 'Counted when you start a ranked or unhurried game. Joining one is always free.',
    },
    live('ai.credits') &&
      !PLATFORM && {
        id: 'ai.credits',
        icon: 'spark',
        label: 'AI credits a month',
        cell: (p) => (has('ai.credits')(p) ? number.format(l.aiCredits[p]!) : false),
        title: () => 'Make games with AI',
        about: (p) =>
          `Describe a game and AI builds it for you. ${number.format(l.aiCredits[p]!)} credits a month, up to ${number.format(l.aiDailyCredits[p]!)} a day. Adults only.`,
      },
    {
      id: 'ads',
      icon: 'block',
      label: 'No ads',
      cell: () => true,
      title: () => 'No ads',
      about: () => '',
      free: 'No ads',
    },
  ];
  return rows.filter((r): r is PerkRow => !!r);
}

const isPerk = (id: PerkRow['id']): id is Perk => id !== 'today' && id !== 'ads';

/** The perks `plan` adds over `below`. */
export const added = (c: PlanConfig, rows: PerkRow[], plan: Plan, below: Plan = 'free') =>
  plan === 'free' || planRank(plan) <= planRank(below)
    ? []
    : rows.filter((r) => isPerk(r.id) && planFor(c, r.id, below, [plan]));

export const over = (below: Plan) =>
  below === 'free' ? 'Everything in Free, plus' : `Everything in ${PLAN_NAMES[below]}, plus`;
