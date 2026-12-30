/** Who is asking. A guest has no id. */
export interface Actor {
  id: string | null;
  name: string;
  /** Invited to publish games. */
  maker: boolean;
  moderator: boolean;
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
  | 'vote.cast'
  | 'ai.use'
  | 'account.edit'
  | 'invite.accept'
  | 'moderate';

const signedIn = (a: Actor) => a.id !== null;
const owns = (a: Actor, r: Resource) => signedIn(a) && r.ownerId === a.id;
const visible = (a: Actor, r: Resource) => !r.hidden || a.moderator || owns(a, r);

const RULES: Record<Action, (a: Actor, r: Resource) => boolean> = {
  'game.view': visible,
  'game.play': (a, r) => !r.hidden || owns(a, r),
  'game.rank': (a, r) => signedIn(a) && !r.hidden,
  'game.create': (a) => signedIn(a) && a.maker,
  'game.edit': (a, r) => a.maker && owns(a, r),
  'game.publish': (a, r) => a.maker && owns(a, r) && !r.hidden,
  'game.remix': (a, r) => signedIn(a) && a.maker && !r.hidden,
  'game.report': (a, r) => signedIn(a) && !owns(a, r),
  'vote.cast': (a, r) => signedIn(a) && !owns(a, r) && !r.hidden,
  'ai.use': (a) => signedIn(a) && a.maker,
  'account.edit': owns,
  'invite.accept': (a) => signedIn(a) && !a.maker,
  moderate: (a) => signedIn(a) && a.moderator,
};

/** The one permission check, used by every route and by the UI. */
export function can(actor: Actor, action: Action, resource: Resource = {}): boolean {
  return Object.hasOwn(RULES, action) && RULES[action](actor, resource);
}
