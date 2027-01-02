// What moderators see of release flags, and the client they are judged for. The server
// declares and decides them.
import { APP_PLATFORMS, isAppPlatform } from './app';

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
  /** The only places it reaches, as `readReach` reads them. Absent when it reaches all. */
  platforms?: string[];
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

/**
 * The header in which the web app tells the server where it runs, as `web`, `ios/1.2`,
 * `android`, or `other`. Release flags limited to some platforms read it, and feedback keeps it.
 */
export const CLIENT_HEADER = 'x-zolvery-client';

/** The places a release flag can be limited to. */
export const FLAG_PLATFORMS = ['web', ...APP_PLATFORMS] as const;
export type FlagPlatform = (typeof FLAG_PLATFORMS)[number];

/** Where a request comes from. `other` is anything else, such as an embed or an unknown caller. */
export interface FlagClient {
  platform: FlagPlatform | 'other';
  /** The app's release, such as `1.2`. */
  version?: string;
}

/** One place a flag reaches. `from` asks for that release of the app or a later one. */
export interface FlagReach {
  platform: FlagPlatform;
  from?: string;
}

export const UNKNOWN_CLIENT: FlagClient = { platform: 'other' };

/** The release at the start of `raw`, such as `1.2` in `1.2 (40)`. */
export const versionIn = (raw: unknown): string | undefined =>
  typeof raw === 'string' ? /^\d{1,6}(\.\d{1,6}){0,3}(?![\d.])/.exec(raw.trim())?.[0] : undefined;

/** Whether release `v` is `from` or later. */
export function releasedSince(v: string | undefined, from: string): boolean {
  if (!v) return false;
  const a = v.split('.').map(Number);
  const b = from.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return true;
}

export const clientText = (c: FlagClient) =>
  c.version && isAppPlatform(c.platform) ? `${c.platform}/${c.version}` : c.platform;

/** Reads what `clientText` wrote. Anything else is an unknown client. */
export function readClient(raw: unknown): FlagClient {
  if (raw === 'web') return { platform: 'web' };
  if (typeof raw !== 'string') return UNKNOWN_CLIENT;
  const [platform, rest, more] = raw.split('/');
  if (!isAppPlatform(platform) || more !== undefined) return UNKNOWN_CLIENT;
  const version = versionIn(rest);
  return version ? { platform, version } : { platform };
}

/** Reads a place a flag reaches: `web`, `ios`, or `ios@1.2` for that release and later. */
export function readReach(raw: unknown): FlagReach | null {
  if (typeof raw !== 'string') return null;
  const [platform, from, more] = raw.trim().split('@');
  if (!FLAG_PLATFORMS.includes(platform as FlagPlatform) || more !== undefined) return null;
  if (from === undefined) return { platform: platform as FlagPlatform };
  if (!isAppPlatform(platform) || versionIn(from) !== from) return null;
  return { platform, from };
}
export const reachText = (r: FlagReach) => (r.from ? `${r.platform}@${r.from}` : r.platform);

export const reachCovers = (all: readonly FlagReach[], c: FlagClient) =>
  all.some((r) => r.platform === c.platform && (!r.from || releasedSince(c.version, r.from)));
