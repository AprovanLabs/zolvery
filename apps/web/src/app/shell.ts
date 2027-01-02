// Where the site is running, which decides what it offers and whether it may sell anything.
import {
  type Actor,
  ALERT_SHELL,
  ANDROID_PACKAGE,
  ANDROID_SHELL,
  APP_PARAM,
  type AppPlatform,
  BUILD_MARK,
  type BuildChannel,
  can,
  type FlagClient,
  INTERNAL_CHANNEL,
  IOS_AGENT,
  inApp,
  internalAgent,
  isWidgetKey,
  PUSH_LINK,
  SHELL_PARAM,
  UNKNOWN_CLIENT,
  WIDGET_PAIRING,
} from 'zolvery/platform';
import { bridge, hosted } from './bridge';
import { forget, marked, recall, remember } from './memory';

/** `store` is an app from an app store. `embed` is a page inside another site. */
export type Shell = 'web' | 'store' | 'embed';

export interface Surroundings {
  url: URL;
  referrer: string;
  agent: string;
  framed: boolean;
  /** Whether this window is an installed app's. */
  installed: boolean;
  /** Remembers for this tab that the app opened it. */
  remember: (now: boolean) => boolean;
  /** Remembers on this device that the app has run here. */
  known: (now: boolean) => boolean;
  /** Whether the Android app that last opened this browser was an internal build. */
  internal?: boolean;
}

/**
 * Whether the Android app that opened `url` is an internal test build. Every address such a
 * build opens says so, and every other build's leaves it out. That is kept on the device, as
 * `challengeIn` keeps its challenge.
 */
export function internalIn(url: URL): boolean {
  const q = url.searchParams;
  if (q.getAll(SHELL_PARAM).includes(ANDROID_SHELL)) {
    const now = q.get(BUILD_MARK) === INTERNAL_CHANNEL;
    if (now) remember(BUILD_MARK, true);
    else forget(BUILD_MARK);
    return now;
  }
  return recall<unknown>(BUILD_MARK) === true;
}

