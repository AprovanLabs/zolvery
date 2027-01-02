/** `GET /api/notifications`, and the answer to turning them on or off. */
export interface NotificationState {
  /** The public key browsers subscribe with, in base64url. */
  key: string;
  /** Whether this session's device gets notifications. */
  on: boolean;
  /** The ways this server can deliver them, such as `web`. */
  transports: string[];
  /** The way this session's device gets them, when it is on. */
  transport?: string;
}

/**
 * `POST /api/notifications` turns notifications on for this session's device.
 * `POST /api/notifications/off` turns them off.
 */
export interface Subscribe {
  /** Defaults to `web`. `apns` reaches the iPhone app. `fcm` reaches the Android app. */
  transport?: string;
  /**
   * Where the push service takes messages for this device, an APNs device token
   * in hex, or a Firebase installation ID.
   */
  endpoint: string;
  /** The keys of a browser or of the Android app, in base64url. */
  keys?: { p256dh: string; auth: string };
  /** Which APNs service issued the token. Defaults to `production`. */
  environment?: ApnsEnvironment;
}

export const APNS = 'apns';
export type ApnsEnvironment = 'production' | 'sandbox';

/** What happened at a table that a notification tells of. */
export type TableAlertKind = 'joined' | 'invited' | 'started' | 'turn' | 'over' | 'rematch';
/** The same, or news of a friend request. */
export type AlertKind = TableAlertKind | 'friend';

/** What the iPhone app receives through APNs. */
export interface ApnsMessage {
  aps: {
    alert: { title: string; body: string };
    badge: number;
    sound: 'default';
    'thread-id': string;
    /** Lets the app attach `zolvery.image` before showing it. */
    'mutable-content'?: 1;
  };
  zolvery: {
    kind: AlertKind;
    /** Absent for news that isn't about a table. */
    table?: string;
    /** Path on this site opened on a tap. */
    path: string;
    /** The widget entry a watch opens on a tap, for news of a match. */
    widget?: string;
    /** Absolute address of the table's preview picture. */
    image?: string;
  };
}

export const FCM = 'fcm';

/** What the Android app receives through FCM, encrypted as web push is (RFC 8291). */
export interface FcmMessage {
  kind: AlertKind;
  title: string;
  body: string;
  /** Path on this site opened on a tap. */
  path: string;
  tag: string;
  badge: number;
  /** Absolute address of the table's preview picture. */
  image?: string;
}

/**
 * The data of an FCM message. `sealed` is an encrypted `FcmMessage` in base64url.
 * `wake` only tells widgets to refresh.
 */
export type FcmData = { sealed: string } | { wake: '1' };

/** The public values the Android app starts Firebase with. */
export interface FcmClient {
  project: string;
  /** `1:<sender>:android:<id>`. */
  app: string;
  key: string;
}

/**
 * How an app that can't read the session gets notifications for it. The app keeps a
 * random `verifier` and adds `?push=<SHA-256 of it, base64url>` to each page it opens.
 * The page approves that challenge with its session, and the app collects the approval.
 */
export const PUSH_LINK = {
  mark: 'push',
  /** `POST` with the session cookie approves, or asks how an approval stands. */
  linkPath: '/api/notifications/link',
  /** `POST` without a session, from the app. */
  claimPath: '/api/notifications/claim',
  /** `<callback>/on?code=` hands the app an approval. */
  callback: 'app.aprovan.zolvery://push',
} as const;

export interface LinkPush {
  challenge: string;
  /**
   * Links without asking, for a player who chose notifications before. It holds for a
   * session that has web push, or for the player this device served last.
   */
  again?: true;
  /** Asks how an earlier approval stands. */
  code?: string;
}

export type PushRefusal = 'declined' | 'blocked' | 'failed';
export interface PushLink {
  /** `waiting` while the app has yet to collect it. */
  outcome: 'waiting' | 'on' | PushRefusal;
  /** Hand this to the app. Absent with `again`. */
  code?: string;
  /** The app has taken up `code` and is asking the player. */
  taken?: true;
}

/**
 * The app's side. With `code` alone it checks an approval; with a device too it
 * collects it. Without `code` it brings the device in step with the server.
 */
export interface ClaimPush {
  verifier: string;
  code?: string;
  /** Ends the approval `code` without linking. */
  refused?: PushRefusal;
  endpoint?: string;
  keys?: { p256dh: string; auth: string };
  /** The endpoint linked before, when Firebase has replaced it. */
  was?: string;
  /** What the last link answered, naming its player to this device alone. */
  owner?: string;
  /** Unlinks this device. */
  off?: true;
}
export interface PushClaim {
  client: FcmClient;
  /** Whether this device gets notifications. */
  on: boolean;
  /** An approval waits for this device's `endpoint` and `keys`. */
  wanted?: true;
  owner?: string;
  /**
   * The app forgets `owner`: the player turned notifications off, or the link lapsed too
   * long ago to come back.
   */
  ended?: true;
}

/**
 * `POST /api/notifications/hold` delays notifications about what the caller
 * does at a table for a few seconds, so a chat app can pass the news along
 * itself. Send it before moving.
 */
export interface HoldNotifications {
  table: string;
}

/**
 * `POST /api/notifications/sent` drops the held notifications, because the
 * caller passed the news along. `players` limits that to some of them.
 */
export interface SentNotifications extends HoldNotifications {
  players?: string[];
}

/** Names a table's notification, so a newer one replaces it. */
export const notificationTag = (table: string) => `table-${table}`;

/** A digest of Zolvery's logo, written by `pnpm icons`. */
const LOGO = 'b89a2291';
const appIcon = (name: string) => `/pwa/${name}-${LOGO}.png`;
/** Addresses of Zolvery's icons. A redrawn logo moves them, so no cache shows an old one. */
export const APP_ICONS = {
  favicon: appIcon('favicon'),
  touch: appIcon('apple-touch-icon'),
  small: appIcon('icon-192'),
  large: appIcon('icon-512'),
  maskable: appIcon('maskable-512'),
  badge: appIcon('badge'),
};

/** What a browser receives, in the declarative web push format. */
export interface PushMessage {
  web_push: 8030;
  /** Turns waiting on the player. Older Safari reads it inside `notification`. */
  app_badge: number;
  /** True when the page it opens is offered only on the website, so no app should claim it. */
  web_only?: true;
  notification: {
    title: string;
    body: string;
    lang: 'en';
    /** Absolute address opened on a tap. */
    navigate: string;
    tag: string;
    renotify: true;
    icon: string;
    badge: string;
    image?: string;
    app_badge: number;
  };
}
