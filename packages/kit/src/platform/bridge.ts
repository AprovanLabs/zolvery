// How the site talks to a native app that shows it in a web view.
// `docs/app-contract.md` describes the same for native code. Installed apps
// lag behind the site, so changes only add.
import type { AppPlatform } from './app';
import type { Table } from './tables';

export const BRIDGE_VERSION = 2;
/** Name of the WebKit message handler, and of the object other hosts expose. */
export const BRIDGE_HANDLER = 'zolveryBridge';

/** `app` is the app itself. `chat` is a sheet inside a conversation. */
export type BridgeSurface = 'app' | 'chat';
export type BridgeStyle = 'compact' | 'expanded';

/** `window.__zolveryHost`, set by the app before the page loads. */
export interface BridgeHost {
  v: number;
  origin: string;
  surface: BridgeSurface;
  build?: string;
  /** Defaults to `ios`. */
  platform?: AppPlatform;
  /**
   * True for the web view at the root of the app's tab of games. It keeps the
   * catalog's pages, draws its own way back, and hands every other page to `openApp`.
   */
  root?: boolean;
}

export type TurnReason = 'invite' | 'move' | 'over' | 'rematch' | 'start';
export type SendOutcome = 'sent' | 'staged' | 'needsTap' | 'failed';
export type BridgeShareOutcome = 'sent' | 'staged' | 'cancelled' | 'failed';
export type GoneReason = 'closed' | 'barred' | 'removed' | 'notInApp' | 'offline';
export type PushState = 'on' | 'off' | 'blocked' | 'none';
export type Haptic = 'tap' | 'success' | 'warning';
export type ListenState = 'on' | 'off' | 'blocked' | 'none';
/** Most phrases a `listen` call hints at, and the longest of them. */
export const HINTS = { count: 40, length: 80 } as const;

/** Longest texts a bubble carries. */
export const CAPTIONS = { caption: 80, subcaption: 80, summary: 160 } as const;

/** A table as a chat app needs it. Holds nothing hidden. */
export interface ChatTable {
  id: string;
  game: string;
  title: string;
  rev: number;
  status: Table['status'];
  seated: boolean;
  myTurn: boolean;
  /** True while a seat waits for someone. */
  invite: boolean;
  players: { id: string; name: string }[];
  /** Null before a match exists, and for an invitation nobody has moved in. */
  match: { id: string; seq: number } | null;
  /** Words that read correctly for everyone in the chat. */
  caption: string;
  subcaption: string;
  summary: string;
}

type None = Record<string, never>;

/** Calls from the page: `[args, result]`. */
export interface BridgeCalls {
  hello: [
    { versions: number[]; surface: BridgeSurface },
    { v: number; capabilities: string[]; style: BridgeStyle },
  ];
  route: [{ path: string; title: string; canGoBack: boolean }, None];
  ready: [{ path: string }, None];
  sessionChanged: [{ id: string | null; name: string; guest: boolean }, None];
  share: [
    { url: string; title: string; text?: string; table?: string },
    { outcome: BridgeShareOutcome },
  ];
  table: [{ table: ChatTable }, None];
  turnDone: [{ reason: TurnReason; table: ChatTable }, { outcome: SendOutcome }];
  /** Explains why a page can't be shown. The app offers no way around it. */
  unavailable: [{ reason: GoneReason; message: string }, None];
  expand: [None, None];
  close: [None, None];
  openApp: [{ path: string }, None];
  openOutside: [{ url: string }, None];
  pushState: [None, { state: PushState }];
  enablePush: [None, { state: PushState }];
  disablePush: [None, { state: PushState }];
  badge: [{ count: number }, None];
  seen: [{ table: string }, None];
  haptic: [{ kind: Haptic }, None];
  orientation: [{ turns: boolean }, None];
  /** StoreKit's signed `AppTransaction`, or null when there is none. */
  appTransaction: [None, { jws: string | null }];
  /** Turns the app's speech recognition on or off. `hints` are phrases likely to be said. */
  listen: [{ on: boolean; hints?: string[] }, { state: ListenState }];
  /** The reload a `refresh` event began is over. */
  refreshed: [None, None];
}
export type BridgeCall = keyof BridgeCalls;
export type BridgeArgs<C extends BridgeCall> = BridgeCalls[C][0];
export type BridgeResult<C extends BridgeCall> = BridgeCalls[C][1];

/** Events from the app. */
export interface BridgeEvents {
  style: { style: BridgeStyle };
  bubble: { table: string };
  resume: None;
  sent: { table: string };
  withdrawn: { table: string };
  navigate: { path: string };
  back: None;
  push: { state: PushState };
  /** Words heard so far, or a whole phrase with `final`. `stopped` says listening ended. */
  heard: { text?: string; final?: boolean; stopped?: ListenState };
  /** At the root: the player pulled to refresh. */
  refresh: None;
  /** At the root: opens search. */
  search: None;
}
export type BridgeEvent = keyof BridgeEvents;

/** `id` pairs a reply with its call where the transport has no reply of its own. */
export type BridgeRequest = { v: number; call: BridgeCall; args: object; id?: number };
export type BridgeReply =
  | { ok: true; result: object; id?: number }
  | { ok: false; error: 'unsupported' | 'invalid' | 'failed'; id?: number };
export type BridgeNews = { v: number; event: BridgeEvent; data: object };
