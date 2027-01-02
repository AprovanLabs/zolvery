// Every release flag and how the server asks about one.
import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  type FlagClient,
  type FlagReach,
  reachText,
  readReach,
} from 'zolvery/platform';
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
  /**
   * The places it reaches unless its rule names others, such as `['web']`. Only flags that
   * declare this can be limited by platform, and their owners ask with a client.
   */
  platforms?: readonly string[];
}

/** Temporary release switches. Each is read by the one feature it releases. */
export const FLAGS = {
  'zolvery-billing': {
    title: 'Paid plans',
    about:
      'Opens the plans page and checkout. Some features need a paid plan and daily play limits apply, as the plan settings say.',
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
  'zolvery-voice-navigation': {
    title: 'Voice navigation',
    about:
      'Lets signed-in players with voice control turn on moving around the whole app by voice. Commands the device cannot settle go to the same decision model and share its limits.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: true,
    platforms: ['web'],
  },
  'zolvery-friends': {
    title: 'Friends lists',
    about:
      'Lets signed-in players send and accept friend requests, keep a private friends list, and invite friends to games. Both players need it.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: true,
    platforms: ['web'],
  },
  'zolvery-matchmaking': {
    title: 'Finding players',
    about:
      'Lets signed-in players look for others to play with and seats them together at tables Zolvery runs.',
    owner: 'zolvery',
    review: '2027-03-31',
    client: true,
    platforms: ['web'],
  },
} as const satisfies Record<`zolvery-${string}`, FlagInfo>;
export type FlagName = keyof typeof FLAGS;

export interface ConfigInfo {
  title: string;
  /** What it sets, in a sentence. */
  about: string;
}

/**
 * Settings changed where flags are managed. Each is one JSON value for everyone, and the
 * feature that owns it reads it with `Flags.configure`.
 */
export const CONFIGS = {
  'zolvery-plans': {
    title: 'Plan settings',
    about: 'Which paid plans are offered, what each includes, and their limits.',
  },
} as const satisfies Record<`zolvery-${string}`, ConfigInfo>;
export type ConfigName = keyof typeof CONFIGS;

/** A setting in force. */
export interface Configured<T> {
  /** The accepted value, or the fallback while none is set. */
  get(): T;
  /** Hears that the value changed. */
  onChange(fn: (value: T) => void): () => void;
}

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

/** `platforms` replaces the places the flag declares, in the form `readReach` reads. */
type Where = { platforms?: string[] };
export type Rule =
  | { mode: 'off' }
  | ({ mode: 'some'; accounts: string[]; groups: string[] } & Where)
  | ({ mode: 'all' } & Where);

export const OFF: Rule = { mode: 'off' };
export const ALL: Rule = { mode: 'all' };

/** A rule in a settled form. Naming nobody is off. */
export function some(accounts: Iterable<string>, groups: Iterable<string>): Rule {
  const a = [...new Set(accounts)].sort();
  const g = [...new Set(groups)].sort();
  return a.length || g.length ? { mode: 'some', accounts: a, groups: g } : OFF;
}

/** The places in a settled form, or null when one can't be read or none is named. */
export function places(raw: Iterable<unknown>): string[] | null {
  const all: FlagReach[] = [];
  for (const v of raw) {
    const r = readReach(v);
    if (!r) return null;
    all.push(r);
  }
  return all.length ? [...new Set(all.map(reachText))].sort() : null;
}

/** `rule` limited to these places. */
export const within = (rule: Rule, platforms: string[] | undefined): Rule =>
  rule.mode === 'off' || !platforms ? rule : { ...rule, platforms };

export interface Subject {
  /** The account's own id, or null for visitors and guests. */
  account: string | null;
  groups: string[];
  /** Where the request came from. Absent when asking about the account alone. */
  client?: FlagClient;
}

/** Answers come from memory and never throw. A flag never grants what `can()` refuses. */
export interface Flags {
  /**
   * The subject for an actor the server identified. Give the request, or a client, for
   * flags that declare `platforms`.
   */
  subject(actor: Actor, from?: IncomingMessage | FlagClient): Subject;
  /** Whether the flag is on for the subject. A flag that declares `platforms` needs a client. */
  on(name: FlagName, subject: Subject): boolean;
  /**
   * Whether the flag is on for the account in any place, for work in the background and
   * for judging other players.
   */
  granted(name: FlagName, subject: Subject): boolean;
  /**
   * Whether the public gets the flag on the website alone. Internal builds of the apps don't
   * count, except for a `reader` in one that the flag reaches.
   */
  webOnly(name: FlagName, reader?: FlagClient): boolean;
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
  /**
   * Takes ownership of a setting. `read` checks a value and returns it or why it is
   * refused, in which case the last accepted one stays. Call during setup.
   */
  configure<T>(
    name: ConfigName,
    fallback: T,
    read: (raw: unknown) => { value: T } | { refused: string },
  ): Configured<T>;
}
export const FLAGS_SERVICE = serviceKey<Flags>('flags');
