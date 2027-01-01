/** `GET /api/notifications`, and the answer to turning them on or off. */
export interface NotificationState {
  /** The public key browsers subscribe with, in base64url. */
  key: string;
  /** Whether this session's device gets notifications. */
  on: boolean;
  /** The ways this server can deliver them, such as `web`. */
  transports: string[];
}

/**
 * `POST /api/notifications` turns notifications on for this session's device.
 * `POST /api/notifications/off` turns them off.
 */
export interface Subscribe {
  /** Defaults to `web`. `apns` reaches the iPhone app. */
  transport?: string;
  /** Where the push service takes messages for this device, or an APNs device token in hex. */
  endpoint: string;
  /** A browser's keys, in base64url. */
  keys?: { p256dh: string; auth: string };
  /** Which APNs service issued the token. Defaults to `production`. */
  environment?: ApnsEnvironment;
}

/** Why turning notifications on failed on the device, before the server was asked to register it. */
export const NOTIFICATION_FAILURES = [
  /** The player refused permission, or closed the question without answering. */
  'denied',
  'dismissed',
  /** The browser refused at once, without asking the player. */
  'unasked',
  /** Asking for permission failed. */
  'permission',
  /** The browser's service worker wasn't ready. */
  'worker',
  /** The browser's push service gave no subscription. */
  'subscribe',
  /** The server couldn't be reached. */
  'unreachable',
  /** Registering again after signing back in failed. */
  'restore',
  /** A native app couldn't turn them on. */
  'app',
] as const;
export type NotificationFailure = (typeof NOTIFICATION_FAILURES)[number];

/** The kind of page a player was on. */
export const NOTIFICATION_PAGES = ['home', 'account', 'tables', 'table', 'play', 'other'] as const;
export type NotificationPage = (typeof NOTIFICATION_PAGES)[number];
/** The browser showing the page, which inside the Android app is the one hosting it. */
export const NOTIFICATION_BROWSERS = [
  'chrome',
  'samsung',
  'edge',
  'firefox',
  'opera',
  'safari',
  'other',
] as const;
export type NotificationBrowser = (typeof NOTIFICATION_BROWSERS)[number];
/** Whether that browser hosted the Android app, an installed web app, or an ordinary tab. */
export const NOTIFICATION_WINDOWS = ['android_app', 'installed', 'tab'] as const;
export type NotificationWindow = (typeof NOTIFICATION_WINDOWS)[number];

/** `POST /api/notifications/failed` adds one to the server's anonymous count of such failures. */
export interface FailedNotifications {
  reason: NotificationFailure;
  /** Where it happened. Counted only for `unasked`. */
  page?: NotificationPage;
  browser?: NotificationBrowser;
  window?: NotificationWindow;
}

export const APNS = 'apns';
export type ApnsEnvironment = 'production' | 'sandbox';

/** What happened at a table that a notification tells of. */
export type AlertKind = 'joined' | 'invited' | 'started' | 'turn' | 'over' | 'rematch';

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
    table: string;
    /** Path on this site opened on a tap. */
    path: string;
    /** Absolute address of the table's preview picture. */
    image?: string;
  };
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
