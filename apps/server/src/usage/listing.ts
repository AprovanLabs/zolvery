// Whether a game is in the public catalog. A catalog that keeps games private
// marks them `private` and may offer `LISTINGS`. Without either, every game is listed.
import type { GameSummary } from 'zolvery/platform';
import { type App, serviceKey } from '../core/app';

export interface Listing {
  /** When a maker's game was listed, or null while it is private. */
  listedAt(slug: string): number | null;
  /** Runs inside the transaction that lists or unlists a maker's game. */
  onChange(fn: (slug: string, listed: boolean) => void): void;
}
export const LISTING = serviceKey<Listing>('listings');

/** True for a game released only to invited players. */
export const isPrivate = (g: GameSummary) => (g as { private?: boolean }).private === true;

/** Whether everyone can find and play this game. */
export const isPublic = (g: GameSummary) => !g.hidden && !isPrivate(g);

export function listing(app: App) {
  const find = () => app.services.find(LISTING);
  return {
    /** When a maker's game was last listed, if that is known. */
    since: (g: Pick<GameSummary, 'slug' | 'ownerId'>) =>
      g.ownerId === null ? null : (find()?.listedAt(g.slug) ?? null),
    /** Call from `app.onStart`, once every feature is set up. */
    onChange: (fn: (slug: string, listed: boolean) => void) => find()?.onChange(fn),
  };
}
