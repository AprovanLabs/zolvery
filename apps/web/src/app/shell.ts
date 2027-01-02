// Where the site is running, which decides what it offers and whether it may sell anything.
import {
  type Actor,
  ALERT_SHELL,
  ANDROID_PACKAGE,
  ANDROID_SHELL,
  APP_PARAM,
  type AppPlatform,
  can,
  IOS_AGENT,
  inApp,
  isWidgetKey,
  PUSH_LINK,
  SHELL_PARAM,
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
 * a widget, or a sign-in an app began rules the tab out.
 */
export function openWeb(at: Surroundings, hosted: boolean, doubt: (now: boolean) => boolean) {
  const { pathname, searchParams: q } = at.url;
  const shell = shellOf(at);
  const doubtful =
    hosted ||
    shell === 'store' ||
    /zolvery/i.test(at.agent) ||
    q.has(SHELL_PARAM) ||
    q.get('from') === 'widget' ||
    /^android-app:\/\/[^/]*zolvery/i.test(at.referrer) ||
    // An installed window on a device the app has run on may be the app's.
    (at.installed && at.known(false)) ||
    // Android's web views, such as the one that picks a widget.
    (/Android/.test(at.agent) && /; wv\)/.test(at.agent)) ||
    /^\/(widget|chat)(\/|$)/.test(pathname) ||
    // Where a sign-in begun in an app ends when its browser sheet lost track of it.
    (pathname === '/signin' && (q.has('error') || q.has('done')));
  return !doubt(doubtful) && shell === 'web';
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
  };
  const found = {
    shell: bridge ? ('store' as const) : shellOf(at),
    platform: platformOf(at, bridge?.platform),
    open: openWeb(at, hosted(), (now) => marked('closed', now)),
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
