// What moderators see of release flags. The server declares and decides them.

/** Who a flag is on for. */
export type FlagMode = 'off' | 'some' | 'all';

export interface FlagStatus {
  name: string;
  /** What it releases, in a few plain words. */
  title: string;
  /** What changes for players while it is on. */
  about: string;
  owner: string;
  /** The day to decide whether it should still exist. */
  review: string;
  /** True once that day has passed. */
  overdue: boolean;
  mode: FlagMode;
  groups: string[];
  accounts: { id: string; name: string }[];
  /** Why the latest change asked for was refused. */
  refused?: string;
}

/** `GET /api/flags`, for moderators. */
export interface FlagsStatus {
  /** Where flags are managed, or null when nothing is connected. */
  source: { name: string; url: string | null } | null;
  /** When the source last answered. */
  checked: number | null;
  /** Why the latest attempt to read the source failed. */
  failure: string | null;
  groups: string[];
  flags: FlagStatus[];
}

/** `POST /api/flags/id`. `player` is a name or a link to a profile. */
export interface AskFlagId {
  player: string;
}

/** The random id that names one account where flags are managed. */
export interface FlagId {
  id: string;
  player: { id: string; name: string };
  /** Flags on for this account. */
  on: string[];
}
