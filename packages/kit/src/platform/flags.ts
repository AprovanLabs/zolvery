// What moderators see of release flags, and the client they are judged for. The server
// declares and decides them.
import { APP_PLATFORMS, type AppPlatform, isAppPlatform } from './app';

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

/** One remote setting. */
export interface ConfigStatus {
  name: string;
  title: string;
  about: string;
  /** The value in force, or null while the defaults apply. */
  value: unknown;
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
  /** Remote settings some feature reads. Absent when there are none. */
  configs?: ConfigStatus[];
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
 * `android`, `android-internal`, or `other`. Release flags limited to some platforms read it.
 */
export const CLIENT_HEADER = 'x-zolvery-client';

/** The places a release flag can be limited to. */
export const FLAG_PLATFORMS = ['web', ...APP_PLATFORMS] as const;
export type FlagPlatform = (typeof FLAG_PLATFORMS)[number];

/**
 * The build channel of an app made for internal testers alone. Builds for the stores have none.
 * `apps/ios/scripts/release.sh --internal` and `apps/android/ci-build.sh internal` set it.
 */
export const INTERNAL_CHANNEL = 'internal';
export type BuildChannel = typeof INTERNAL_CHANNEL;
/** The word such an iOS build adds to its user agents. */
export const INTERNAL_AGENT = `ZolveryChannel/${INTERNAL_CHANNEL}`;
/** The query parameter in which such an Android build names its channel. */
export const BUILD_MARK = 'channel';
/** Whether an iOS user agent is an internal build's. */
export const internalAgent = (agent: string) => agent.split(/\s+/).includes(INTERNAL_AGENT);

/** Where a request comes from. `other` is anything else, such as an embed or an unknown caller. */
export interface FlagClient {
  platform: FlagPlatform | 'other';
  /** The app's release, such as `1.2`. */
  version?: string;
  /** Set only for builds made for internal testers. */
  channel?: BuildChannel;
}

/**
 * One place a flag reaches. `from` asks for that release of the app or a later one, and
 * `channel` for builds of that channel alone.
 */
export interface FlagReach {
  platform: FlagPlatform;
  from?: string;
  channel?: BuildChannel;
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

/** `ios-internal` for an internal build, and the platform alone otherwise. */
const placeText = (c: { platform: string; channel?: BuildChannel }) =>
  c.channel && isAppPlatform(c.platform) ? `${c.platform}-${c.channel}` : c.platform;

function readPlace(raw: string): { platform: AppPlatform; channel?: BuildChannel } | null {
  if (isAppPlatform(raw)) return { platform: raw };
  const end = `-${INTERNAL_CHANNEL}`;
  const platform = raw.endsWith(end) ? raw.slice(0, -end.length) : null;
  return isAppPlatform(platform) ? { platform, channel: INTERNAL_CHANNEL } : null;
}

export const clientText = (c: FlagClient) =>
  c.version && isAppPlatform(c.platform) ? `${placeText(c)}/${c.version}` : placeText(c);

/** Reads what `clientText` wrote. Anything else is an unknown client. */
export function readClient(raw: unknown): FlagClient {
  if (raw === 'web') return { platform: 'web' };
  if (typeof raw !== 'string') return UNKNOWN_CLIENT;
  const [name, rest, more] = raw.split('/');
  const place = readPlace(name);
  if (!place || more !== undefined) return UNKNOWN_CLIENT;
  const version = versionIn(rest);
  return version ? { ...place, version } : place;
}

/**
 * Reads a place a flag reaches: `web`, `ios`, `ios@1.2` for that release and later, or
 * `ios-internal` for internal builds alone.
 */
export function readReach(raw: unknown): FlagReach | null {
  if (typeof raw !== 'string') return null;
  const [name, from, more] = raw.trim().split('@');
  if (more !== undefined) return null;
  if (name === 'web') return from === undefined ? { platform: 'web' } : null;
  const place = readPlace(name);
  if (!place) return null;
  if (from === undefined) return place;
  return versionIn(from) === from ? { ...place, from } : null;
}
export const reachText = (r: FlagReach) => (r.from ? `${placeText(r)}@${r.from}` : placeText(r));

export const reachCovers = (all: readonly FlagReach[], c: FlagClient) =>
  all.some(
    (r) =>
      r.platform === c.platform &&
      (!r.channel || r.channel === c.channel) &&
      (!r.from || releasedSince(c.version, r.from)),
  );
