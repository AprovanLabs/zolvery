import type { Limit } from './entitlements';
import {
  type Allowance,
  allowance,
  type Entitlement,
  grantedBy,
  hasAny,
  holderOf,
  inForce,
  isAllowance,
  isEntitlement,
  type Plan,
  type PlanConfig,
  planIncludes,
  plansOf,
  specOf,
} from './plans';
import type { TermsDue } from './terms';

/** Who is asking. An anonymous visitor has no id. */
export interface Actor {
  id: string | null;
  name: string;
  /** Invited to publish games. */
  maker: boolean;
  moderator: boolean;
  /** Set while a moderator hides this player. */
  hidden?: true;
  /** Set while this player has yet to accept the current terms of use. */
  terms?: TermsDue;
  /** Set for a guest who joined a table with only a name. They may do only what `GUESTS` lists. */
  guest?: { until: number };
  /** Set while paid plans are in force for this actor. Absent, nothing is held back for them. */
  plan?: Plan;
  /** Set with `plan` while paid plans are on for only some accounts. */
  preview?: true;
  /** Set with `plan` when the plans in force differ from the defaults. Clients get it from `/api/entitlements`. */
  plans?: PlanConfig;
  /** Set without `plan` for an account that still pays for a subscription. */
  subscribed?: true;
}

export const GUEST: Actor = { id: null, name: 'Guest', maker: false, moderator: false };

/** Whether the actor is signed in to an account. */
export const hasAccount = (a: Actor) => a.id !== null && !a.guest;

/** What is being acted on. */
export interface Resource {
  ownerId?: string | null;
  hidden?: boolean;
  /** True for a casual table, which guests may join. */
  casual?: boolean;
  /** True for an unhurried table. Guests host only casual ones. */
  unhurried?: boolean;
  /** Set on a game only its maker, invited players, and moderators may reach. */
  private?: true;
  /** Set when the viewer was invited to this private game. */
  invited?: true;
  /** Set on a private game a moderator unlisted. Invitations to it don't count. */
  unlisted?: true;
}

export type Action =
  | Entitlement
  | 'game.view'
  | 'game.play'
  | 'game.move'
  | 'game.rank'
  | 'game.daily'
  | 'game.create'
  | 'draft.create'
  | 'draft.edit'
  | 'game.edit'
  | 'game.publish'
  | 'game.delete'
  | 'game.author'
  | 'game.generate'
  | 'game.remix'
  | 'game.report'
  | 'game.invite'
  | 'game.join'
  | 'game.submit'
  | 'table.open'
  | 'table.invite'
  | 'table.direct'
  | 'table.join'
  | 'table.leave'
  | 'table.host'
  | 'table.match'
  | 'entry.report'
  | 'entry.react'
  | 'entry.withdraw'
  | 'player.view'
  | 'player.report'
  | 'player.block'
  | 'vote.cast'
  | 'game.count'
  | 'game.rate'
  | 'game.feedback'
  | 'game.favorite'
  | 'game.voice'
  | 'ai.use'
  | 'ai.report'
  | 'account.edit'
  | 'account.friends'
  | 'account.befriend'
  | 'account.notify'
  | 'account.widget'
  | 'account.rename'
  | 'account.picture'
  | 'invite.accept'
  | 'plan.buy'
  | 'plan.manage'
  | 'moderate';

const signedIn = (a: Actor) => a.id !== null;
const owns = (a: Actor, r: Resource) => signedIn(a) && r.ownerId === a.id;
const visible = (a: Actor, r: Resource) => !r.hidden || a.moderator || owns(a, r);
/** Signed in and in good standing. */
const active = (a: Actor) => signedIn(a) && !a.hidden;
const reports = (a: Actor, r: Resource) => active(a) && !owns(a, r);
const weighs = (a: Actor, r: Resource) => hasAccount(a) && active(a) && !owns(a, r) && !r.hidden;
const plays = (a: Actor, r: Resource) => !r.hidden || owns(a, r);
const edits = (a: Actor, r: Resource) => a.maker && owns(a, r) && !a.hidden;
/** Whether the actor's paid plan comes with AI credits. Never while billing is off. */
export const paysForAi = (a: Actor) =>
  inForce(a, 'ai.credits') &&
  hasAccount(a) &&
  !a.hidden &&
  planIncludes(a.plan!, 'ai.credits', plansOf(a));
