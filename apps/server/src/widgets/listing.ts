// What widgets offer to choose from. Every item made here has an icon.
import {
  APP_PAGES,
  WIDGET_CONTRACT as C,
  CATEGORIES,
  type GameSummary,
  LATEST_WIDGET,
  tableWidget,
  type WidgetListing,
} from 'zolvery/platform';
import type { StockTile } from '../previews/draw';
import { clip } from '../tables/words';

type Listed = Pick<GameSummary, 'slug' | 'version' | 'manifest' | 'meta'>;

/** Characters of a subtitle that fit one line on a watch. */
export const WATCH_LINE = 18;
const kindOf = (g: Listed) => (g.meta?.category ? CATEGORIES[g.meta.category] : undefined);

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
    /** The same for a watch, where only a word or two fit. */
    watchListing: async (g: Listed): Promise<WidgetListing> => ({
      ...(await shownGame(g)),
      ...under(kindOf(g)),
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
        strong,
        turn,
      }: {
        table: string;
        name: string;
        path: string;
        subtitle?: string;
        strong?: boolean;
        turn?: string;
      },
    ): Promise<WidgetListing> => ({
      slug: tableWidget(table),
      name,
      icon: await tile(g),
      path,
      ...under(subtitle),
      ...(strong ? { strong: true as const, ...(turn ? { turn } : {}) } : {}),
    }),

    /**
     * `game` in an answer for an entry: what is shown now, without the list's words.
     * The latest match keeps its own icon whatever it shows.
     */
    shownListing: async (
      slug: string,
      g: Listed | null,
      { name, path }: { name: string; path: string },
    ): Promise<WidgetListing> => ({
      slug,
      name,
      icon: await tile(slug === LATEST_WIDGET ? 'latest' : (g ?? 'plain')),
      path,
    }),
  };
}

/** Games under a heading for each kind, the kind of the first game first. */
export function byKind(games: { g: Listed; item: WidgetListing }[]): WidgetListing[] {
  const kinds = new Map<string, WidgetListing[]>();
  for (const { g, item } of games) {
    const section = kindOf(g) ?? 'Other games';
    const { subtitle, ...rest } = item;
    const kept = subtitle === section ? rest : item;
    kinds.set(section, [...(kinds.get(section) ?? []), { ...kept, section }]);
  }
  return [...kinds.values()].flat();
}

/**
 * One list, entries ahead of games. Headings appear only when there are
 * entries, or when the games bring their own.
 */
export function sectioned(
  entries: WidgetListing[],
  games: WidgetListing[],
  most: number = C.listed,
): WidgetListing[] {
  let tables = 0;
  const mine = entries
    .filter((e) => e.slug === LATEST_WIDGET || ++tables <= C.tables)
    .map((e) => ({ ...e, section: 'Your games' }));
  const rest = mine.length
    ? games.map((g) => ({ ...g, section: g.section ?? 'Against the computer' }))
    : games;
  return [...mine, ...rest].slice(0, most);
}
