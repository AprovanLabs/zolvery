// What widgets offer to choose from. Every item made here has an icon.
import {
  APP_PAGES,
  WIDGET_CONTRACT as C,
  type GameSummary,
  LATEST_WIDGET,
  tableWidget,
  type WidgetListing,
} from 'zolvery/platform';
import type { StockTile } from '../previews/draw';
import { clip } from '../tables/words';

type Listed = Pick<GameSummary, 'slug' | 'version' | 'manifest'>;

const under = (subtitle?: string) => {
  const line = subtitle && clip(subtitle, C.subtitle);
  return line ? { subtitle: line } : {};
};

/** Makers of list items. `tile` gives the path of an icon, as `BOARD_ART.tile` does. */
export function listings(tile: (of: { version: string } | StockTile) => Promise<string>) {
  const shownGame = async (g: Listed): Promise<WidgetListing> => ({
    slug: g.slug,
    name: g.manifest.name,
    icon: await tile(g),
    path: `/play/${encodeURIComponent(g.slug)}`,
  });
  return {
    /** A game against the computer. `gameListing` is for the list, `shownGame` for an answer. */
    gameListing: async (g: Listed): Promise<WidgetListing> => ({
      ...(await shownGame(g)),
      ...under(g.manifest.description),
    }),
    shownGame,

    /** The entry that follows the player's latest match. */
    latestListing: async (): Promise<WidgetListing> => ({
      slug: LATEST_WIDGET,
      name: 'Latest game',
      icon: await tile('latest'),
      path: APP_PAGES.turns,
      subtitle: 'Whichever game needs you next',
    }),

    /** The entry that stays on one table of game `g`. */
    tableListing: async (
      g: Listed,
      {
        table,
        name,
        path,
        subtitle,
      }: { table: string; name: string; path: string; subtitle?: string },
    ): Promise<WidgetListing> => ({
      slug: tableWidget(table),
      name,
      icon: await tile(g),
      path,
      ...under(subtitle),
    }),

    /** `game` in an answer for an entry: what is shown now, without the list's words. */
    shownListing: async (
      slug: string,
      g: Listed | null,
      { name, path }: { name: string; path: string },
    ): Promise<WidgetListing> => ({
      slug,
      name,
      icon: await tile(g ?? (slug === LATEST_WIDGET ? 'latest' : 'plain')),
      path,
    }),
  };
}

/** One list, entries ahead of games. Headings appear only when there are entries. */
export function sectioned(entries: WidgetListing[], games: WidgetListing[]): WidgetListing[] {
  let tables = 0;
  const mine = entries
    .filter((e) => e.slug === LATEST_WIDGET || ++tables <= C.tables)
    .map((e) => ({ ...e, section: 'Your games' }));
  const rest = mine.length ? games.map((g) => ({ ...g, section: 'Against the computer' })) : games;
  return [...mine, ...rest].slice(0, C.listed);
}
