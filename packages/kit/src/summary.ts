// What a game tells everyone about a match, for link previews and the like.
import type { Result, Seat, Settings } from './api';
import type { Accent } from './ui/pieces';

/** A piece in a sketch. A seat's disc carries that seat's mark unless `shape` says otherwise. */
export interface SketchPiece {
  seat?: Seat;
  /** Used when there is no seat. */
  tone?: 'light' | 'dark' | 'hold';
  shape?: 'disc' | 'square' | 'diamond' | 'cross' | 'ring';
  crowned?: boolean;
  /** Up to two characters written on the piece, such as "Q" or "10". */
  label?: string;
  /** Draws this many small stones instead of one piece. */
  stones?: number;
}

export interface SketchCell {
  piece?: SketchPiece;
  /** Shades the cell in the board's accent, or in a seat's color. Use it only where shading means something. */
  tint?: 'accent' | Seat;
  /** Marks where the last move landed. */
  last?: boolean;
  /** Marks part of a winning line. */
  won?: boolean;
  /** Leaves this cell off the board. */
  off?: boolean;
  /** Rows this cell covers in the `holes` look. Mark the cells below it `off`. */
  span?: number;
}

/**
 * A board reduced to cells and pieces, at most 20 each way, which the server
 * draws as a picture. `tiles` are separate squares, `framed` is one ruled
 * surface, `checkered` alternates squares, and `holes` are round pits.
 */
export interface Sketch {
  rows: number;
  cols: number;
  look?: 'tiles' | 'framed' | 'checkered' | 'holes';
  /** The color of cells tinted `accent`. Defaults to `stone`, a neutral grey. */
  accent?: Accent;
  /** Row by row from the top left. */
  cells: (SketchCell | null)[];
}

/**
 * Where a match stands, in what anyone may know. Zolvery adds the players'
 * names, whose turn it is, and who won.
 */
export interface Summary {
  /** Each seat's score, in seat order. */
  scores?: number[];
  /** What the scores count, in a word or two, such as "points" or "cards left". */
  unit?: string;
  /** A few words on how far along the match is, such as "Round 3 of 5". */
  note?: string;
  /** The board as a simple picture. Without one, previews show the scores large. */
  board?: Sketch;
}

/** What every spectator knows about a match besides the view. */
export interface SummaryContext {
  seats: number;
  settings: Settings;
  /** Seats that may move now. */
  turn: Seat[];
  result: Result | null;
  /** Moves made so far. */
  seq: number;
}

export type Summarizer<V = any> = (view: V, ctx: SummaryContext) => Summary | null;

/**
 * Describes a match for link previews. Export the result as the default of
 * `summary.ts`. `view` is what `view(state, null)` gives spectators. Editing
 * this file leaves open matches running.
 */
export function defineSummary<V>(fn: Summarizer<V>): Summarizer<V> {
  return fn;
}

/** Wraps a summary for the sandbox. Lives here so that compiled rules stay as they were. */
export function createSummary(fn: Summarizer) {
  return ({ view, ctx }: { view: unknown; ctx: SummaryContext }) => {
    try {
      if (typeof fn !== 'function')
        throw new Error('Export defineSummary() as the default of summary.ts');
      return { ok: true, value: JSON.parse(JSON.stringify(fn(view, ctx) ?? null)) };
    } catch (e) {
      const message = (e as Error | null)?.message ?? e;
      return { ok: false, error: String(message || 'The summary failed').slice(0, 300) };
    }
  };
}
