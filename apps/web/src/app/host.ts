// The one place the app asks its surroundings to act for it. Browsers and the
// Android app use the share sheet or the clipboard, and web push. A native
// host, such as an iMessage app, takes over with `setHost` or announces itself
// in `window.__zolveryHost`.
import { tablePath, turnPath } from 'zolvery/platform';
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
  /**
   * True inside a conversation whose app sends invitations and moves itself.
   * Tables opened there are turn-based, and the page leaves sending to the app.
   */
  chat?: boolean;
  /** An address that opens the device's messaging app with this, where one is known to exist. */
  message?(s: Shared): string | null;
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
  message(s) {
    // Every Mac has Messages. Other desktops may have nothing for this.
    if (typeof navigator === 'undefined' || !/Macintosh/.test(navigator.userAgent ?? ''))
      return null;
    return `sms:&body=${encodeURIComponent(s.text ? `${s.text}\n${s.url}` : s.url)}`;
  },
};

/** The iOS prototype announces itself before the page loads. */
function embedded(): Host {
  const given = (globalThis as { __zolveryHost?: { origin?: string; chat?: boolean } })
    .__zolveryHost;
  if (!given?.chat || typeof location === 'undefined' || given.origin !== location.origin)
    return browser;
  return {
    chat: true,
    sheet: () => true,
    alerts: null,
    async share(s) {
      try {
        // Installed apps know only the long form of a table's link.
        const t = s.table;
        const url = t
          ? location.origin +
            (t.match === undefined ? tablePath(t.id) : turnPath(t.id, t.match, t.seq ?? 0))
          : s.url;
        await navigator.share({ url });
        return 'sent';
      } catch {
        return 'failed';
      }
    },
  };
}

let current = embedded();

export const host: Host = {
  sheet: () => current.sheet(),
  share: (s) => current.share(s),
  get alerts() {
    return current.alerts;
  },
  get chat() {
    return !!current.chat;
  },
  message: (s) => current.message?.(s) ?? null,
};

/** Replaces parts of the browser's behavior. Null restores it. */
export function setHost(next: Partial<Host> | null) {
  current = { ...browser, ...next };
}
