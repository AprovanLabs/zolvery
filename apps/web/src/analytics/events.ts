// Every product event the website sends, and the properties each may carry.
// Properties hold only fixed words, numbers, and yes or no. Never put in what a player typed.

/** What every event about a match says. */
const MATCH = [
  'game',
  'mode',
  'opponents',
  'seats',
  'bots',
  'bot_strength',
  'ranked',
  'pace',
  'matched',
  'hosting',
  'again',
] as const;
/** How a match went so far. */
const PLAYED = [...MATCH, 'seconds', 'moves', 'open_ms', 'move_ms', 'slow_moves'] as const;
const TABLE = ['game', 'pace', 'ranked', 'matched', 'bots', 'seats'] as const;

export const EVENTS = {
  /** A visit began: the first page in this browser after half an hour away. */
  'visit started': ['visits', 'days_away', 'load_ms', 'first_paint_ms', 'connection'],
  /** The page was hidden or closed. Holds what happened since the last such event. */
  'visit ended': ['seconds', 'pages', 'games_started', 'games_finished', 'actions'],
  'signed in': ['from'],
  'plan changed': ['from'],
  'game started': [...MATCH, 'open_ms', 'first_move_s'],
  'game resumed': MATCH,
  'game finished': [...PLAYED, 'outcome'],
  /** The player left a match they had begun and not finished. */
  'game left': PLAYED,
  /** Something done through the API, named as in `ACTIONS`. */
  action: ['action', 'area', ...TABLE],
  'request failed': ['area', 'outcome'],
  'link shared': ['kind', 'how', ...TABLE],
  /** A search or filter of the catalog. Search text is never sent. */
  browsed: ['searched', 'category', 'tag', 'players', 'length', 'ways', 'sort', 'scope'],
  // Sent by the ratings and favorites features.
  'rating asked': ['game'],
  'rating dismissed': ['game'],
  'game rated': ['game', 'rating', 'source'],
  'game favorited': ['game'],
  'game unfavorited': ['game'],
} as const satisfies Record<string, readonly string[]>;

export type EventName = keyof typeof EVENTS;
export type EventProps<E extends EventName> = Partial<
  Record<(typeof EVENTS)[E][number], string | number | boolean | string[]>
>;

/** Every property one of these events may carry. */
export const EVENT_PROPS: readonly string[] = [...new Set(Object.values(EVENTS).flat())];