/** Who may keep drafts of their own: invited makers, moderators, and those paying for AI. */
const drafts = (a: Actor) => active(a) && (a.maker || a.moderator || paysForAi(a));
const publishes = (a: Actor, r: Resource) => edits(a, r) && !r.hidden;
const joins = (a: Actor, r: Resource) => active(a) && !r.hidden;
/** Games players may send feedback about. Only first-party games for now. */
const takesFeedback = (r: Resource) => r.ownerId === null;
/** A private game is closed to everyone it wasn't resolved for. */
const reaches = (a: Actor, r: Resource) =>
  !(r.private || r.unlisted) ||
  (signedIn(a) && ((!!r.invited && !r.unlisted) || a.moderator || owns(a, r)));

const RULES: Record<Exclude<Action, Entitlement>, (a: Actor, r: Resource) => boolean> = {
  'game.view': visible,
  'game.play': plays,
  // A move in a match the server runs.
  'game.move': plays,
  'game.rank': (a, r) => active(a) && !r.hidden,
  // Today's shared match, which anyone may start and move in. Without an account it doesn't count.
  'game.daily': (a, r) => !a.hidden && !r.hidden && (hasAccount(a) || !(r.private || r.unlisted)),
  'game.create': (a) => active(a) && a.maker,
  // Working on a draft only its owner sees. Publishing and sharing stay with invited makers.
  'draft.create': drafts,
  'draft.edit': (a, r) => drafts(a) && owns(a, r),
  'game.edit': edits,
  'game.publish': publishes,
  // Deleting takes a game down, so it needs the right to publish.
  'game.delete': publishes,
  // Daily content. First-party games have no owner, so moderators supply theirs.
  'game.author': (a, r) => (r.ownerId === null ? signedIn(a) && a.moderator : edits(a, r)),
  // Puzzles made with AI. Zolvery pays for its own games, and a maker's credits pay for theirs.
  // Asking also takes `game.author`.
  'game.generate': (a, r) =>
    r.ownerId === null
      ? signedIn(a) && a.moderator
      : publishes(a, r) && !r.unlisted && paysForAi(a),
  'game.remix': (a, r) => drafts(a) && !r.hidden && !r.private,
  'game.report': reports,
  'game.invite': (a, r) => publishes(a, r) && !r.unlisted,
  // Accepting an invitation to a private game. The server checks the invitation itself.
  'game.join': (a, r) => joins(a, r) && !r.unlisted,
  'game.submit': publishes,
  'entry.report': reports,
  // Liking or answering someone else's shared entry, which changes no ranking. Anyone may.
  'entry.react': (a, r) => !a.hidden && !owns(a, r) && !r.hidden,
  // Taking one's own entry down, whatever one's standing.
  'entry.withdraw': owns,
  'player.view': visible,
  'player.report': reports,
  'player.block': (a, r) => signedIn(a) && !owns(a, r),
  'table.open': joins,
  // Inviting friends and people one played with to a table, and running a direct match.
  'table.invite': joins,
  'table.direct': joins,
  'table.join': joins,
  'table.leave': joins,
  'table.host': owns,
  // Looking for other players to be seated with.
  'table.match': (a, r) => hasAccount(a) && joins(a, r) && !r.private,
  'vote.cast': (a, r) => active(a) && !owns(a, r) && !r.hidden,
  // Having one's play counted toward a game's place, and rating it.
  'game.count': weighs,
  'game.rate': weighs,
  // Telling moderators about a game. Anyone who plays may, signed in or not.
  'game.feedback': (a, r) => takesFeedback(r) && !a.hidden && !r.hidden,
  // Keeping a public game among one's private favorites. Nobody else sees them.
  'game.favorite': (a, r) => hasAccount(a) && !r.hidden && !r.private,
  // Playing by voice, which spends on a model. Only in first-party games for now.
  'game.voice': (a, r) => hasAccount(a) && !a.hidden && !r.ownerId && !r.hidden,
  'ai.use': drafts,
  // Only the maker who received a suggestion can report it.
  'ai.report': (a, r) => active(a) && owns(a, r),
  'account.edit': owns,
  // Seeing one's own friends list, and declining or ending what is on it, whatever one's standing.
  'account.friends': hasAccount,
  // Asking someone to be friends, or accepting. Guests are left out below.
  'account.befriend': joins,
  // Hearing about one's turns while away.
  'account.notify': active,
  // Following one's matches from a home screen widget. Moving there also takes `game.move`.
  'account.widget': active,
  'account.rename': (a, r) => owns(a, r) && !a.hidden,
  // Showing a profile picture of one's own. Removing it is `account.edit`.
  'account.picture': (a, r) => owns(a, r) && !a.hidden,
  'invite.accept': (a) => active(a) && !a.maker,
  // Buying a plan, and managing or cancelling one already bought.
  'plan.buy': (a) => a.plan !== undefined && active(a),
  'plan.manage': (a) => (a.plan !== undefined || !!a.subscribed) && signedIn(a),
  moderate: (a) => signedIn(a) && a.moderator,
};

