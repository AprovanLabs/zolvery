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
  /** Defaults to `web`. */
  transport?: string;
  /** Where the push service takes messages for this device. */
  endpoint: string;
  /** A browser's keys, in base64url. */
  keys?: { p256dh: string; auth: string };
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
