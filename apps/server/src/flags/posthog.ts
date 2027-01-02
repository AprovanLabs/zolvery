// Reads flag definitions from PostHog. Nothing about players is sent there.
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';
import { ALL, GROUPS, isGroup, OFF, places, type Rule, some, within } from './contract';
import type { FlagSource, Reading, Setting } from './source';

/** API hosts and the console of each. */
const HOSTS: Record<string, string> = {
  'https://us.i.posthog.com': 'https://us.posthog.com',
  'https://eu.i.posthog.com': 'https://eu.posthog.com',
};
const HOST = 'https://us.i.posthog.com';

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why);
};
const isObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function values(p: Record<string, any>): string[] {
  if (p.type !== 'person') refuse('Use person properties only.');
  if (p.negation || (p.operator ?? 'exact') !== 'exact') refuse('Use the "equals" operator.');
  const all = Array.isArray(p.value) ? p.value : [p.value];
  if (!all.every((v) => typeof v === 'string')) refuse(`Give ${p.key} a value.`);
  return all.map((v: string) => v.toLowerCase());
}

function ruleOf(flag: Record<string, any>): Rule {
  if (flag.deleted === true || flag.active === false) return OFF;
  if (flag.ensure_experience_continuity) refuse("Persisting across sign-in isn't supported.");
  if (flag.bucketing_identifier === 'device_id') refuse("Device bucketing isn't supported.");
  const f = flag.filters;
  if (!isObject(f)) return refuse('Its release conditions are missing.');
  if (f.version !== undefined && f.version !== 1)
    refuse("This flag uses a rules format Zolvery doesn't know.");
  if (!Array.isArray(f.groups)) refuse('Its release conditions are missing.');
  if (f.multivariate?.variants?.length) refuse("Variants aren't supported.");
  if (f.holdout?.exclusion_percentage > 0) refuse("Holdouts aren't supported.");
  if (f.feature_enrollment === true) refuse("Early access isn't supported.");
  if (f.aggregation_group_type_index != null) refuse("PostHog groups aren't supported.");

  let everyone = false;
  const accounts = new Set<string>();
  const groups: string[] = [];
  /** The places every set names, as text. */
  let where: string | undefined;
  let platforms: string[] | undefined;
  for (const set of f.groups) {
    if (!isObject(set)) refuse("A condition set can't be read.");
    const share = set.rollout_percentage ?? 100;
    if (share === 0) continue;
    if (share !== 100) refuse('Set each rollout to 0% or 100%.');
    if (set.aggregation_group_type_index != null) refuse("PostHog groups aren't supported.");
    const props = set.properties ?? [];
    if (!Array.isArray(props)) refuse("A condition set can't be read.");
    const limits = props.filter((p: unknown) => isObject(p) && p.key === 'flag_platform');
    const rest = props.filter((p: unknown) => !limits.includes(p));
    if (rest.length > 1 || limits.length > 1) refuse('Put each condition in a set of its own.');
    platforms = limits.length
      ? (places(values(limits[0])) ??
        refuse(
          'flag_platform must be web, ios, android, an app and its first release, such as ios@1.2, or its internal builds, such as ios-internal.',
        ))
      : undefined;
    const here = platforms?.join(',') ?? '';
    if (where !== undefined && where !== here)
      refuse('Give every condition set the same flag_platform.');
    where = here;
    if (!rest.length) {
      everyone = true;
      continue;
    }
    const [p] = rest;
    if (!isObject(p)) refuse("A condition can't be read.");
    if (p.key === 'flag_account') for (const v of values(p)) accounts.add(v);
    else if (p.key === 'flag_group')
      for (const g of values(p))
        groups.push(
          isGroup(g) ? g : refuse(`flag_group must be ${Object.keys(GROUPS).join(' or ')}.`),
        );
    else refuse('Use only flag_account, flag_group, or flag_platform in conditions.');
    if (accounts.size > BUDGET.flags.accounts)
      refuse(`Name at most ${BUDGET.flags.accounts} accounts.`);
  }
  return within(everyone ? ALL : some(accounts, groups), platforms);
}

/** Turns one PostHog flag definition into a rule. */
export function readFlag(flag: Record<string, any>): Reading {
  try {
    return { rule: ruleOf(flag) };
  } catch (e) {
    return { refused: e instanceof Refused ? e.message : "It can't be read." };
  }
}

/**
 * Reads the payload of a remote config flag, or of a boolean flag on for everyone.
 * Null when the flag is off.
 */
