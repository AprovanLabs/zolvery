// Home screen widgets. `docs/widgets.md` describes the same for native code.

/** A game that can be played as a widget. */
export interface WidgetListing {
  slug: string;
  name: string;
  /** A PNG of the game's icon. */
  icon: string | null;
  /** The page of the full game. */
  path: string;
}

/** `GET /api/widgets`. The first game is the one a new widget starts with. */
export interface WidgetCatalog {
  v: 1;
  games: WidgetListing[];
}

/**
 * `POST /api/widgets/:slug`. Without `token` a new game starts. With `token`
 * and `cell` that cell is tapped. With `token` alone the game is shown again.
 */
export interface WidgetTap {
  token?: string;
  cell?: number;
}

/** One moment of a widget game. Cells count row by row from the top left. */
export interface WidgetPicture {
  /** A PNG in base64. The cells divide it evenly. */
  image: string;
  rows: number;
  cols: number;
  /** Cells worth a tap. Tapping any other only puts down what is held. */
  taps: number[];
  /** True while a piece is held, when every cell takes a tap. */
  holding: boolean;
  /** What a screen reader says for each cell. */
  labels: string[];
  status: string;
  over: boolean;
  won: boolean;
}

export interface WidgetState extends WidgetPicture {
  v: 1;
  game: WidgetListing;
  /** The game, sealed. Send it back with the next tap. */
  token: string;
  /** The player's own move, to show for `wait` milliseconds before the answer. */
  before?: WidgetPicture;
  wait?: number;
}
