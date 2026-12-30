/** Who is asking. A guest has no id. */
export interface Actor {
  id: string | null;
  name: string;
  /** Invited to publish games. */
  maker: boolean;
  moderator: boolean;
  /** Set when an API token, which may do only some things, made the request. */
  scope?: Scope;
  /** Set while a moderator hides this player. */
  hidden?: true;
}

export const GUEST: Actor = { id: null, name: 'Guest', maker: false, moderator: false };

/** What is being acted on. */
export interface Resource {
  ownerId?: string | null;
  hidden?: boolean;
}

export type Action =
  | 'game.view'
  | 'game.play'
  | 'game.rank'
  | 'game.create'
  | 'game.edit'
  | 'game.publish'
  | 'game.remix'
  | 'game.report'
  | 'table.join'
  | 'table.host'
  | 'entry.report'
  | 'player.view'
  | 'player.report'
  | 'player.block'
  | 'vote.cast'
  | 'ai.use'
  | 'account.edit'
  | 'invite.accept'
  | 'moderate';

const signedIn = (a: Actor) => a.id !== null;
const owns = (a: Actor, r: Resource) => signedIn(a) && r.ownerId === a.id;
const visible = (a: Actor, r: Resource) => !r.hidden || a.moderator || owns(a, r);
/** Signed in and in good standing. */
const active = (a: Actor) => signedIn(a) && !a.hidden;
const reports = (a: Actor, r: Resource) => active(a) && !owns(a, r);

const RULES: Record<Action, (a: Actor, r: Resource) => boolean> = {
  'game.view': visible,
  'game.play': (a, r) => !r.hidden || owns(a, r),
  'game.rank': (a, r) => active(a) && !r.hidden,
  'game.create': (a) => active(a) && a.maker,
  'game.edit': (a, r) => a.maker && owns(a, r) && !a.hidden,
  'game.publish': (a, r) => a.maker && owns(a, r) && !r.hidden && !a.hidden,
  'game.remix': (a, r) => active(a) && a.maker && !r.hidden,
  'game.report': reports,
  'entry.report': reports,
  'player.view': visible,
  'player.report': reports,
  'player.block': (a, r) => signedIn(a) && !owns(a, r),
  'table.join': (a, r) => active(a) && !r.hidden,
  'table.host': owns,
  'vote.cast': (a, r) => active(a) && !owns(a, r) && !r.hidden,
  'ai.use': (a) => active(a) && a.maker,
  'account.edit': owns,
  'invite.accept': (a) => active(a) && !a.maker,
  moderate: (a) => signedIn(a) && a.moderator,
};

const DRAFTS: readonly Action[] = ['game.view', 'game.create', 'game.edit', 'game.remix'];

/** Everything an API token of each scope may do. */
export const SCOPES = {
  drafts: DRAFTS,
  publish: [...DRAFTS, 'game.publish'],
} satisfies Record<string, readonly Action[]>;
export type Scope = keyof typeof SCOPES;
export const isScope = (s: unknown): s is Scope =>
  typeof s === 'string' && Object.hasOwn(SCOPES, s);

/** The one permission check, used by every route and by the UI. */
export function can(actor: Actor, action: Action, resource: Resource = {}): boolean {
  if (actor.scope !== undefined && !(isScope(actor.scope) && SCOPES[actor.scope].includes(action)))
    return false;
  return Object.hasOwn(RULES, action) && RULES[action](actor, resource);
}
