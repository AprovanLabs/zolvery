// Whether a game is in the public catalog. Servers without `LISTINGS` list every game.
import { type GameSummary, isListed } from 'zolvery/platform';
import type { App } from '../core/app';
import { LISTINGS } from '../publish/service';

/** True for a game released only to invited players. */
export const isPrivate = (g: GameSummary) => !isListed(g);

export { isPublic } from 'zolvery/platform';

export function listing(app: App) {
  const find = () => app.services.find(LISTINGS);
  return {
    /** When a maker's game was last listed, if that is known. */
    since: async (g: Pick<GameSummary, 'slug' | 'ownerId'>) =>
      g.ownerId === null ? null : ((await find()?.listedAt(g.slug)) ?? null),
    /** `since` of many games at once. Games without one are left out. */
    sinceAll: async (games: readonly Pick<GameSummary, 'slug' | 'ownerId'>[]) => {
      const made = games.filter((g) => g.ownerId !== null).map((g) => g.slug);
      return (made.length && (await find()?.listedAtAll(made))) || new Map<string, number>();
    },
    /** Call from `app.onStart`, once every feature is set up. */
    onChange: (fn: (slug: string, listed: boolean) => Promise<void>) => find()?.onChange(fn),
    /** Whether a moderator keeps the game out of the catalog for now. */
    withheld: async (slug: string) => !!(await find()?.withheld(slug)),
  };
}