export function readSetting(flag: Record<string, any>): Setting | null {
  const r = readFlag(flag);
  if ('refused' in r) return r;
  if (r.rule.mode === 'off') return null;
  if (r.rule.mode !== 'all' || r.rule.platforms)
    return { refused: 'Settings apply to everyone. Remove its conditions.' };
  const raw = flag.filters.payloads?.true;
  if (raw === undefined || raw === null || raw === '') return { refused: 'It has no payload.' };
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (text.length > BUDGET.flags.settingChars)
    return { refused: `Keep its payload under ${BUDGET.flags.settingChars} characters.` };
  if (typeof raw !== 'string') return { value: raw };
  try {
    return { value: JSON.parse(raw) };
  } catch {
    return { refused: "Its payload isn't JSON." };
  }
}

/** The API host `POSTHOG_HOST` names. */
export function posthogHost(env: NodeJS.ProcessEnv): string {
  const host = (env.POSTHOG_HOST?.trim() || HOST).replace(/\/$/, '');
  if (!Object.hasOwn(HOSTS, host))
    throw new Error(`POSTHOG_HOST is one of ${Object.keys(HOSTS).join(', ')}`);
  return host;
}

/** The public project token `POSTHOG_PROJECT_TOKEN` holds, or null. */
export function posthogToken(env: NodeJS.ProcessEnv): string | null {
  const token = env.POSTHOG_PROJECT_TOKEN?.trim();
  if (!token) return null;
  if (!token.startsWith('phc_'))
    throw new Error('POSTHOG_PROJECT_TOKEN is a project token starting with phc_');
  return token;
}

/** Every origin a browser reaches to use PostHog at `host`. */
export const posthogOrigins = (host: string) => [host, host.replace('.i.', '-assets.i.')];

/** An event the server sends PostHog about everyone together. */
export interface ServerEvent {
  event: string;
  properties: Record<string, unknown>;
  /** When it happened, in ms. Defaults to now. */
  at?: number;
  /** A UUID. PostHog keeps one event of those sent again with the same one and time. */
  uuid?: string;
}
export type SendEvents = (events: ServerEvent[]) => Promise<void>;

/** Sends events under one fixed id, with no person profile and no location. */
export function posthogEvents({
  token,
  host = HOST,
  fetcher = fetch,
}: {
  token: string;
  host?: string;
  fetcher?: typeof fetch;
}): SendEvents {
  return async (events) => {
    if (!events.length) return;
    const all = events.map((e) => ({
      event: e.event,
      distinct_id: 'zolvery-server',
      ...(e.at === undefined ? {} : { timestamp: new Date(e.at).toISOString() }),
      ...(e.uuid ? { uuid: e.uuid } : {}),
      properties: { ...e.properties, $process_person_profile: false, $geoip_disable: true },
    }));
    const one = all.length === 1;
    const res = await fetcher(`${host}${one ? '/i/v0/e/' : '/batch/'}`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(BUDGET.flags.callMs),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(one ? { api_key: token, ...all[0] } : { api_key: token, batch: all }),
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`PostHog answered ${res.status}`);
  };
}

/** Reads the `POSTHOG_*` settings, or returns null without a key. */
export function posthogFrom(env: NodeJS.ProcessEnv): FlagSource | null {
  const key = env.POSTHOG_SECRET_KEY?.trim();
  if (!key) return null;
  if (!key.startsWith('phs_'))
    throw new Error('POSTHOG_SECRET_KEY is a project secret API key starting with phs_');
  return posthog({ key, host: posthogHost(env) });
}

export function posthog({
  key,
  host = HOST,
  fetcher = fetch,
}: {
  key: string;
  host?: string;
  fetcher?: typeof fetch;
}): FlagSource {
  return {
    name: 'PostHog',
    url: `${HOSTS[host]}/feature_flags`,
    async read(names, since, wanted = []) {
      const res = await fetcher(`${host}/flags/definitions`, {
        headers: {
          authorization: `Bearer ${key}`,
          ...(since ? { 'if-none-match': since } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(BUDGET.flags.callMs),
      });
      if (res.status === 304 && since) return null;
      if (res.status !== 200) {
        await res.body?.cancel();
        throw new Error(
          res.status === 402 ? 'PostHog is over its quota (402)' : `PostHog answered ${res.status}`,
        );
      }
      const text = await readCapped(res, BUDGET.flags.responseBytes);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        // The parser's message quotes the body.
      }
      if (!isObject(body) || !Array.isArray(body.flags))
        throw new Error('PostHog sent no list of flags');
      const rules = new Map<string, Reading>();
      const settings = new Map<string, Setting>();
      for (const flag of body.flags) {
        if (!isObject(flag)) continue;
        if (names.includes(flag.key)) rules.set(flag.key, readFlag(flag));
        else if (wanted.includes(flag.key)) {
          const s = readSetting(flag);
          if (s) settings.set(flag.key, s);
        }
      }
      return { rules, ...(wanted.length ? { settings } : {}), tag: res.headers.get('etag') };
    },
  };
}
