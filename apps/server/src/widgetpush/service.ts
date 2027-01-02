import { serviceKey } from '../core/app';
import type { WidgetHolder } from '../widgetkeys/service';

/** One request from a device that takes pushes. */
export interface Visit {
  /** The device is about to change this match or table, so it will see the change. */
  acting(table: string, match: string): void;
  /**
   * The device was answered. `all` says the answer looked through every match,
   * and `match` names the one it shows.
   */
  done(o: { all: boolean; match?: string }): Promise<void>;
  /** The request is over, answered or not. */
  end(): void;
}

export interface WidgetPush {
  /** Begins a request carrying `push`. Null when `push` can't be used. */
  visit(h: WidgetHolder, push: unknown): Promise<Visit | null>;
  /** Resolves once no push is waiting or being sent. */
  idle(): Promise<void>;
}
export const WIDGET_PUSH = serviceKey<WidgetPush>('widget-push');
