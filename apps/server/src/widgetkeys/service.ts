import type { IncomingMessage } from 'node:http';
import type { Actor } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Whose matches a widget request may reach. */
export interface WidgetHolder {
  actor: Actor;
  /** Names this key and changes when it is replaced. Useless for signing in. */
  id: string;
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
}
export const WIDGET_KEYS = serviceKey<WidgetKeys>('widget-keys');
