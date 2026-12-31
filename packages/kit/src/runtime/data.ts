// Game data kept outside a game's bundle. The host loads what one match needs
// as it starts, and whatever a view asks for. No Date, so it runs in the sandbox.
import type { DataContext, Json } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';
import { check, isDay, isObject } from './check';

export const DATA_LIMITS = {
  /** Characters of JSON in one file. */
  chars: 128 * 1024,
  /** Characters of JSON the rules of one match load, since each match keeps a copy. */
  matchChars: 64 * 1024,
  /** Files the rules of one match load. */
  matchFiles: 8,
  /** Characters of JSON and files one game keeps. */
  totalChars: 4 * 1024 * 1024,
  files: 2000,
} as const;

const PART = '[a-z0-9][a-z0-9_-]{0,47}';
/** The pattern of a key, for addresses. */
export const DATA_KEY = `${PART}(?:/${PART})?`;
const KEY = new RegExp(`^${DATA_KEY}$`);
const DAILY = 'daily/';

export const isDataKey = (v: unknown): v is string =>
  typeof v === 'string' && KEY.test(v) && (!v.startsWith(DAILY) || isDay(v.slice(DAILY.length)));

/** The day a dated key belongs to, or null for other keys. */
export const dayOfKey = (key: string) => (key.startsWith(DAILY) ? key.slice(DAILY.length) : null);

export const dailyKey = (day: string) => DAILY + day;

/** Loads one file of a game's data. */
export type LoadData = (key: string) => Json | Promise<Json>;

/** The files a match asked for. `many` keeps them as a list. */
export interface Wanted {
  keys: string[];
  many: boolean;
}

/** What a game's `data` may choose from. Dated files open only to their own daily match. */
export function choices(all: readonly string[], day: string, daily: boolean) {
  const today = dailyKey(day);
  return {
    keys: all.filter((k) => dayOfKey(k) === null),
    today: daily && all.includes(today) ? today : null,
  };
}

export const anyData = ({ today, keys, random }: DataContext) => today ?? random.pick(keys);

export function checkWanted(v: unknown): Wanted {
  check(isObject(v) && Array.isArray(v.keys), 'data must return a key or a list of keys');
  check(
    v.keys.length >= 1 && v.keys.length <= DATA_LIMITS.matchFiles,
    `data loads 1 to ${DATA_LIMITS.matchFiles} files`,
  );
  for (const k of v.keys) check(isDataKey(k), `"${String(k).slice(0, 60)}" is not a data key`);
  return { keys: v.keys.slice(), many: v.many === true };
}

/** Asks a game's `data` which files a match loads. */
export function choose(
  pick: true | ((ctx: DataContext) => string | readonly string[]),
  ctx: DataContext,
): Wanted {
  const got = (pick === true ? anyData : pick)(ctx);
  const wanted = checkWanted(Array.isArray(got) ? { keys: got, many: true } : { keys: [got] });
  for (const k of wanted.keys)
    check(k === ctx.today || ctx.keys.includes(k), `There is no data file for "${k}" here`);
  return wanted;
}

/** The content of a match from the files it asked for. */
export function gather({ many }: Wanted, values: Json[]): Json {
  check(
    values.every((v) => v !== null && v !== undefined),
    'A data file is missing',
  );
  const content = many ? values : values[0];
  check(
    JSON.stringify(content).length <= DATA_LIMITS.matchChars,
    `A match loads at most ${DATA_LIMITS.matchChars / 1024} KB of data`,
  );
  return content;
}

/**
 * Where the data of the version behind a rules or frame address is served.
 * The address names a version, or is a signed one for a game that isn't public.
 */
export function dataBase(address: string): string | null {
  const m =
    /\/(?:g\/((?:[0-9a-f]{40})?[0-9a-f]{32})\/rules\.js|f\/((?:[0-9a-f]{40})?[0-9a-f]{32}))(?:\?.*)?$/.exec(
      address,
    );
  return m ? `/g/${m[1] ?? m[2]}` : null;
}

export const BRIDGE_DATA = 'data';

/** Adds the call that hands a view one of its game's data files. */
export const dataBridge =
  (next: BridgeCall, load: LoadData | null): BridgeCall =>
  async (namespace, operation, args) => {
    if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_DATA)
      return next(namespace, operation, args);
    const key = args.key;
    if (!load || !isDataKey(key)) return { ok: false, reason: 'No such data' };
    try {
      const data = await load(key);
      return data == null ? { ok: false, reason: 'No such data' } : { ok: true, data };
    } catch {
      return { ok: false, reason: "The data couldn't be loaded" };
    }
  };
