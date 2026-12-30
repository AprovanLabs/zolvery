// What a shared link shows in a chat, and the simple boards drawn for it.
import type { Seat } from '../api';
import type { Accent } from '../ui/pieces';
import { type TableBrief, tablePath } from './tables';

export const PREVIEW_SIZE = { width: 1200, height: 630 } as const;

/**
 * `GET /api/preview?path=<path and query>`. The same words and picture that
 * messengers read from the page, for clients that draw their own cards.
 * Always built from what an anonymous visitor may see.
 */
export interface LinkPreview {
  /** `site` for pages with nothing particular to show, including private games. */
  kind: 'site' | 'game' | 'table';
  title: string;
  description: string;
  /** Absolute address of the page. */
  url: string;
  image: { url: string; width: number; height: number; alt: string };
  /** Present for a table. */
  table?: TableBrief;
}

/** Names one moment of one match, so each shared move has a link of its own. */
export const turnKey = (match: string, seq: number) => `${match.slice(0, 8)}.${seq}`;

/** A link to a table as it stood after `seq` moves. It always opens the live table. */
export const turnPath = (id: string, match: string, seq: number) =>
  `${tablePath(id)}?turn=${turnKey(match, seq)}`;

/** A piece in a sketch. A seat's disc carries that seat's mark unless `shape` says otherwise. */
export interface SketchPiece {
  seat?: Seat;
  /** Used when there is no seat. */
  tone?: 'light' | 'dark' | 'hold';
  shape?: 'disc' | 'square' | 'diamond' | 'cross' | 'ring';
  crowned?: boolean;
  /** Draws this many small stones instead of one piece. */
  stones?: number;
}

export interface SketchCell {
  piece?: SketchPiece;
  /** Shades the cell in the board's accent, or in a seat's color. */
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
 * A board reduced to cells and pieces, which the server draws as a picture.
 * `tiles` are separate squares, `framed` is one ruled surface, `checkered`
 * alternates squares, and `holes` are round pits.
 */
export interface Sketch {
  rows: number;
  cols: number;
  look?: 'tiles' | 'framed' | 'checkered' | 'holes';
  accent?: Accent;
  /** Row by row from the top left. */
  cells: (SketchCell | null)[];
}

/** Describes a board from what a spectator sees. Null shows the game's usual picture. */
export type Sketcher<V = any> = (view: V) => Sketch | null;
export const defineSketch = <V>(fn: Sketcher<V>): Sketcher<V> => fn;
