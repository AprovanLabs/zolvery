// The one place the app asks its surroundings to act for it. Browsers and the
// Android app use the share sheet or the clipboard, and web push. A native
// host, such as an iMessage app, takes over with `setHost`.
import { webAlerts } from '../../pwa/alerts';

export interface Shared {
  /** Absolute address. */
  url: string;
  title: string;
  /** Words that go with the link. */
  text?: string;
  /**
   * True when the link's preview says it all. Browsers then pass on the link
   * alone, which messengers most reliably turn into a preview.
   */
  bare?: boolean;
  /** The table this link leads to, and the moment of its match when it has one. */
  table?: { id: string; match?: string; seq?: number };
}

/** `failed` leaves the player to copy it themselves. */
export type ShareOutcome = 'sent' | 'copied' | 'cancelled' | 'failed';

/**
 * `install` means the app must be added to the Home Screen first. `blocked`
 * means the device refuses them. `none` means they aren't possible here.
 */
export type AlertsState = 'on' | 'off' | 'install' | 'blocked' | 'none';

/** Notifications on this device. The host registers with `/api/notifications`. */
export interface Alerts {
  /** Whether they were on when last seen, without asking anyone. */
  known(): boolean;
  state(): Promise<AlertsState>;
  /** Call straight from a tap. False when the player declined. */
  enable(): Promise<boolean>;
  disable(): Promise<void>;
  /** Clears what this device holds once nobody is signed in. */
  forget?(): Promise<void>;
  /** Shows how many turns are waiting on the app's icon. */
  badge?(n: number): void;
  /** Clears notifications about a table now in sight. */
  seen?(table: string): Promise<void>;
}

export interface Host {
  /** Whether `share` opens something of the host's own. Otherwise it copies. */
  sheet(): boolean;
  /** Call straight from a tap. */
  share(s: Shared): Promise<ShareOutcome>;
  /** Null where the host offers no notifications. */
  alerts: Alerts | null;
}

/** What goes on the clipboard. */
export const shareText = (s: Shared) => (s.text && !s.bare ? `${s.text}\n${s.url}` : s.url);

const browser: Host = {
  sheet: () =>
    typeof navigator.share === 'function' &&
    typeof matchMedia === 'function' &&
    matchMedia('(pointer: coarse)').matches,
  async share(s) {
    if (browser.sheet()) {
      try {
        await navigator.share(
          s.bare ? { url: s.url } : { title: s.title, text: s.text, url: s.url },
        );
        return 'sent';
      } catch (e) {
        if ((e as Error).name === 'AbortError') return 'cancelled';
      }
    }
    try {
      await navigator.clipboard.writeText(shareText(s));
      return 'copied';
    } catch {
      return 'failed';
    }
  },
  alerts: webAlerts,
};

let current = browser;

export const host: Host = {
  sheet: () => current.sheet(),
  share: (s) => current.share(s),
  get alerts() {
    return current.alerts;
  },
};

/** Replaces parts of the browser's behavior. Null restores it. */
export function setHost(next: Partial<Host> | null) {
  current = { ...browser, ...next };
}
