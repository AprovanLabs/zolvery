// A game's board alone, playable by tapping, for home screen widgets.
import type { Move, Seat, Settings } from './api';
import type { Sketch, SketchCell, SketchPiece, Summarizer, SummaryContext } from './summary';

/**
 * One layer of a piece's drawing, in a box 100 wide and 100 high.
 * `body` fills with the piece's color inside an ink outline. `detail` draws in
 * the color that stands out on it. `seam` is a detail only dark pieces show.
 */
export interface PieceLayer {
  /** An SVG path of absolute M, L, H, V, C, Q, and Z commands. */
  d?: string;
  /** x, y, width, height, and corner radius. */
  rect?: [number, number, number, number, number?];
  /** x, y, and radius. */
  circle?: [number, number, number];
  /** Defaults to `body`. */
  paint?: 'body' | 'detail' | 'seam';
  /** Draws only the line along the path, this wide. */
  stroke?: number;
}

export type PieceArt = PieceLayer[];

export interface WidgetPiece extends SketchPiece {
  /** The name of one of the widget's drawings in `art`. */
  art?: string;
}

export interface WidgetCell extends SketchCell {
  piece?: WidgetPiece;
  /** Warns about this cell, as for a king in check. */
  alert?: boolean;
  /** What a screen reader says for this cell. */
  label?: string;
}

export interface WidgetBoard extends Sketch {
  cells: (WidgetCell | null)[];
}

/** A move made by tapping cell `to`, after picking up what stands on `from` when given. */
export interface WidgetMove {
  from?: number;
  to: number;
  move: Move;
  /** Leaves the cell unmarked, as when every cell of a column makes the same move. */
  unmarked?: boolean;
}

export interface WidgetView {
  /** Defaults to the summary's board. */
  board?: WidgetBoard;
  /** Moves the player may make now. Of several between the same cells, the first is played. */
  moves?: WidgetMove[];
  /** Turns the board around, so the player's side is at the bottom. */
  flip?: boolean;
  /** A few words under the board, such as "Check!". Once over, defaults to the summary's note. */
  note?: string;
  /**
   * One piece that stands for each seat under the board, in seat order. Defaults to the
   * first piece of that seat on the board, or a plain disc.
   */
  sides?: WidgetPiece[];
}

export interface WidgetContext extends SummaryContext {
  /** The seat the player holds. */
  me: Seat;
}

export interface Widget<V = any> {
  /** Drawings of pieces by name. */
  art?: Record<string, PieceArt>;
  /** Lower numbers come first when choosing a game. The first is the default. */
  order?: number;
  /** Shows the summary's `scores` beside each side's piece. */
  scored?: boolean;
  /** Settings every widget game starts with. */
  settings?: Settings;
  /** Whether the game suits a watch, or its place in the watch's list. See `Mini.watch`. */
  watch?: boolean | number;
  view(view: V, ctx: WidgetContext): WidgetView;
}

/**
 * Makes a game playable as a home screen widget. Export the result as `widget`
 * from `summary.ts`. `view` is what the player in seat `ctx.me` sees.
 */
export function defineWidget<V>(widget: Widget<V>): Widget<V> {
  return widget;
}

/** Wraps a summary and a widget for the sandbox. */
export function createWidget(fn: Summarizer, widget: Widget) {
  return ({
    view,
    ctx,
    ask,
    art,
  }: {
    view: unknown;
    ctx: WidgetContext;
    ask?: 'widget';
    art?: boolean;
  }) => {
    try {
      if (typeof fn !== 'function')
        throw new Error('Export defineSummary() as the default of summary.ts');
      let value: unknown;
      if (ask !== 'widget') value = fn(view, ctx) ?? null;
      else {
        if (typeof widget?.view !== 'function')
          throw new Error('Export defineWidget() as `widget` from summary.ts');
        const shown = widget.view(view, ctx) ?? {};
        const own =
          shown.board && !widget.scored && (shown.note !== undefined || !ctx.result)
            ? null
            : fn(view, ctx);
        value = {
          board: shown.board ?? own?.board,
          sides: shown.sides,
          scores: widget.scored ? own?.scores : undefined,
          moves: shown.moves ?? [],
          flip: shown.flip,
          note: shown.note ?? (ctx.result ? own?.note : undefined),
          ...(art
            ? {
                art: widget.art ?? {},
                settings: widget.settings ?? {},
                order: widget.order,
                watch: widget.watch,
                scored: widget.scored,
              }
            : {}),
        };
      }
      return { ok: true, value: JSON.parse(JSON.stringify(value)) };
    } catch (e) {
      const message = (e as Error | null)?.message ?? e;
      return { ok: false, error: String(message || 'The widget failed').slice(0, 300) };
    }
  };
}
