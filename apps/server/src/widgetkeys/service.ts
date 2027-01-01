import type { IncomingMessage } from 'node:http';
import type { Actor } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Whose matches a widget request may reach. */
export interface WidgetHolder {
  actor: Actor;
  /** Names this key and changes when it is replaced. Useless for signing in. */
  id: string;
}

/** Where one key's widgets hear that they should refresh. */
export interface WidgetReach {
  /** The `id` of the key's holder. */
  id: string;
  /** What was kept for it. */
  to: string;
}

/** Widget keys and the release of matches in widgets. */
export interface WidgetKeys {
  /** Whether keys are given to anyone. */
  offered(): boolean;
  /** Whether keys are given to everyone, visitors and guests included. */
  everyone(): boolean;
  /** The holder for a browser's own session, or null when `actor` gets no matches in widgets. */
  session(actor: Actor, req: IncomingMessage): Promise<WidgetHolder | null>;
  /**
   * The holder of the key a request carries as `Authorization: Bearer`. Null
   * without that header. Throws 401 when the key is no longer good. Only the
   * widget routes call this.
   */
  bearer(req: IncomingMessage): Promise<WidgetHolder | null>;
  /**
   * Keeps where the holder's widgets can be reached, in place of what was kept.
   * It goes with the key, and from any other key that kept the same. False for
   * a browser's session, which keeps nothing.
   */
  keep(h: WidgetHolder, to: string): Promise<boolean>;
  /** Whether any of `player`'s keys keeps somewhere to reach. Asks memory alone. */
  reaches(player: string): boolean;
  /** The player's keys that are still good and keep somewhere to reach. */
  reach(player: string): Promise<{ actor: Actor; keys: WidgetReach[] } | null>;
  /** Forgets what was kept, unless something else took its place. */
  forget(player: string, r: WidgetReach): Promise<void>;
}
export const WIDGET_KEYS = serviceKey<WidgetKeys>('widget-keys');
