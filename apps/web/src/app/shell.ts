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
  SHELL_PARAM,
  WIDGET_PAIRING,
} from 'zolvery/platform';
import { bridge } from './bridge';
import { marked, recall, remember } from './memory';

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

/** Read once, before anything rewrites the address. */
function here(): { shell: Shell; platform: AppPlatform | null; pairs?: boolean } {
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
  };
  const pairs =
    found.platform === 'android' && marked('pairs', opened.searchParams.has(WIDGET_PAIRING.mark));
  // Keeps the marks out of links players share.
  const mark = opened.searchParams.get(SHELL_PARAM);
  if (mark !== null && (marked('shell', false) || mark === ALERT_SHELL)) {
    opened.searchParams.delete(SHELL_PARAM);
    if (pairs) opened.searchParams.delete(WIDGET_PAIRING.mark);
    history.replaceState(history.state, '', opened);
  }
  return { ...found, pairs };
}

const now = here();
export const { shell: SHELL, platform: PLATFORM } = now;
/** Whether the app this tab runs in can connect its widgets. */
export const PAIRS = !!now.pairs;
