// The connection to a native app that shows this page in its web view.
import {
  type AppPlatform,
  BRIDGE_HANDLER,
  BRIDGE_VERSION,
  type BridgeArgs,
  type BridgeCall,
  type BridgeEvent,
  type BridgeEvents,
  type BridgeHost,
  type BridgeReply,
  type BridgeRequest,
  type BridgeResult,
  type BridgeStyle,
  type BridgeSurface,
  isAppPlatform,
  versionIn,
} from 'zolvery/platform';

/** How long the app has to answer `hello` before the page carries on without it. */
const HELLO_MS = 3000;
/** Replies awaited at once over a transport without replies of its own. */
const MOST_WAITING = 64;

type Post = (json: string) => unknown;
type Listener<E extends BridgeEvent> = (data: BridgeEvents[E]) => unknown;

export interface Bridge {
  surface: BridgeSurface;
  platform: AppPlatform;
  /** The app's release, when it says. */
  version?: string;
  /** Whether this page is the root of the app's tab of games. */
  root: boolean;
  /** Resolves once the app has said what it supports. */
  ready: Promise<void>;
  /** Whether the app supports a call. False until `ready`. */
  can(call: BridgeCall): boolean;
  /** Resolves to null when the app doesn't support the call or it failed. */
  call<C extends BridgeCall>(call: C, args: BridgeArgs<C>): Promise<BridgeResult<C> | null>;
  style(): BridgeStyle;
  /** Hears an event. Returning false declines it. */
  on<E extends BridgeEvent>(event: E, fn: Listener<E>): () => void;
}

interface Surroundings {
  __zolveryHost?: Partial<BridgeHost>;
  __zolveryBridge?: { receive(json: string): boolean; reply(json: string): void };
  webkit?: { messageHandlers?: Record<string, { postMessage: Post } | undefined> };
  [BRIDGE_HANDLER]?: { postMessage: Post };
  location?: { origin: string };
}

const parse = (json: unknown): any => {
  if (typeof json !== 'string') return json && typeof json === 'object' ? json : null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};
const isStyle = (s: unknown): s is BridgeStyle => s === 'compact' || s === 'expanded';

/** Connects to the app that announced itself, if there is one. */
export function openBridge(at: Surroundings = globalThis as Surroundings): Bridge | null {
  const given = at.__zolveryHost;
  if (!given || typeof given.v !== 'number' || given.v < BRIDGE_VERSION) return null;
  if (!at.location || given.origin !== at.location.origin) return null;
  const surface = given.surface;
  if (surface !== 'app' && surface !== 'chat') return null;

  const waiting = new Map<number, (r: BridgeReply | null) => void>();
  let ids = 0;
  const kit = at.webkit?.messageHandlers?.[BRIDGE_HANDLER];
  const other = at[BRIDGE_HANDLER];
  let post: (r: BridgeRequest) => Promise<BridgeReply | null>;
  if (typeof kit?.postMessage === 'function')
    post = async (r) => parse(await kit.postMessage(JSON.stringify(r)));
  else if (typeof other?.postMessage === 'function')
    post = (r) =>
      new Promise((done) => {
        const id = ++ids;
        if (waiting.size >= MOST_WAITING) {
          const [oldest, drop] = waiting.entries().next().value!;
          waiting.delete(oldest);
          drop(null);
        }
        waiting.set(id, done);
        other.postMessage(JSON.stringify({ ...r, id }));
      });
  else return null;

  const ask = async <C extends BridgeCall>(call: C, args: BridgeArgs<C>) => {
    try {
      const r = await post({ v: BRIDGE_VERSION, call, args });
      return r?.ok ? ((r.result ?? {}) as BridgeResult<C>) : null;
    } catch {
      return null;
    }
  };

  let able = new Set<string>();
  let style: BridgeStyle = 'expanded';
  const listeners = new Map<string, Set<(data: any) => unknown>>();
  const tell = (event: string, data: object) => {
    const all = listeners.get(event);
    if (!all?.size) return false;
    let taken = false;
    for (const fn of [...all]) if (fn(data) !== false) taken = true;
    return taken;
  };

  at.__zolveryBridge = {
    receive(json) {
      const m = parse(json);
      if (!m || typeof m.event !== 'string') return false;
      const data = m.data && typeof m.data === 'object' ? m.data : {};
      if (m.event === 'style') {
        if (!isStyle(data.style)) return false;
        style = data.style;
        tell('style', data);
        return true;
      }
      return tell(m.event, data);
    },
    reply(json) {
      const r = parse(json);
      const done = waiting.get(r?.id);
      if (!done) return;
      waiting.delete(r.id);
      done(r);
    },
  };

  let late: ReturnType<typeof setTimeout> | undefined;
  const hello = ask('hello', { versions: [BRIDGE_VERSION], surface }).then((r) => {
    if (!r || r.v !== BRIDGE_VERSION) return;
    able = new Set(Array.isArray(r.capabilities) ? r.capabilities : []);
    if (isStyle(r.style) && r.style !== style) {
      style = r.style;
      tell('style', { style });
    }
  });
  const ready = Promise.race([
    hello,
    new Promise<void>((done) => {
      late = setTimeout(done, HELLO_MS);
    }),
  ]).finally(() => clearTimeout(late));

  const can = (call: BridgeCall) => able.has(call);
  return {
    surface,
    platform: isAppPlatform(given.platform) ? given.platform : 'ios',
    ...(versionIn(given.build) ? { version: versionIn(given.build) } : {}),
    root: surface === 'app' && given.root === true,
    ready,
    can,
    async call(call, args) {
      await ready;
      return can(call) ? ask(call, args) : null;
    },
    style: () => style,
    on(event, fn) {
      const all = listeners.get(event) ?? new Set();
      listeners.set(event, all);
      all.add(fn);
      return () => void all.delete(fn);
    },
  };
}

/** The native app around this page, or null in a browser. */
export const bridge = openBridge();

/** Whether any app, however old or unfamiliar, shows signs of hosting this page. */
export function hosted(at: Surroundings = globalThis as Surroundings): boolean {
  const kit = at.webkit?.messageHandlers;
  // The iOS prototype named its handler `zolvery`.
  return !!(at.__zolveryHost || at[BRIDGE_HANDLER] || kit?.[BRIDGE_HANDLER] || kit?.zolvery);
}
