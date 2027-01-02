// Accounts, profiles, and maker invites.

/** A player's public profile. `GET /api/players/:id` */
export interface Profile {
  id: string;
  name: string;
  maker: boolean;
  /** Milliseconds since the epoch. */
  joined: number;
  /** True while a moderator hides this player. Only moderators and the player see it. */
  hidden?: true;
  /** True for a guest without an account. */
  guest?: true;
}

/** The signed-in player's own account. `GET /api/account` */
export interface Account extends Profile {
  email: string;
  moderator: boolean;
  /** False until the player chooses a display name. Until then `name` is a generated one. */
  named: boolean;
}

/** `POST /api/account/name` */
export interface RenameBody {
  name: string;
}

/** Where to send the browser next. Answer of `POST /api/auth/signout` and `POST /api/account/delete`. */
export interface AuthRedirect {
  to: string;
}

/** Outside accounts a player may sign in with, in the order they are named. */
export const SIGN_IN_PROVIDERS = { apple: 'Apple', google: 'Google' } as const;
export type SignInProvider = keyof typeof SIGN_IN_PROVIDERS;
export const isSignInProvider = (v: unknown): v is SignInProvider =>
  typeof v === 'string' && Object.hasOwn(SIGN_IN_PROVIDERS, v);

/** How a player ends a provider's connection themselves after deleting their account. */
export const LEAVING: Partial<Record<SignInProvider, { steps: string; href: string }>> = {
  apple: {
    steps:
      'Apple still lists Zolvery under Sign in with Apple. To remove it, open Settings on your iPhone or iPad, tap your name, then Sign in with Apple, choose Zolvery, and tap Delete.',
    href: 'https://support.apple.com/102571',
  },
};

/** "Apple or Google", with any further choices after them. */
export function providerNames(list: readonly SignInProvider[], ...more: string[]) {
  const all = [...list.map((p) => SIGN_IN_PROVIDERS[p]), ...more];
  if (all.length < 3) return all.join(' or ');
  return `${all.slice(0, -1).join(', ')}, or ${all.at(-1)}`;
}

/** An unused maker invite. */
export interface Invite {
  id: string;
  /** Who it is for, shown only to moderators. */
  note: string;
  created: number;
  expires: number;
}

/** `GET /api/invites` */
export interface Makers {
  invites: Invite[];
  makers: Profile[];
}

/** `POST /api/invites`. The token is shown once. */
export interface NewInvite {
  invite: Invite;
  token: string;
}

/** `POST /api/invites/check` and `POST /api/invites/accept` */
export interface InviteToken {
  token: string;
}

/** Answer of `POST /api/invites/check`. */
export interface InviteStatus {
  expires: number;
}

export const NAME_MIN = 2;
export const NAME_MAX = 24;
export const NOTE_MAX = 60;

const RESERVED = new Set([
  'admin',
  'administrator',
  'anonymous',
  'bot',
  'deleted',
  'deletedplayer',
  'formerplayer',
  'guest',
  'hiddenplayer',
  'moderator',
  'official',
  'player',
  'staff',
  'support',
  'system',
  'you',
  'zolvery',
]);

/** Tidies a display name the way the server stores it. */
export const cleanName = (raw: string) => raw.normalize('NFKC').trim().replace(/\s+/g, ' ');

/** Two names with the same key count as the same name. */
export const nameKey = (name: string) => cleanName(name).toLowerCase();

/** Why a display name can't be used, or null when it can. */
export function nameProblem(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return 'Choose a name';
  const name = cleanName(raw);
  const length = [...name].length;
  if (length < NAME_MIN) return `Use at least ${NAME_MIN} characters`;
  if (length > NAME_MAX) return `Use ${NAME_MAX} characters or fewer`;
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]*$/u.test(name))
    return "Use letters, numbers, spaces, and . _ - '";
  // Invisible letters and stacked marks.
  if (/[\u115f\u1160\u3164\uffa0]|\p{M}{4}/u.test(name)) return 'That name has hidden characters';
  const bare = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (RESERVED.has(bare) || bare.includes('zolvery')) return 'That name is reserved';
  // These would pass for a bot or for staff.
  if (/^bot\d+$/.test(bare) || /administrator|moderator/.test(bare)) return 'That name is reserved';
  return null;
}

/** A path inside the app to return to after signing in. Anything else becomes `/`. */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || next.length > 500) return '/';
  if (!/^\/(?![/\\])[^\\\s\p{Cc}]*$/u.test(next)) return '/';
  const base = 'http://app.invalid';
  const url = new URL(next, base);
  if (url.origin !== base || url.pathname.startsWith('//')) return '/';
  if (/^\/(api|signin|welcome)(\/|$)/.test(url.pathname)) return '/';
  return url.pathname + url.search + url.hash;
}

/** The page where a guest signs in and then returns to `next`. */
export const signInPath = (next = '/') =>
  safeNext(next) === '/' ? '/signin' : `/signin?${new URLSearchParams({ next: safeNext(next) })}`;

/** A player's public profile page. */
export const profilePath = (id: string) => `/players/${encodeURIComponent(id)}`;

/** The player id in a link to a profile, or to another page under one of `pages`. */
export function linkedPlayer(
  text: string,
  pages: readonly string[] = ['/players/'],
): string | null {
  for (const page of pages) {
    const at = text.indexOf(page);
    const id = at < 0 ? '' : /^[^/?#\s]+/.exec(text.slice(at + page.length))?.[0];
    if (!id) continue;
    try {
      return decodeURIComponent(id);
    } catch {
      return null;
    }
  }
  return null;
}
