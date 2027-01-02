import type { Actor } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Friends lists, for other features. Look this up at request time. */
export interface Friends {
  /** True while anyone can keep a friends list. */
  offered(): boolean;
  /**
   * The ids of `actor`'s friends they can reach now, those added last first.
   * Empty while friends lists are off for them.
   */
  of(actor: Actor): Promise<string[]>;
  /** Hears, inside the transaction, that a friendship ended. */
  onEnd(hook: (a: string, b: string) => Promise<void>): () => void;
}
export const FRIENDS = serviceKey<Friends>('friends');
