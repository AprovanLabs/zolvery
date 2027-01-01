// Search and filters for native apps. The server decides what matches and which
// filters exist; native code draws these and sends back what was chosen.
// `docs/app-contract.md` describes the same for native code.

/** Where native apps search and filter their catalog. */
export const APP_BROWSE_PATH = '/api/app/browse';

/** Something to tap. The filters it leads to are opaque to native code. */
export interface AppChoice {
  /** Unique within its list. */
  id: string;
  label: string;
  on?: true;
  /** How many games it holds, when worth showing. */
  count?: number;
  /** The filters after tapping it: a query string to send back as it is. */
  to: string;
  /** Set when tapping it also empties the search field. */
  fresh?: true;
}

export interface AppFilterGroup {
  id: string;
  title: string;
  /** `order` always has one choice, `one` has at most one, `many` has any number. */
  kind: 'order' | 'one' | 'many';
  choices: AppChoice[];
  /** How many choices show, besides any that are on, before `more` unfolds the rest. */
  shown?: number;
  more?: string;
}

/** `GET /api/app/browse?q=<text>&<filters>` */
export interface AppBrowse {
  /** The filters in effect. Empty, with nothing typed, is the home screen. */
  filters: string;
  /** The row of choices under the search field. */
  tabs: AppChoice[];
  /** A second row that narrows the chosen category or tag. */
  narrow: AppChoice[];
  /** Filters in effect that neither row shows. Tapping one removes it. */
  chosen: AppChoice[];
  /** Categories and tags worth offering. With nothing typed, only while searching. */
  ideas: AppChoice[];
  /** Such as "12 games". */
  title: string;
  /** A sentence about the chosen category or tag. */
  about?: string;
  /** Slugs of games in the catalog, in order. */
  games: string[];
  /** Present when `games` is empty. */
  empty?: {
    title: string;
    text: string;
    action: AppChoice;
    /** Somewhere else to look. */
    ways?: { title: string; choices: AppChoice[] };
  };
  /** The Filter control. Absent for a short catalog. */
  filter?: {
    title: string;
    /** How many filters are on. */
    count: number;
    groups: AppFilterGroup[];
    clear?: AppChoice;
    /** The label of the button that closes it. */
    done: string;
  };
}

/** In `AppCatalog`: how to search and filter these games. */
export interface AppFinder {
  /** The address that answers with an `AppBrowse`. */
  path: string;
  /** The answer for no search and no filters, as a signed-out visitor gets it. */
  start: AppBrowse;
  /**
   * Pages of the site that are lists, such as those under `/browse/`. Ask for
   * one with `page=<its path and query>` as the filters.
   */
  links?: string[];
}
