// Home screen widgets. `docs/widgets.md` and `docs/widget-contract.md` describe the same for native code.
import type { Subscribe } from './notifications';

/**
 * A game that can be played as a widget, or an entry the server fills in, whose
 * `slug` starts with `_`. In an answer, `slug` repeats the one asked for, while
 * `name` and `path` describe what is shown now.
 */
export interface WidgetListing {
  slug: string;
  name: string;
  /**
   * The path of a PNG: a finished rounded tile, `WIDGET_CONTRACT.icon` pixels square,
   * to show as it is. The server always sends one. Older servers and kept lists may not.
   */
  icon: string | null;
  /** The page of the full game. */
  path: string;
  /** A few words under the name while choosing, such as a game's description. Only in `WidgetCatalog`. */
  subtitle?: string;
  /** A heading over neighbors that share it. Only in `WidgetCatalog`, at level 2. */
  section?: string;
  /** Marks an entry where the player is to move. Only in `WidgetCatalog`, at level 2. */
  strong?: true;
  /**
   * Names the turn an entry marked `strong` waits on, and changes with the next. Opaque,
   * up to `WIDGET_CONTRACT.turn` characters. Only in `WidgetCatalog`, at level 2.
   */
  turn?: string;
}

/** Level 3. A kind of device with a layout of its own. */
export type WidgetSurface = 'watch';

/** On a watch, how a tap that made no move went. */
export type WidgetFeel = 'select' | 'nope' | 'none';

/** `GET /api/widgets`. The first game is the one a new widget starts with. */
export interface WidgetCatalog {
  v: 1;
  /** Repeats the `surface` asked for, when the server filtered the list for it. */
  surface?: WidgetSurface;
  games: WidgetListing[];
}

/**
 * `POST /api/widgets/:slug`. Without `token` a new game starts. With `token`
 * and `cell` that cell is tapped. With `token` alone the game is shown again.
 */
export interface WidgetTap {
  token?: string;
  cell?: number;
  /** The `id` of the `WidgetAction` tapped. Sent with `token` and never with `cell`. */
  action?: string;
  /** Where to send word that this widget should refresh. Sent only with a widget key. */
  push?: Subscribe;
  /**
   * Level 3. The `[width, height]` in whole points a client has for the picture and the
   * bar together. Absent when unknown.
   */
  room?: [number, number];
  /** Level 3. The client has a game picker of its own, which a `pick` spot opens. */
  picker?: true;
  /** Level 3. Asks for the layout of this kind of device. */
  surface?: WidgetSurface;
}

/**
 * Level 3. One area of a `WidgetStage`. It does at most one of `cell`, `open`, `again`,
 * `action`, and `pick`. With none of them it only gives screen readers `label`.
 */
export interface WidgetSpot {
  /** `[x, y, width, height]` from the top left, in the stage's units. */
  r: [number, number, number, number];
  /** What a screen reader says. */
  label: string;
  /** Sent as `WidgetTap.cell`. Any whole number from 0 to `WIDGET_STAGE.cellMax`. */
  cell?: number;
  /** A page of the site to open in the app. */
  open?: string;
  /** Starts over with `{}`. */
  again?: true;
  /** Sent as `WidgetTap.action`, under the same rule as `WidgetAction.id`. */
  action?: string;
  /** Opens the client's game picker. Sent only to clients that sent `WidgetTap.picker`. */
  pick?: true;
  /** The area is the ellipse inside `r`. */
  round?: true;
  /** On a watch, left out when the crown steps through spots. */
  crown?: false;
  /** On a watch, the one spot most likely to be chosen. */
  main?: true;
}

/**
 * Level 3. Lays freely placed areas over the picture in place of the grid, which stays
 * valid beside it.
 */
export interface WidgetStage {
  /** The stage's size in its own units. The picture is fitted to this shape. */
  w: number;
  h: number;
  /** Later spots lie above earlier ones. */
  spots: WidgetSpot[];
  /** The `cell` sent for a tap outside every spot. */
  idle?: number;
  /** No frame or rounded corners, so transparency shows the widget's background. */
  bare?: true;
  /** The picture holds its own bar. The client draws none. */
  hideBar?: true;
  /** Hidden while the device is locked. */
  private?: true;
  /**
   * With `hideBar`, the part of the drawn bar a client may cover to point out an entry.
   * Sent only to clients that sent `WidgetTap.picker`.
   */
  spare?: WidgetSpare;
}