const android = (at: Surroundings) =>
  at.url.searchParams.getAll(SHELL_PARAM).includes(ANDROID_SHELL) ||
  at.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`);

/** The platform of the app store app this page runs in, or null. */
export function storeOf(at: Surroundings): AppPlatform | null {
  const ios = at.agent.includes(IOS_AGENT);
  const launched = ios || android(at);
  // A notification can open the app without the mark. The browser and the
  // installed web app share this storage, so it counts only in an app's window
  // that a notification opened.
  const known = at.known(launched);
  const alerted = at.url.searchParams.get(SHELL_PARAM) === ALERT_SHELL;
  const store = at.remember(launched || (known && at.installed && alerted));
  if (!store) return null;
  return ios ? 'ios' : 'android';
}

export function shellOf(at: Surroundings): Shell {
  const store = storeOf(at);
  if (at.framed || /^\/embed(\/|$)/.test(at.url.pathname)) return 'embed';
  return store ? 'store' : 'web';
}

/**
 * Whether this page is surely in an ordinary browser, for what must never run
 * in a phone app. Stricter than `shellOf`: any sign of an app, an older build,
 * a widget, or a sign-in an app began rules the tab out. `lenient` accepts the windows
 * notifications and failed sign-ins open in ordinary browsers, for what players reach that way.
 */
export function openWeb(
  at: Surroundings,
  hosted: boolean,
  doubt: (now: boolean) => boolean,
  lenient = false,
) {
  const { pathname, searchParams: q } = at.url;
  const shell = shellOf(at);
  const marks = q.getAll(SHELL_PARAM);
  const doubtful =
    hosted ||
    shell === 'store' ||
    /zolvery/i.test(at.agent) ||
    (lenient ? marks.some((m) => m !== ALERT_SHELL) : marks.length > 0) ||
    q.get('from') === 'widget' ||
    /^android-app:\/\/[^/]*zolvery/i.test(at.referrer) ||
    // An installed window on a device the app has run on may be the app's.
    (at.installed && at.known(false)) ||
    // Android's web views, such as the one that picks a widget.
    (/Android/.test(at.agent) && /; wv\)/.test(at.agent)) ||
    /^\/(widget|chat)(\/|$)/.test(pathname) ||
    // Where a sign-in begun in an app ends when its browser sheet lost track of it.
    (!lenient && pathname === '/signin' && (q.has('error') || q.has('done')));
  return !doubt(doubtful) && shell === 'web';
}

function appClient(at: Surroundings, platform: AppPlatform, version?: string): FlagClient {
  const internal = platform === 'ios' ? internalAgent(at.agent) : !!at.internal;
  const channel: BuildChannel | undefined = internal ? INTERNAL_CHANNEL : undefined;
  return { platform, ...(version ? { version } : {}), ...(channel ? { channel } : {}) };
}

/** The client release flags are judged for in this tab. */
export function clientIn(
  at: Surroundings,
  app: { surface: string; platform: AppPlatform; version?: string } | null,
  hosted: boolean,
  doubt: (now: boolean) => boolean,
): FlagClient {
  if (openWeb(at, hosted, doubt, true)) return { platform: 'web' };
  if (at.framed || /^\/(embed|chat)(\/|$)/.test(at.url.pathname)) return UNKNOWN_CLIENT;
  if (app) {
    if (app.surface !== 'app') return UNKNOWN_CLIENT;
    return appClient(at, app.platform, app.version);
  }
  const store = storeOf(at);
  if (store) return appClient(at, store);
  // An installed window on a device the Android app has run on may be the app's.
  return at.installed && at.known(false) && !hosted ? appClient(at, 'android') : UNKNOWN_CLIENT;
}

/** The one answer to whether prices and ways to buy may be shown. */
export const sells = (shell: Shell) => shell === 'web';

/**
 * The phone app whose catalog and limits apply. The iOS prototype, known only
 * by its user agent, keeps the whole site.
 */
export function platformOf(at: Surroundings, bridged?: AppPlatform): AppPlatform | null {
  if (bridged) return bridged;
  if (at.framed) return null;
  return storeOf(at) === 'android' ? 'android' : null;
}

/**
 * What phone apps leave out. `true` leaves it out of every app. `'staff'` marks
 * moderators' tools, which the Android app keeps for signed-in moderators.
 */
export type WebOnly = boolean | 'staff';

/** Whether this place can offer moderators' tools to anyone. */
export const staffed = (platform: AppPlatform | null) => !platform || platform === 'android';

/** Whether this place offers something marked `webOnly` to `actor`. */
export function admits(webOnly: WebOnly | undefined, actor: Actor | null, platform = PLATFORM) {
  if (!platform || !webOnly) return true;
  return webOnly === 'staff' && staffed(platform) && !!actor && can(actor, 'moderate');
}

/** Reads of the API that a phone app narrows to its catalog. */
const NARROWED = /^\/(games(\/[^/?]+)?|today|players\/[^/?]+\/matches)(\?|$)/;

/**
 * An API path as this platform asks for it. `staff` is set for a moderator in
 * an app that keeps their tools: they may open any one game, and `'page'` on a
 * moderation page reads the whole catalog.
 */
export function narrowed(path: string, platform: AppPlatform | null, staff?: Staff) {
  if (!platform || !NARROWED.test(path)) return path;
  if (staff === 'page' || (staff && gameIn(path))) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${APP_PARAM}=${platform}`;
}

/** Whether a moderator is here, or on one of their own pages. */
export type Staff = false | 'viewer' | 'page';

/** Whether this place offers a game. The open web offers every one. */
export const offersHere = (g: Parameters<typeof inApp>[0], platform = PLATFORM) =>
  !platform || inApp(g);