/**
 * Everything a guest with a name may do. They take part only at casual tables,
 * in private games they were invited to, and unranked in daily matches.
 */
export const GUESTS: readonly Action[] = [
  'game.view',
  'game.play',
  'game.move',
  'game.daily',
  'game.join',
  'game.report',
  'entry.react',
  'game.feedback',
  'player.view',
  'player.report',
  'player.block',
  'table.open',
  'table.host',
  'table.join',
  'table.leave',
  'account.edit',
  'account.notify',
  'account.widget',
];

/** Actions that share something with other players. Each needs the current terms accepted. */
export const SHARING: ReadonlySet<Action> = new Set<Action>([
  'account.rename',
  'account.picture',
  'account.befriend',
  'game.rank',
  'game.move',
  'game.publish',
  'game.invite',
  'game.join',
  'game.submit',
  'game.author',
  'table.open',
  'table.invite',
  'table.direct',
  'table.join',
  'table.match',
  'vote.cast',
]);

/** The one permission check, used by every route and by the UI. */
export function can(actor: Actor, action: Action, resource: Resource = {}): boolean {
  if (actor.terms && SHARING.has(action)) return false;
  return offered(actor, action, resource);
}

/** The action that starting today's daily match takes. Account holders play it ranked. */
export const dailyAction = (a: Actor): Action => (hasAccount(a) ? 'game.rank' : 'game.daily');

/** Whether accepting the terms is all that stands between the actor and the action. */
export const needsTerms = (actor: Actor, action: Action, resource: Resource = {}) =>
  !!actor.terms && SHARING.has(action) && offered(actor, action, resource);

/** How much of an allowance the actor has for this resource. Null is no limit. */
export function allowanceFor(a: Actor, e: Allowance, r: Resource = {}): Limit {
  if (!inForce(a, e)) return allowance(a, e);
  if (specOf(e).makers && edits(a, r)) return null;
  return hasAccount(a) && !a.hidden ? allowance(a, e) : grantedBy(plansOf(a), 'free', e);
}

/** Whether a higher plan would give the actor more of an entitlement for this resource. */
export const moreWithPlan = (a: Actor, e: Entitlement, r: Resource = {}) =>
  !a.hidden &&
  !(specOf(e).makers && edits(a, r)) &&
  holderOf(hasAccount(a) ? a : { ...a, plan: a.plan && 'free' }, e) !== null;

/** Whether a paid plan is all that stands between the actor and the action. */
export const needsPlan = (actor: Actor, action: Action, resource: Resource = {}) =>
  isEntitlement(action) &&
  !offered(actor, action, resource) &&
  offered({ ...actor, id: actor.id ?? '', guest: undefined, plan: 'max' }, action, resource);

/**
 * Whether the UI should offer an action. The server still decides with `can()`,
 * and asks for the terms when they are due.
 */
export function offered(actor: Actor, action: Action, resource: Resource = {}): boolean {
  if (isEntitlement(action)) {
    if (!inForce(actor, action)) return true;
    // An allowance is open to whoever has some of it.
    if (isAllowance(action)) return hasAny(allowanceFor(actor, action, resource));
    const c = plansOf(actor);
    if (planIncludes('free', action, c)) return true;
    return (
      hasAccount(actor) &&
      !actor.hidden &&
      reaches(actor, resource) &&
      (planIncludes(actor.plan!, action, c) || (!!specOf(action).makers && edits(actor, resource)))
    );
  }
  if (actor.guest) {
    if (!GUESTS.includes(action)) return false;
    if (action === 'table.join' && !resource.casual) return false;
    if (
      (action === 'table.open' || action === 'table.host') &&
      !(resource.casual && resource.unhurried)
    )
      return false;
    if (action === 'game.report' && !resource.private) return false;
  }
  if (!reaches(actor, resource)) return false;
  return Object.hasOwn(RULES, action) && RULES[action](actor, resource);
}
