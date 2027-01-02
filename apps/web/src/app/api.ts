import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  CLIENT_HEADER,
  clientText,
  type Entitlement,
  type ErrorCode,
  gatewayDown,
  isEntitlement,
  OFFLINE_HEADER,
  type Session,
} from 'zolvery/platform';
import { pacing } from './progress';
import { forgetOnRenew, useRenew } from './renew';
import { CLIENT, gameIn, narrowed, PLATFORM, type Staff } from './shell';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** True when the app is offline and has nothing stored for this. */
    readonly offline = false,
    /** True when a proxy answered because the server was down. */
    readonly down = status === 0 || status === 502 || status === 504,
    readonly code?: ErrorCode,
  ) {
    super(message);
  }
  /** What the player's plan lacks, or has used up. */
  entitlement?: Entitlement;
  /** The slug of a game this phone app doesn't offer. */
  outside?: string;
}

/** Whether a failure means the game asked for is left out of this phone app. */
export const outsideApp = (e: unknown) => e instanceof ApiFailure && e.outside !== undefined;

const VAGUE: Record<string, string> = {
  'Not found': "We couldn't find that. It may have been removed.",
};

/** Words for a failure that suit players. Faults in the page's own code stay vague. */
export const explain = (e: unknown) =>
  e instanceof Error &&
  !(
    e instanceof TypeError ||
    e instanceof RangeError ||
    e instanceof ReferenceError ||
    e instanceof SyntaxError
  )
    ? e.message
    : 'Something went wrong. Try again.';

/** Calls the JSON API. A body makes it a POST. */
export async function api<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  return (await request<T>(path, body, method)).data;
}

/** Reads from the API and says whether the answer came from this device. */
export const apiOrStored = <T>(path: string) => request<T>(path, undefined, 'GET');

/** Whether a failure means the server couldn't be reached. */
export const unreachable = (e: unknown) => e instanceof ApiFailure && e.down;

const lost = new Set<() => void>();
/** Calls `fn` whenever a request can't reach the server. */
export function onUnreachable(fn: () => void) {
  lost.add(fn);
  return () => void lost.delete(fn);
}

const remedies = new Map<
  ErrorCode,
  { fix: (f: ApiFailure) => Promise<boolean>; now?: Promise<boolean> }
>();
/**
 * Lets a feature clear the reason for a refusal, such as by asking the player
 * to accept the terms. Requests refused together wait for one attempt, and
 * are sent again when it resolves true.
 */
export function onRefusal(code: ErrorCode, fix: (f: ApiFailure) => Promise<boolean>) {
  remedies.set(code, { fix });
  return () => void remedies.delete(code);
}

/** How long an answer asked for early may wait to be read. */
const EARLY_MS = 10_000;
let early:
  | { path: string; at: number; answer: Promise<Answer<unknown>>; offline?: boolean }
  | undefined;

/**
 * Starts reading `path` before the page that needs it is drawn. The next read
 * of it takes this answer, once. Only one such read waits at a time.
 */
export function askEarly(path: string) {
  const answer = send<unknown>(path, undefined, 'GET');
  answer.catch(() => {});
  early = { path: askedFor(path, 'GET'), at: Date.now(), answer };
}

/**
 * Says whether the session found the app offline. An early answer that
 * disagrees is asked for again. Null, for a session that failed, drops it.
 */
export function settleEarly(offline: boolean | null) {
  if (!early) return;
  if (offline === null) early = undefined;
  else early.offline = offline;
}

/** Sends a request, or takes the answer asked for early. */
async function answerFor<T>(path: string, body: unknown, method: string): Promise<Answer<T>> {
  const held = early;
  const same = !!held && method === 'GET' && held.path === askedFor(path, method);
  // A write may change the answer.
  if (held && (method !== 'GET' || same)) early = undefined;
  if (!held || !same || Date.now() - held.at > EARLY_MS) return send<T>(path, body, method);
  const agrees = (offline: boolean) => held.offline === undefined || held.offline === offline;
  try {
    const a = (await held.answer) as Answer<T>;
    if (agrees(a.offline)) return a;
  } catch (e) {
    if (agrees(e instanceof ApiFailure && e.offline)) throw e;
  }
  return send<T>(path, body, method);
}

let heard: ((path: string, data: unknown) => void) | undefined;
/** Tells `fn` the answer to every read of the API. */
export function onRead(fn: (path: string, data: unknown) => void) {
  heard = fn;
}

async function request<T>(path: string, body: unknown, method: string) {
  try {
    const got = await answerFor<T>(path, body, method);
    if (heard && method === 'GET') heard(path, got.data);
    return got;
  } catch (e) {
    if (unreachable(e)) for (const fn of lost) fn();
    const r = e instanceof ApiFailure && e.code ? remedies.get(e.code) : undefined;
    if (r && e instanceof ApiFailure) {
      r.now ??= r.fix(e).finally(() => {
        r.now = undefined;
      });
      if (await r.now) return send<T>(path, body, method);
    }
    throw e;
  }
}

const UNREACHABLE = "Can't reach Zolvery. Check your connection.";

/** Whether the website has a game the phone app left out. */
const onWeb = (path: string) =>
  fetch(`/api${path}`).then(
    (r) => r.ok,
    () => false,
  );

