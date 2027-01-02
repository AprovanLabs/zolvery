// The one place the app asks its surroundings to act for it. Browsers and the
// Android app use the share sheet or the clipboard, and web push. A native
// host, such as an iMessage app, takes over with `setHost` or announces itself
// in `window.__zolveryHost`.
import {
  type BridgeEvents,
  type BridgeShareOutcome,
  type BridgeSurface,
  type ChatTable,
  type GoneReason,
  type Haptic,
  type ListenState,
  type PushState,
  type SendOutcome,
  type TurnReason,
  tablePath,
  turnPath,
} from 'zolvery/platform';
import { webAlerts } from '../../pwa/alerts';
import { type Bridge, bridge } from './bridge';
import { toldShared } from './progress';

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
  /** Whether player `who` chose them on this device, so that `state` registers it again. */
  wanted?(who: string): boolean;
  /** `who` is the signed-in player, for hosts that remember each player's choice. */
  state(who?: string): Promise<AlertsState>;
  /** Call straight from a tap. False when the player declined. */
  enable(who?: string): Promise<boolean>;
  disable(who?: string): Promise<void>;
  /** Clears what this device holds once nobody is signed in. */
  forget?(): Promise<void>;
  /** Shows how many turns are waiting on the app's icon. */
  badge?(n: number): void;
  /** Clears notifications about a table now in sight. */
  seen?(table: string): Promise<void>;
  /** Calls `fn` when the state changes outside the page. */
  watch?(fn: () => void): () => void;
}

/** A conversation whose app sends bubbles when the page asks. */
export interface ChatHost {
  /** Tells the app where the table stands. */
  show(table: ChatTable): void;
  /** Sends a bubble after something this player did. */
  done(reason: TurnReason, table: ChatTable): Promise<SendOutcome>;
  /** Sends a bubble from a tap on Send. */
  send(table: ChatTable, url: string): Promise<BridgeShareOutcome>;
  /** Hears that a staged bubble was sent or taken back. */
  on(fn: (table: string, sent: boolean) => void): () => void;
}

/** Speech recognition a native app does itself. */
export interface Ear {
  /** Whether this version of the app has it. */
  offered(): Promise<boolean>;
  /** `off` after asking to listen means the app failed to start. */
  listen(on: boolean, hints?: string[]): Promise<ListenState>;
  on(fn: (heard: BridgeEvents['heard']) => void): () => void;
}

/** What a native app asks of the catalog at the root of one of its tabs. */
export interface RootHost {
  /** `fn` opens search and says whether it could. */
  onSearch(fn: () => boolean): () => void;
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
  /** Present where the page itself offers to send to the chat. */
  talk?: ChatHost;
  /** Present inside a native app that draws its own navigation. */
  surface?: BridgeSurface;
  /**
   * Present where this page is the root of a native app's tab of games. It
   * draws its own navigation there, and other pages open outside it.
   */
  root?: RootHost;
  /** Asks the app to explain why something can't be shown. False leaves it to the page. */
  unavailable?(reason: GoneReason, message: string): Promise<boolean>;
  /** Leaves this page for the app's own screens. */
  leave?(): void;
  /** Calls `fn` when the app wants news of a table, or of everything when none is named. */
  onWake?(fn: (table?: string) => void): () => void;
  /** Says that a board can be played. */
  ready?(): void;
  /** Says whether the phone may turn sideways. */
  turns?(on: boolean): void;
  /** Buzzes the device. False leaves it to the browser. */
  feel?(kind: Haptic): boolean;
  /** Present inside a native app, whose web view must not listen by itself. */
  ear?: Ear;
  /** An address that opens the device's messaging app with this, where one is known to exist. */
  message?(s: Shared): string | null;
}

/** What goes on the clipboard or into a message. */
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
    return `sms:&body=${encodeURIComponent(shareText(s))}`;
  },
};

const PUSH: readonly PushState[] = ['on', 'off', 'blocked', 'none'];
const pushOf = (r: { state: PushState } | null): PushState =>
  r && PUSH.includes(r.state) ? r.state : 'none';