/** Room in a stage's own bar. */
export interface WidgetSpare {
  /** `[x, y, width, height]`, as in `WidgetSpot`. */
  r: WidgetSpot['r'];
  /** The game's own words stand here, so they are left in view for a while. */
  later?: true;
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
  /** Everything about this moment in words, for screen readers and older widgets. */
  status: string;
  over: boolean;
  won: boolean;
  /** The side to move, as an index into `pieces`. Absent once over or when nobody can move. */
  up?: number;
  /** The side that won. Absent during play and when nobody won. */
  winner?: number;
  /** Each side's score, in games that show one. */
  scores?: number[];
  /**
   * The part of `status` worth printing beside the pieces, such as "Check!". Once over,
   * only an ending that is neither a win nor a draw has one.
   */
  note?: string;
  /** A tap anywhere on the board opens `game.path`. `taps` is empty and `holding` false. */
  opens?: true;
  /**
   * While the game goes on, the quiet words in the middle of the bar in place
   * of the game's name, whichever side is to move. A `note` comes first.
   */
  title?: string;
  /** Once `over`, the words in the middle of the bar, ahead of a `note` and the client's own. */
  result?: string;
  /** Level 3. Takes the place of the grid. */
  stage?: WidgetStage;
}

export const WIDGET_ACTION_ICONS = ['next', 'again', 'refresh'] as const;
export type WidgetActionIcon = (typeof WIDGET_ACTION_ICONS)[number];
export const WIDGET_CARD_ICONS = ['play', 'signin', 'wait', 'info'] as const;
export type WidgetCardIcon = (typeof WIDGET_CARD_ICONS)[number];

/** The one button at the end of the bar. Clients draw an icon they don't know as `next`. */
export interface WidgetAction {
  /** Sent back as `WidgetTap.action`. */
  id: string;
  icon: WidgetActionIcon;
  /** What a screen reader says. */
  label: string;
  /** Draws the button filled, as the thing to do next. Nothing else fills it. */
  strong?: true;
}

/** A short message in place of the board. A tap opens `game.path`. Unknown icons draw as `info`. */
export interface WidgetCard {
  icon: WidgetCardIcon;
  title: string;
  text?: string;
}

export interface WidgetState extends WidgetPicture {
  v: 1;
  game: WidgetListing;
  /** The game, sealed. Send it back with the next tap. */
  token: string;
  /** One piece for each side, the player's first, as a transparent PNG in base64. */
  pieces?: string[];
  /** The player's own move, to show for `wait` milliseconds before the answer. */
  before?: WidgetPicture;
  wait?: number;
  /**
   * Seconds until the client should ask again with `{ token }`, because this
   * can change without a tap. Absent when only taps change it. With it, the bar
   * shows words in place of dots while another side is to move.
   */
  refresh?: number;
  /** Takes the place of the button that starts over. Null leaves its place empty. */
  action?: WidgetAction | null;
  /** Shown in place of the board, whose fields then hold an empty 1 by 1 picture. */
  card?: WidgetCard;
  /** On a watch, how the tap answered went when it made no move. */
  feel?: WidgetFeel;
  /** On a watch, seconds until asking again while the answer is on screen. 0 stops asking. */
  live?: number;
}

/**
 * May answer `{ token }` for an entry when nothing shown has changed. The
 * client keeps its answer and token and counts them as received now.
 */
export interface WidgetSame {
  v: 1;
  same: true;
  refresh: number;
  live?: number;
}

/** The header in which a client names the highest level of this contract it follows. */
export const WIDGET_LEVEL_HEADER = 'x-zolvery-widget';
/** Level 2 adds keys, refreshing, actions, and cards. Requests without the header are level 1. */
export const WIDGET_LEVEL = 2;
/** Level 3 adds stages. */
export const WIDGET_STAGE_LEVEL = 3;

/** The level to answer a request at, from its header. */
export function widgetLevel(header: unknown): 1 | 2 | 3 {
  if (typeof header !== 'string' || !/^[0-9]{1,4}$/.test(header)) return 1;
  return +header >= WIDGET_STAGE_LEVEL ? 3 : +header >= WIDGET_LEVEL ? 2 : 1;
}

export const WIDGET_CONTRACT = {
  /** Bounds, in seconds, a client holds `refresh` within. */
  refreshMin: 900,
  refreshMax: 86_400,
  /** Seconds an answer stays fresh enough to show again without asking. */
  reuse: 10,
  /** Characters of `title` and `result`. About 14 fit the bar on a small phone. */
  line: 24,
  /** Characters of an action's `label` and a card's `title`. */
  label: 40,
  /** Characters of a card's `text`. */
  text: 100,
  /** Pixels along each side of an `icon`, and the most bytes one takes. */
  icon: 192,
  iconBytes: 64 * 1024,
  /** Characters of a `subtitle` and a `section`. */
  subtitle: 80,
  section: 30,
  /** Characters of a `turn`. */
  turn: 40,
  /** The most items one list holds, the same at level 3, and the most tables among them. */
  listed: 40,
  listedMore: 200,
  tables: 10,
  /** Where an app with a session asks for a widget key. */
  keyPath: '/api/widget-key',
  /**
   * The page where a game is chosen, with `?current=<id>`. Each choice there is a
   * link to `<pickPath>/<id>`, which an app showing the page catches.
   */
  pickPath: '/widget/pick',
} as const;

