// What other features may add to notifications. See docs/decisions/0054-turn-notifications.md.
import type { AlertKind, Subscribe } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** One notification, whatever carries it. It holds nothing a spectator can't see. */
export interface Alert {
  kind: AlertKind;
  table: string;
  title: string;
  body: string;
  /** Absolute address of the table. */
  url: string;
  /** A newer alert with the same tag replaces this one. */
  tag: string;
  /** Turns waiting on the player, at every table. */
  badge: number;
  /** Absolute address of the table's preview picture. */
  image?: string;
  /** Seconds it stays worth delivering. */
  ttl: number;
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

/** Something to tell one player about before there is a table for it. */
export interface Summons {
  to: string;
  /** Names what it is about, in letters, digits, and dashes. */
  id: string;
  title: string;
  body: string;
  /** The page on this site a tap opens. */
  path: string;
  /** Seconds it stays worth delivering. */
  ttl: number;
  /** Asked just before delivery. False drops it. */
  still(): boolean;
}

export interface Notifications {
  /** Tells a player at once, within the usual limits. */
  summon(s: Summons): void;
  /** Adds a way of reaching devices under the name clients give as `transport`. */
  carry(name: string, transport: Transport): void;
  /** The transport clients name, when this server has it. */
  transport(name: string): Transport | undefined;
  /** Resolves once nothing is waiting or being delivered. */
  idle(): Promise<void>;
}
export const NOTIFICATIONS = serviceKey<Notifications>('notifications');
