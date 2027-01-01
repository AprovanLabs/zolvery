// Where the site is running, which decides what it offers and whether it may sell anything.
import {
  ANDROID_PACKAGE,
  ANDROID_SHELL,
  APP_PARAM,
  type AppPlatform,
  IOS_AGENT,
  inApp,
  SHELL_PARAM,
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
  /** Whether a native app announced itself, even one this page can't talk to. */
  hosted?: boolean;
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
  // A notification can open the app without the mark. The browser shares this
  // storage, so it counts only in an app's window.
  const known = at.known(launched);
  const store = at.remember(launched || (known && at.installed));
  if (!store) return null;
  return ios ? 'ios' : 'android';
}

export function shellOf(at: Surroundings): Shell {
  if (at.hosted) return 'store';
  const store = storeOf(at);
  if (at.framed || /^\/embed(\/|$)/.test(at.url.pathname)) return 'embed';
  return store ? 'store' : 'web';
}

/** The one answer to whether prices, ways to buy, and requests for tips may be shown. */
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

/** What decides where a feature, route, or slot entry is offered. */
export interface Reach {
  /** True for what phone apps leave out. */
  webOnly?: boolean;
  /** True for what asks for money. Only places where `sells()` allows it offer this. */
  sells?: boolean;
}

/** Whether this place offers something marked with `Reach`. */
export const offeredIn = (x: Reach, shell: Shell, platform: AppPlatform | null) =>
  !(platform && x.webOnly) && (!x.sells || sells(shell));

/** Reads of the API that a phone app narrows to its catalog. */
const NARROWED = /^\/(games(\/[^/?]+)?|today|players\/[^/?]+\/matches)(\?|$)/;

/** An API path as this platform asks for it. */
export const narrowed = (path: string, platform: AppPlatform | null) =>
  platform && NARROWED.test(path)
    ? `${path}${path.includes('?') ? '&' : '?'}${APP_PARAM}=${platform}`
    : path;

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
function here(): { shell: Shell; platform: AppPlatform | null } {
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
    hosted: !!bridge || !!(globalThis as { __zolveryHost?: unknown }).__zolveryHost,
    remember: (now) => marked('shell', now),
    known(now) {
      if (now) remember('shell', true);
      return now || recall('shell') === true;
    },
  };
  const found = {
    shell: shellOf(at),
    platform: platformOf(at, bridge?.platform),
  };
  // Keeps the mark out of links players share.
  if (opened.searchParams.has(SHELL_PARAM) && marked('shell', false)) {
    opened.searchParams.delete(SHELL_PARAM);
    history.replaceState(history.state, '', opened);
  }
  return found;
}

export const { shell: SHELL, platform: PLATFORM } = here();
