// What other features may add to notifications. See docs/decisions/0054-turn-notifications.md.
import type { Actor, AlertKind, FlagClient, Subscribe } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** One notification, whatever carries it. About a table, it holds nothing a spectator can't see. */
export interface Alert {
  kind: AlertKind;
  /** Absent for news that isn't about a table. */
  table?: string;
  title: string;
  body: string;
  /** Absolute address of the page it opens. */
  url: string;
  /** A newer alert with the same tag replaces this one. */
  tag: string;
  /** Turns waiting on the player, at every table. */
  badge: number;
  /** Absolute address of the table's preview picture. */
  image?: string;
  /** Seconds it stays worth delivering. */
  ttl: number;
  /** True when the page it opens is offered only on the website. */
  webOnly?: true;
}

/** A device as its transport knows it. */
export interface Device {
  endpoint: string;
  /** Whatever else the transport needs, or an empty string. */
  keys: string;
}

/** `gone` drops the device. `retry` tries once more later. */
export type Delivery = 'sent' | 'gone' | 'retry' | 'failed';

/** One way of reaching devices, such as web push. */
export interface Transport {
  /** Checks what a client sent. Throws an `HttpError`, or a `Refused` naming why, to refuse it. */
  accept(o: Partial<Subscribe>): Device;
  send(device: Device, alert: Alert): Promise<Delivery>;
  /** Tells the device's widgets to refresh, saying nothing else. Absent where widgets get no pushes. */
  wake?(device: Device, ttl: number): Promise<Delivery>;
  /** Lets go of connections when the server stops. */
  close?(): void;
}

/** News from another feature that isn't about a table. */
export interface Word {
  kind: AlertKind;
  to: string;
  /** Who caused it, when someone did. */
  by?: string;
  /** The page it opens. */
  path: string;
  /** A newer alert with the same tag replaces this one. */
  tag: string;
  /** Seconds it stays worth delivering. A day unless given. */
  ttl?: number;
  /** Whether the page it opens is offered to `to` on this client. Every device hears otherwise. */
  reaches?(to: Actor, client: FlagClient): boolean;
  /** True keeps the Android app from claiming the link, except on an app's device `reaches` admits. */
  webOnly?: boolean;
  /** The words for it, or null when it no longer holds. */
  words(to: Actor): Promise<{ title: string; body: string } | null>;
}

export interface Notifications {
  /** Sends `word` shortly, under the same limits and checks as news of tables. */
  tell(word: Word): void;
  /** Adds a way of reaching devices under the name clients give as `transport`. */
  carry(name: string, transport: Transport): void;
  /** The transport clients name, when this server has it. */
  transport(name: string): Transport | undefined;
  /** Resolves once nothing is waiting or being delivered. */
  idle(): Promise<void>;
}
export const NOTIFICATIONS = serviceKey<Notifications>('notifications');
