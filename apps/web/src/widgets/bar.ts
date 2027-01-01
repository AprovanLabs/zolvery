// What the bar under a widget's board shows: both sides and a few words between them.
import type { WidgetPicture, WidgetState } from 'zolvery/platform';
import { ApiFailure } from '../app/api';

/** Fields that newer servers add to each picture. */
export type BarPicture = WidgetPicture & {
  /** The side to move. */
  up?: number;
  winner?: number;
  scores?: number[];
  /** Only what is worth printing. */
  note?: string;
};
/** `pieces` marks an answer from a server that sends the fields above. */
export type BarState = WidgetState & BarPicture & { pieces?: string[]; before?: BarPicture };

export type Look = 'active' | 'waiting' | 'plain';
export interface Side {
  seat: number;
  /** A base64 PNG, or null for a plain disc. */
  piece: string | null;
  look: Look;
  crown: boolean;
  score?: number;
}
export interface Bar {
  me: Side;
  /** Null in a game for one player. */
  them: Side | null;
  scored: boolean;
  /** Null while the computer thinks. */
  words: string | null;
  /** True for a note or a result, false for the game's name. */
  strong: boolean;
}

const MOST_SIDES = 4;
const STOCK = ['Your turn', 'Choose where to move', 'Computer is thinking…', 'No moves left'];

const index = (n: unknown, sides: number) =>
  Number.isInteger(n) && (n as number) >= 0 && (n as number) < sides ? (n as number) : undefined;
const text = (s: unknown) => (typeof s === 'string' && s.trim() ? s : undefined);

/** Reads the same facts out of an answer without `pieces`. */
function guessed(p: BarPicture, before: boolean): Pick<BarPicture, 'up' | 'winner' | 'note'> {
  const said = p.status ?? '';
  if (p.over) {
    if (p.won && !said.startsWith('You won together')) return { winner: 0 };
    if (said.startsWith('Computer won')) return { winner: 1 };
    return said.startsWith("It's a draw") ? {} : { note: text(said) };
  }
  const rest = text(said.replace(/^Your turn · /, ''));
  const note = rest && !STOCK.includes(rest) ? rest : undefined;
  if (before || said === 'Computer is thinking…') return { up: 1 };
  return p.taps.length || p.holding ? { up: 0, note } : { note };
}

/** The bar for picture `p`, which is `state` or its `before`. */
export function barOf(state: BarState, p: BarPicture, name: string): Bar {
  const pieces = Array.isArray(state.pieces) ? state.pieces.slice(0, MOST_SIDES) : null;
  const sides = pieces ? Math.max(1, pieces.length) : 2;
  const f = pieces ? p : guessed(p, p === state.before);
  const note = text(f.note);
  const winner = p.over ? index(f.winner, sides) : undefined;
  const up = p.over ? undefined : index(f.up, sides);
  const lit = winner ?? up;
  const scores = pieces && Array.isArray(p.scores) && p.scores.length ? p.scores : null;

  const side = (seat: number): Side => ({
    seat,
    piece: text(pieces?.[seat]) ?? null,
    look: lit === seat ? 'active' : p.over && winner === undefined ? 'plain' : 'waiting',
    crown: winner === seat,
    score: typeof scores?.[seat] === 'number' ? scores[seat] : undefined,
  });
  const bar = {
    me: side(0),
    them: sides > 1 ? side(lit || 1) : null,
    scored: !!scores,
  };
  const say = (words: string | null, strong = true): Bar => ({ ...bar, words, strong });
  if (p.over) return say(winner === 0 ? 'You won' : winner ? 'Computer won' : (note ?? 'Draw'));
  if (up === 0) return note ? say(note) : say(name, false);
  return up ? say(null) : say(note ?? 'No moves left');
}

export type Trouble = 'offline' | 'unreachable' | 'busy' | 'stopped';

export const TROUBLE: Record<Trouble, { short: string; title: string }> = {
  offline: { short: 'Offline', title: "You're offline" },
  unreachable: { short: "Can't connect", title: "Can't reach Zolvery" },
  busy: { short: 'Try again soon', title: 'Zolvery is busy' },
  stopped: { short: 'Game stopped', title: 'This game stopped' },
};

export function troubleOf(e: unknown, online = navigator.onLine): Trouble {
  if (!(e instanceof ApiFailure)) return 'stopped';
  if (e.status === 0 || e.offline) return online ? 'unreachable' : 'offline';
  if (e.status === 429 || e.status === 503) return 'busy';
  return e.status >= 400 && e.status < 500 ? 'stopped' : 'unreachable';
}
