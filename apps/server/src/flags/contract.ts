// Every release flag and how the server asks about one.
import type { Actor } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface FlagInfo {
  /** What it releases, in a few plain words. */
  title: string;
  /** What changes for players while it is on. */
  about: string;
  /** The project that answers for it. */
  owner: string;
  /** The day to decide whether it should still exist, at most 90 days after declaring it. */
  review: string;
  /** True sends the caller's value to the browser. */
  client: boolean;
}

/** Temporary release switches. Each is read by the one feature it releases. */
export const FLAGS = {
  'zolvery-billing': {
    title: 'Paid plans',
    about:
      'Opens the plans page and checkout. The full archive needs a paid plan, and daily play limits apply.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: false,
  },
  'zolvery-screening': {
    title: 'Entry screening',
    about:
      "Checks the text of players' entries with an AI model before others see it. Moderators can relist held text games only while it is on for everyone.",
    owner: 'zolvery',
    review: '2027-03-31',
    client: false,
  },
  'zolvery-widget-matches': {
    title: 'Matches in widgets',
    about:
      "Lets home screen widgets show and play a player's turn-based matches. Guests get it only when it is on for everyone.",
    owner: 'zolvery',
    review: '2027-03-31',
    client: false,
  },
  'zolvery-mini-mode': {
    title: 'Mini mode',
    about:
      'Offers games with a mini view in widgets that draw free layouts. Widgets against the computer get them only when it is on for everyone.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: false,
  },
  'zolvery-voice': {
    title: 'Voice control',
    about:
      'Lets signed-in players play supported games by speaking. Each command is sent to a decision model and costs a little.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: true,
  },
  'zolvery-friends': {
    title: 'Friends lists',
    about:
      'Lets signed-in players send and accept friend requests, keep a private friends list, and invite friends to games. Both players need it.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: true,
  },
  'zolvery-matchmaking': {
    title: 'Finding players',
    about:
      'Lets signed-in players look for others to play with and seats them together at tables Zolvery runs.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: true,
  },
} as const satisfies Record<`zolvery-${string}`, FlagInfo>;
export type FlagName = keyof typeof FLAGS;

/** Names of removed flags, which are never used again. */
export const RETIRED: readonly string[] = [];

/** Groups a flag can be on for. */
export const GROUPS = {
  'zolvery-moderators': (a: Actor) => a.moderator,
  'zolvery-makers': (a: Actor) => a.maker,
} satisfies Record<`zolvery-${string}`, (a: Actor) => boolean>;
export type Group = keyof typeof GROUPS;
export const isGroup = (g: unknown): g is Group =>
  typeof g === 'string' && Object.hasOwn(GROUPS, g);

export type Rule =
  { mode: 'off' } | { mode: 'some'; accounts: string[]; groups: string[] } | { mode: 'all' };

export const OFF: Rule = { mode: 'off' };
export const ALL: Rule = { mode: 'all' };

/** A rule in a settled form. Naming nobody is off. */
export function some(accounts: Iterable<string>, groups: Iterable<string>): Rule {
  const a = [...new Set(accounts)].sort();
  const g = [...new Set(groups)].sort();
  return a.length || g.length ? { mode: 'some', accounts: a, groups: g } : OFF;
}

export interface Subject {
  /** The account's own id, or null for visitors and guests. */
  account: string | null;
  groups: string[];
}

/** Answers come from memory and never throw. A flag never grants what `can()` refuses. */
export interface Flags {
  /** The subject for an actor the server identified. */
  subject(actor: Actor): Subject;
  on(name: FlagName, subject: Subject): boolean;
  /** True only while the flag is on for everyone. */
  everyone(name: FlagName): boolean;
  /** True while the flag is on for anyone. */
  anyone(name: FlagName): boolean;
  /** Hears that a rule changed. */
  onChange(fn: (name: FlagName) => void): () => void;
  /**
   * Lets the owning feature refuse a rule by giving a reason. The last
   * accepted rule stays, unless it is refused too. Call during setup.
   */
  guard(name: FlagName, refuse: (rule: Rule) => string | null): void;
}
export const FLAGS_SERVICE = serviceKey<Flags>('flags');
