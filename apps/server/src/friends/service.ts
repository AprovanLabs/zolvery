import type { Actor, FlagClient } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Friends lists, for other features. Look this up at request time. */
export interface Friends {
  /** True while anyone can keep a friends list. */
  offered(): boolean;
  /** True while friends lists are offered to the public on the website alone, as `reader` sees it. */
  webOnly(reader?: FlagClient): boolean;
  /** Whether friends lists are offered to `actor` on `client`. */
  on(actor: Actor, client: FlagClient): boolean;
  /**
   * The ids of `actor`'s friends they can reach now, those added last first.
   * Empty while friends lists are off for them on `client`.
   */
  of(actor: Actor, client: FlagClient): Promise<string[]>;
  /** Hears, inside the transaction, that a friendship ended. */
  onEnd(hook: (a: string, b: string) => Promise<void>): () => void;
}
export const FRIENDS = serviceKey<Friends>('friends');
