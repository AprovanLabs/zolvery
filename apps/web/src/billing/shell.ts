// Where the site is running, which decides whether it may sell anything.
import { ANDROID_PACKAGE, ANDROID_SHELL, IOS_AGENT, SHELL_PARAM } from 'zolvery/platform';

/** `store` is an app from an app store. `embed` is a page inside another site. */
export type Shell = 'web' | 'store' | 'embed';

export function shellOf(at: {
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
}): Shell {
  const launched =
    at.url.searchParams.getAll(SHELL_PARAM).includes(ANDROID_SHELL) ||
    at.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`) ||
    at.agent.includes(IOS_AGENT);
  // A notification can open the app without the mark. The browser shares this
  // storage, so it counts only in an app's window.
  const known = at.known(launched);
  const store = at.remember(launched || (known && at.installed));
  if (at.framed || /^\/embed(\/|$)/.test(at.url.pathname)) return 'embed';
  return store ? 'store' : 'web';
}

/** The one answer to whether prices and ways to buy may be shown. */
export const sells = (shell: Shell) => shell === 'web';
