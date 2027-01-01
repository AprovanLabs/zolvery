import type { GameMeta, ListingInfo } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Callers authorize with `can()` themselves. Look this up at request time. */
export interface Discovery {
  /** The listing of a maker's game, by draft id or slug. */
  get(idOrSlug: string): Promise<ListingInfo | null>;
  /** Proposes details for a draft that has none yet and was never released. */
  suggest(id: string, meta: GameMeta): Promise<void>;
  /**
   * Makes the proposal public. `seen` is the proposal the reviewer saw, and any
   * other is refused. Safe inside a transaction.
   */
  confirm(idOrSlug: string, seen: unknown): Promise<void>;
  /** Works out again which games the same players play. Runs nightly by itself. */
  refresh(): Promise<void>;
}
export const DISCOVERY = serviceKey<Discovery>('discovery');