function nativeAlerts(b: Bridge): Alerts {
  return {
    known: () => true,
    state: async () => pushOf(await b.call('pushState', {})),
    async enable() {
      const r = await b.call('enablePush', {});
      // A refusal leaves them blocked. Still off means the app couldn't register.
      if (!r || r.state === 'off') throw new Error("Couldn't turn on notifications. Try again.");
      return r.state === 'on';
    },
    async disable() {
      if (!(await b.call('disablePush', {})))
        throw new Error("Couldn't turn off notifications. Try again.");
    },
    badge: (count) => void b.call('badge', { count }),
    seen: async (table) => void (await b.call('seen', { table })),
    watch(fn) {
      const offs = [b.on('push', () => void fn()), b.on('resume', () => void fn())];
      return () => {
        for (const off of offs) off();
      };
    },
  };
}

const shared = (r: { outcome: BridgeShareOutcome } | null): BridgeShareOutcome =>
  r && ['sent', 'staged', 'cancelled'].includes(r.outcome) ? r.outcome : 'failed';

/** A native app that speaks the bridge. */
function native(b: Bridge): Host {
  const chat = b.surface === 'chat';
  return {
    surface: b.surface,
    chat,
    alerts: chat ? null : nativeAlerts(b),
    sheet: () => true,
    async share({ url, title, text, bare, table }) {
      await b.ready;
      if (!b.can('share')) return chat ? 'failed' : browser.share({ url, title, text, bare });
      const out = shared(
        await b.call('share', {
          url,
          title,
          ...(text && !bare ? { text } : {}),
          ...(table ? { table: table.id } : {}),
        }),
      );
      return out === 'staged' ? 'sent' : out;
    },
    talk: chat
      ? {
          show: (table) => void b.call('table', { table }),
          async done(reason, table) {
            const out = (await b.call('turnDone', { reason, table }))?.outcome;
            return out && ['sent', 'staged', 'failed'].includes(out) ? out : 'needsTap';
          },
          send: async (t, url) =>
            shared(await b.call('share', { url, title: t.title, table: t.id })),
          on(fn) {
            const offs = [
              b.on('sent', (d) => void fn(d.table, true)),
              b.on('withdrawn', (d) => void fn(d.table, false)),
            ];
            return () => {
              for (const off of offs) off();
            };
          },
        }
      : undefined,
    ...(b.root
      ? { root: { onSearch: (fn: () => boolean) => b.on('search', () => fn()) } }
      : {
          unavailable: async (reason: GoneReason, message: string) =>
            !!(await b.call('unavailable', { reason, message })),
          leave: () => void b.call('close', {}),
        }),
    onWake(fn) {
      const offs = [b.on('bubble', (d) => void fn(d.table)), b.on('resume', () => void fn())];
      return () => {
        for (const off of offs) off();
      };
    },
    ready: () => void b.call('ready', { path: location.pathname + location.search }),
    turns: chat ? undefined : (turns) => void b.call('orientation', { turns }),
    ear: {
      async offered() {
        await b.ready;
        return !chat && b.can('listen');
      },
      async listen(on, hints) {
        const r = await b.call('listen', hints?.length ? { on, hints } : { on });
        return r && ['on', 'off', 'blocked', 'none'].includes(r.state) ? r.state : 'off';
      },
      on: (fn) => b.on('heard', (d) => void fn(d)),
    },
    feel(kind) {
      if (!b.can('haptic')) return false;
      void b.call('haptic', { kind });
      return true;
    },
  };
}

/** The iOS prototype announces itself before the page loads. */
function embedded(): Host {
  if (bridge) return native(bridge);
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
  share: async (s) => {
    const how = await current.share(s);
    toldShared(s, how);
    return how;
  },
  get alerts() {
    return current.alerts;
  },
  get chat() {
    return !!current.chat;
  },
  message: (s) => current.message?.(s) ?? null,
  get talk() {
    return current.talk;
  },
  get surface() {
    return current.surface;
  },
  get root() {
    return current.root;
  },
  unavailable: async (reason, message) => (await current.unavailable?.(reason, message)) ?? false,
  get leave() {
    return current.leave;
  },
  onWake: (fn) => current.onWake?.(fn) ?? (() => {}),
  ready: () => current.ready?.(),
  turns: (on) => current.turns?.(on),
  feel: (kind) => current.feel?.(kind) ?? false,
  get ear() {
    return current.ear;
  },
};

/** Replaces parts of the browser's behavior. Null restores it. */
export function setHost(next: Partial<Host> | null) {
  current = { ...browser, ...next };
}