/** The slug of the one game an API path reads, or null. */
export function gameIn(path: string): string | null {
  const m = /^\/games\/([^/?]+)$/.exec(path);
  try {
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

/** Whether this window is an installed app's. */
export const installed = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true ||
  document.referrer.startsWith('android-app://');

/**
 * The challenge the Android app opened `url` with, or the one it gave last. That is kept on
 * the device, because a tab the browser brings back after being closed has neither.
 */
export function challengeIn(url: URL): string | null {
  const given = url.searchParams.get(PUSH_LINK.mark);
  if (isWidgetKey(given)) {
    remember(PUSH_LINK.mark, given);
    return given;
  }
  if (url.searchParams.get(SHELL_PARAM) === ANDROID_SHELL) {
    forget(PUSH_LINK.mark);
    return null;
  }
  const kept = recall<unknown>(PUSH_LINK.mark);
  return isWidgetKey(kept) ? kept : null;
}

/** Read once, before anything rewrites the address. */
function here(): {
  shell: Shell;
  platform: AppPlatform | null;
  pairs?: boolean;
  push?: string | null;
  open?: boolean;
  client?: FlagClient;
  shared?: FlagClient;
} {
  if (
    typeof document === 'undefined' ||
    typeof location === 'undefined' ||
    !location.href ||
    typeof matchMedia !== 'function'
  )
    return { shell: 'web', platform: null };
  const opened = new URL(location.href);
  const at: Surroundings = {
    url: opened,
    referrer: document.referrer,
    agent: navigator.userAgent,
    framed: window.top !== window,
    installed: installed(),
    remember: (now) => marked('shell', now),
    known(now) {
      if (now) remember('shell', true);
      return now || recall('shell') === true;
    },
    internal: !bridge && internalIn(opened),
  };
  const found = {
    shell: bridge ? ('store' as const) : shellOf(at),
    platform: platformOf(at, bridge?.platform),
    open: openWeb(at, hosted(), (now) => marked('closed', now)),
    client: clientIn(at, bridge, hosted(), (now) => marked('inapp', now)),
    shared: at.known(false) ? appClient(at, 'android') : undefined,
  };
  const pairs =
    found.platform === 'android' && marked('pairs', opened.searchParams.has(WIDGET_PAIRING.mark));
  const push = found.platform === 'android' ? challengeIn(opened) : null;
  // Keeps the marks out of links players share.
  const mark = opened.searchParams.get(SHELL_PARAM);
  if (mark !== null && (marked('shell', false) || mark === ALERT_SHELL)) {
    opened.searchParams.delete(SHELL_PARAM);
    if (pairs) opened.searchParams.delete(WIDGET_PAIRING.mark);
    opened.searchParams.delete(PUSH_LINK.mark);
    opened.searchParams.delete(BUILD_MARK);
    history.replaceState(history.state, '', opened);
  }
  return { ...found, pairs, push };
}

const now = here();
export const { shell: SHELL, platform: PLATFORM } = now;
/** Whether the app this tab runs in can connect its widgets. */
export const PAIRS = !!now.pairs;
/** The challenge that links notifications to the app this tab runs in, when it shows its own. */
export const PUSH_CHALLENGE = now.push ?? null;

/** An address only the Android app answers. */
export function appIntent(callback: string, step: string, q: Record<string, string> = {}) {
  const [scheme, at] = callback.split('://');
  const query = new URLSearchParams(q).toString();
  return `intent://${at}/${step}${query ? `?${query}` : ''}#Intent;scheme=${scheme};package=${ANDROID_PACKAGE};end`;
}
/** Whether this tab is surely an ordinary browser's. False where that can't be told. */
export const OPEN_WEB = !!now.open;
/** Where this tab runs, as release flags judge it. Null where that can't be told. */
export const CLIENT = now.client ?? null;
/** Whether plans and their prices may be shown. Internal test builds preview them without selling. */
export const previews = () => sells(SHELL) || (SHELL === 'store' && !!CLIENT?.channel);
/**
 * The client this browser's notifications belong to. Chrome shares them with the Android
 * app, so they count as the app's once it has run here.
 */
export const ALERTS_CLIENT: FlagClient | null =
  CLIENT?.platform === 'web' && now.shared ? now.shared : CLIENT;