/** Bounds a client holds a `WidgetStage` to. */
export const WIDGET_STAGE = {
  /** Largest `w` or `h`. */
  side: 10_000,
  /** `w / h` lies between `1 / ratio` and `ratio`. */
  ratio: 4,
  spots: 100,
  cellMax: 9999,
  /** Pixels along the longer side of a stage's picture. */
  pixels: 960,
  /** The same on a watch. */
  watchPixels: 520,
} as const;

/** Whether a spot or `idle` may send this `cell`. */
export const isWidgetStageCell = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= WIDGET_STAGE.cellMax;

/** The entry that follows the player's latest turn-based match. */
export const LATEST_WIDGET = '_latest';
/** The entry that stays on one table. */
export const tableWidget = (table: string) => `_table_${table}`;

/** Whether a client may ask for this id. */
export const isWidgetId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
/** Whether the server fills in this entry. No game's slug starts with `_`. Only these get the key. */
export const isWidgetEntry = (id: string) => id.startsWith('_') && isWidgetId(id);
/** Whether a client may fetch this as an `icon`. It goes without a key or cookies. */
export const isWidgetIcon = (v: unknown): v is string =>
  typeof v === 'string' && /^\/preview\/[A-Za-z0-9_/-]{1,200}\.png$/.test(v);

/** A list's items in runs of neighbors that share a `section`, in the order given. */
export function widgetSections(games: readonly WidgetListing[]) {
  const out: { title: string | null; games: WidgetListing[] }[] = [];
  for (const g of games) {
    const title = typeof g.section === 'string' && g.section ? g.section : null;
    const last = out.at(-1);
    if (last?.title === title) last.games.push(g);
    else out.push({ title, games: [g] });
  }
  return out;
}
/** The page for choosing a widget's game, marking the `current` one. */
export const widgetPickPath = (current?: string) =>
  WIDGET_CONTRACT.pickPath + (current ? `?current=${encodeURIComponent(current)}` : '');
export const isWidgetAction = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-z0-9_-]{1,40}$/.test(v);

/** In `AppCatalog`, while this server may give widgets a key. */
export interface WidgetOffer {
  keys: true;
}

/** `POST /api/widget-key`, with the session cookie. `key` is the one held, to keep it if still good. */
export interface AskWidgetKey {
  key?: string;
}

/** Lets one device's widgets see and play its player's matches, and nothing else. */
export interface WidgetKey {
  /** 32 random bytes in base64url. Sent as `Authorization: Bearer <key>`. */
  key: string;
  /** The latest it can last, in ms since the epoch. It may end sooner, with a 401. */
  expires: number;
}

export const isWidgetKey = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);

/**
 * How an app that can't read the session gets a widget key. The app keeps a random
 * `verifier` and opens `<page>?challenge=<SHA-256 of it, base64url>` in the browser.
 * The player approves there, the page returns a one-time `code` to the app, and the
 * app exchanges both for a key. Verifier, challenge, and code have a key's shape.
 */
export const WIDGET_PAIRING = {
  page: '/widget/connect',
  /** `GET` says whether the visitor may pair. `POST` approves a pairing. */
  approvePath: `${WIDGET_CONTRACT.keyPath}/pair`,
  /** `POST` exchanges a code and its verifier for a `WidgetKey`. */
  claimPath: `${WIDGET_CONTRACT.keyPath}/claim`,
  /** `?pair=1` on an address the app opens says the app can pair. */
  mark: 'pair',
  /** `<callback>/paired?code=` returns a code, `<callback>/cancel` none. `<callback>/start?entry=` begins. */
  callback: 'app.aprovan.zolvery://widget',
} as const;

/** `GET /api/widget-key/pair`. */
export interface WidgetPairing {
  /** Whether this visitor may connect a widget. */
  open: boolean;
  /**
   * The entry that leads to pairing, in its section. Given to whoever may pair,
   * and to visitors while everyone may.
   */
  entry?: WidgetListing;
  /** The heading games stand under beside `entry`. */
  rest?: string;
}
/** `POST /api/widget-key/pair`, with the session cookie. */
export interface ApproveWidgetPairing {
  challenge: string;
}
export interface WidgetPairingCode {
  code: string;
}
/** `POST /api/widget-key/claim`, without a session. */
export interface ClaimWidgetKey extends WidgetPairingCode {
  verifier: string;
}