let staff: () => Staff = () => false;
/** Tells the API client whether a moderator is using this phone app. */
export function staffedBy(fn: () => Staff) {
  staff = fn;
}

const marked = new Map<string, Record<string, string>>();
/** Sends `headers` with every request to `path` and below it. Call before the first request. */
export function markRequests(path: string, headers: Record<string, string>) {
  marked.set(path, headers);
}
const client = CLIENT ? { [CLIENT_HEADER]: clientText(CLIENT) } : undefined;
function headersFor(path: string, body: unknown) {
  const base = body === undefined ? client : { ...client, 'content-type': 'application/json' };
  for (const [at, more] of marked)
    if (path === at || path.startsWith(`${at}/`)) return { ...base, ...more };
  return base;
}

/** The path a request is sent to. */
const askedFor = (path: string, method: string) =>
  method === 'GET' ? narrowed(path, PLATFORM, PLATFORM ? staff() : false) : path;

interface Answer<T> {
  data: T;
  offline: boolean;
}

async function send<T>(path: string, body: unknown, method: string): Promise<Answer<T>> {
  let res: Response;
  const asked = askedFor(path, method);
  const pace = pacing();
  const began = pace ? performance.now() : 0;
  try {
    res = await fetch(`/api${asked}`, {
      method,
      headers: headersFor(path, body),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    pace?.request(path, method, 0, performance.now() - began);
    throw new ApiFailure(0, UNREACHABLE);
  }
  const data = await res.json().catch(() => null);
  const offline = res.headers.has(OFFLINE_HEADER);
  if (pace && !offline)
    pace.request(path, method, res.status, performance.now() - began, body, data);
  if (res.ok) return { data: data as T, offline };
  if (gatewayDown(res)) throw new ApiFailure(res.status, data?.error ?? UNREACHABLE, offline, true);
  const slug = res.status === 404 && asked !== path ? gameIn(path) : null;
  if (slug && (await onWeb(path))) {
    const e = new ApiFailure(404, "This game isn't in the app.");
    e.outside = slug;
    throw e;
  }
  const failed = new ApiFailure(
    res.status,
    (Object.hasOwn(VAGUE, data?.error ?? '') ? VAGUE[data.error] : data?.error) ??
      'Something went wrong',
    offline,
    undefined,
    data?.code,
  );
  if (isEntitlement(data?.entitlement)) failed.entitlement = data.entitlement;
  throw failed;
}

export type Loaded<T> =
  { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

/**
 * Answers known before anything loads, by the key of `useLoad`. Set only when prerendering,
 * where `Page` also leaves out its top bar.
 */
export const GivenContext = createContext<Record<string, unknown> | null>(null);

/**
 * Runs `load` whenever `key` changes. With `keep`, earlier data stays shown
 * while newer data loads. With `renew`, a renewal of the page loads it again in
 * place, unless the player only came back within that many milliseconds. Give
 * it to what a page is built on.
 */
export function useLoad<T>(
  key: string,
  load: () => Promise<T>,
  { keep = false, renew }: { keep?: boolean; renew?: number } = {},
): Loaded<T> & { retry: () => void } {
  const given = useContext(GivenContext);
  const [attempt, setAttempt] = useState(0);
  const id = `${key}#${attempt}`;
  const [state, setState] = useState<{ id: string; value: Loaded<T> }>();
  const now = useRef<{ id: string; at: number }>({ id, at: 0 });
  useEffect(() => {
    let live = true;
    now.current = { id, at: 0 };
    load().then(
      (data) => {
        if (!live) return;
        now.current.at = Date.now();
        setState({ id, value: { status: 'ready', data } });
      },
      (error) => live && setState({ id, value: { status: 'error', error } }),
    );
    return () => {
      live = false;
      now.current = { id: '', at: 0 };
    };
  }, [id]);
  useRenew(
    async (why) => {
      const was = now.current;
      if (was.id !== id || (why === 'back' && was.at && Date.now() - was.at < renew!)) return;
      const data = await load();
      if (now.current !== was) return;
      was.at = Date.now();
      setState({ id, value: { status: 'ready', data } });
    },
    renew !== undefined,
    renew !== undefined && renew > 0,
  );
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  if (given && Object.hasOwn(given, key)) return { status: 'ready', data: given[key] as T, retry };
  const shown = state && (state.id === id || (keep && state.value.status === 'ready'));
  return { ...(shown ? state.value : { status: 'loading' as const }), retry };
}

export const useApi = <T>(path: string) => useLoad(path, () => api<T>(path));

export const SessionContext = createContext<(Session & { refresh: () => Promise<void> }) | null>(
  null,
);

export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error('No session');
  return s;
}

/** Shares one answer among everything that asks within a moment, such as rows of a list. */
export function shared<T>(load: (key: string) => Promise<T>, ms = 2000) {
  let held: { key: string; at: number; value: Promise<T> } | undefined;
  const forget = () => {
    held = undefined;
  };
  forgetOnRenew(forget);
  return {
    get(key: string) {
      if (held?.key !== key || Date.now() - held.at > ms)
        held = { key, at: Date.now(), value: load(key) };
      return held.value;
    },
    forget,
  };
}
