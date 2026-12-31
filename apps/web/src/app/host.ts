// The one place the app asks its surroundings to act for it. Browsers and the
// Android app use the share sheet or the clipboard. A native host, such as an
// iMessage app, takes over with `setHost`.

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

export interface Host {
  /** Whether `share` opens something of the host's own. Otherwise it copies. */
  sheet(): boolean;
  /** Call straight from a tap. */
  share(s: Shared): Promise<ShareOutcome>;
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
};

let current = browser;

export const host: Host = {
  sheet: () => current.sheet(),
  share: (s) => current.share(s),
};

/** Replaces parts of the browser's behavior. Null restores it. */
export function setHost(next: Partial<Host> | null) {
  current = { ...browser, ...next };
}
