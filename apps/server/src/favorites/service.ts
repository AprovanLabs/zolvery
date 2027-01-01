import type { Actor } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface KeptFavorites {
  /** Slugs of `actor`'s favorites they can find now, newest first. Empty without an account. */
  of(actor: Actor): Promise<string[]>;
}
export const FAVORITES = serviceKey<KeptFavorites>('favorites');
