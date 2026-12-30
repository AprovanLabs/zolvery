import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import { MatchContext } from '../view/context';
import { type Box, cx, seatColor, vars } from './base';
import { useMarked, useShifts } from './board';
import { useFit } from './fit';
import { useKeys } from './keys';

export interface Cell {
  content?: ReactNode;
  /** Defaults to a chess-style name such as `e4`. */
  label?: string;
  tone?: 'soft' | 'hold' | 'good' | 'bad' | 'used' | 'ink' | 'dark' | 'accent';
  /** Tints the cell in this seat's color. */
  seat?: Seat;
  /** Marks where the last move happened. */
  last?: boolean;
  /** Fades what the cell holds. */
  dim?: boolean;
  /** Crosses out and fades what the cell holds. */
  struck?: boolean;
  /** A dashed outline for a place still to be filled. */
  empty?: boolean;
  /** `dot` suggests a move and `ring` a capture. */
  mark?: 'dot' | 'ring' | 'cross';
  selected?: boolean;
  /** Can't be pressed, though arrow keys still reach it. */
  disabled?: boolean;
  /** Leaves a hole in the board. */
  hidden?: boolean;
  /** Small text in the top left corner. */
  note?: string;
  /** Names the kind of piece here, so one you drew yourself moves. `false` leaves it still. */
  piece?: string | number | false | null;
  /** How many pieces are here, when fewer are drawn. */
  count?: number;
  /** Marks a winning piece. Such pieces hop in turn. */
  won?: boolean;
  className?: string;
}

interface GridProps extends Box {
  columns: number;
  gap?: number;
  /** Describes one cell, counted row by row from the top left. */
  cell?: (index: number) => Cell | ReactNode;
  /** Defaults to `columns`. */
  rows?: number;
  onCell?: (index: number) => void;
  /** `raised` lifts each tile that can be pressed. `framed` sets tiles on a tinted board. */
  look?: 'plain' | 'checkered' | 'tiles' | 'raised' | 'framed';
  /** Clues or targets beside each row and column, such as `{ right: [7, { content: 9, tone: 'good' }] }`. */
  clues?: Clues;
  /** Turns the board around. */
  flip?: boolean;
  /** Letters and numbers along the edges. */
  coords?: boolean;
  /** Draws thick lines every `[rows, columns]`. */
  blocks?: readonly [rows: number, cols: number];
  /** Keys pressed on a cell. Return true when handled. */
  onKey?: (key: string, index: number) => boolean | void;
  /**
   * The cell the player is on, for boards people type into. It shows as
   * selected unless the cell sets `selected`, and keys pressed anywhere in the view reach `onKey` for it.
   * Give one board per view a cursor.
   */
  cursor?: number;
  /** Where arrow keys move the cursor. Also handles presses when `onCell` is absent. */
  onCursor?: (index: number) => void;
  /** A drag across cells. `done` is true on release, and `to` equals `from` when cancelled. */
  onDrag?: (from: number, to: number, done: boolean) => void;
  /** Cell width divided by height. */
  aspect?: number;
  /** Largest cell width in pixels. Defaults to 64. */
  maxCell?: number;
  /** Cells each piece passed through in the latest move, like `[[from, to]]`. Moves are guessed without it. */
  paths?: readonly (readonly number[])[];
  /** `'drop'` drops new pieces from above, `'place'` never slides them, `false` is still. */
  motion?: boolean | 'drop' | 'place';
  label?: string;
}

/** A clue beside a row or column. */
export interface Clue {
  content?: ReactNode;
  /** A small second value below, such as the running total. */
  note?: ReactNode;
  tone?: 'soft' | 'hold' | 'good' | 'bad' | 'used' | 'accent';
  label?: string;
}
export interface Clues {
  top?: (Clue | ReactNode)[];
  right?: (Clue | ReactNode)[];
  bottom?: (Clue | ReactNode)[];
  left?: (Clue | ReactNode)[];
}

const isCell = (c: unknown): c is Cell =>
  typeof c === 'object' && c !== null && !('$$typeof' in c) && !Array.isArray(c);

const MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * A layout grid for children, or a game board when given `cell`. Tokens and
 * figures on a board move, land, and are captured by themselves.
 */
export function Grid(props: GridProps) {
  if (props.cell) return <Cells {...props} cell={props.cell} />;
  return <Layout {...props} />;
}

function Layout({ columns, gap, className, style, children, paths, motion }: GridProps) {
  const ref = useRef<HTMLDivElement>(null);
  useMarked(ref, paths, motion);
  return (
    <div
      ref={ref}
      className={cx('z-grid', className)}
      style={{
        ...vars({
          '--z-cols': columns,
          '--z-grid-gap': gap === undefined ? undefined : `${gap}px`,
        }),
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function Cells({
  columns: cols,
  rows = cols,
  cell,
  onCell: press,
  onKey,
  cursor,
  onCursor,
  onDrag,
  look = 'plain',
  clues,
  flip,
  coords,
  blocks,
  aspect = 1,
  maxCell = 64,
  paths,
  motion,
  gap,
  label = 'Board',
  className,
  style,
}: GridProps & { cell: (index: number) => Cell | ReactNode }) {
  const size = rows * cols;
  const [focus, setFocus] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; to: number } | null>(null);
  const dragged = useRef(false);
  const steered = cursor !== undefined;
  const onCell = press ?? onCursor;
  const live = !!(onCell || onKey || onDrag);

  const cells: Cell[] = [];
  for (let i = 0; i < size; i++) {
    const c = cell(i);
    const x = isCell(c) ? c : { content: c as ReactNode };
    cells.push(i === cursor && x.selected === undefined ? { ...x, selected: true } : x);
  }
  const at = (pos: number) => (flip ? size - 1 - pos : pos);
  const held = steered ? cursor : focus;
  let stop = held >= 0 && held < size && !cells[held].hidden ? held : -1;
  if (stop < 0) stop = cells.findIndex((c) => c.selected && !c.hidden);
  if (stop < 0) {
    let any = -1;
    for (let p = 0; p < size && stop < 0; p++) {
      const c = cells[at(p)];
      if (c.hidden) continue;
      if (any < 0) any = at(p);
      if (!c.disabled) stop = at(p);
    }
    if (stop < 0) stop = any;
  }

  const indexOf = (t: EventTarget | null) => {
    const el = (t as Element | null)?.closest?.('[data-cell]');
    return el && ref.current?.contains(el) ? Number(el.getAttribute('data-cell')) : -1;
  };

  // Keyboard focus follows a cursor the game moves.
  useLayoutEffect(() => {
    if (cursor !== undefined && ref.current?.contains(document.activeElement)) {
      ref.current.querySelector<HTMLElement>(`[data-cell="${cursor}"]`)?.focus({
        preventScroll: true,
      });
    }
  }, [cursor]);

  const handle = (k: string, i: number) => {
    if (onKey?.(k, i) === true) return true;
    const d = MOVES[k];
    if (!d) return false;
    let r = Math.floor(at(i) / cols) + d[0];
    let c = (at(i) % cols) + d[1];
    while (r >= 0 && r < rows && c >= 0 && c < cols) {
      const j = at(r * cols + c);
      if (!cells[j].hidden && !(steered && cells[j].disabled)) {
        if (steered) onCursor?.(j);
        else {
          setFocus(j);
          ref.current?.querySelector<HTMLElement>(`[data-cell="${j}"]`)?.focus();
        }
        break;
      }
      r += d[0];
      c += d[1];
    }
    return true;
  };
  const key = (e: KeyboardEvent) => {
    const i = indexOf(e.target);
    if (i < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (handle(e.key, steered && stop >= 0 ? stop : i)) e.preventDefault();
  };
  useKeys(
    steered && live && stop >= 0
      ? (k, e) => {
          if (indexOf(e.target) >= 0) return;
          if (handle(k, stop)) return true;
          if ((k === 'Enter' || k === ' ') && onCell && !cells[stop].disabled) {
            onCell(stop);
            return true;
          }
        }
      : undefined,
  );

  const under = (e: PointerEvent) => indexOf(document.elementFromPoint(e.clientX, e.clientY));
  const pointer = onDrag && {
    onPointerDown(e: PointerEvent) {
      dragged.current = false;
      const i = indexOf(e.target);
      if (i < 0 || e.button !== 0) return;
      drag.current = { from: i, to: i };
      (e.target as Element).releasePointerCapture?.(e.pointerId);
      ref.current?.setPointerCapture?.(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      const d = drag.current;
      if (!d) return;
      const i = under(e);
      if (i < 0 || i === d.to) return;
      d.to = i;
      dragged.current = true;
      onDrag(d.from, i, false);
    },
    onPointerUp() {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (dragged.current) onDrag(d.from, d.to, true);
      else if (!cells[d.from].disabled) onCell?.(d.from);
    },
    onPointerCancel() {
      const d = drag.current;
      drag.current = null;
      if (d && dragged.current) onDrag(d.from, d.from, true);
    },
  };

  const space = gap ?? (look === 'tiles' || look === 'raised' ? 6 : look === 'framed' ? 5 : 0);
  const widest = cols * maxCell + (cols - 1) * space + (look === 'framed' ? 26 : 6);
  useFit(ref, widest);
  useShifts(
    ref,
    (root) => {
      const boxes: HTMLElement[] = new Array(size);
      for (const c of root.children) {
        const i = c.getAttribute('data-cell');
        if (i !== null) boxes[Number(i)] = c as HTMLElement;
      }
      return Array.from(boxes);
    },
    (_, i) => cells[i],
    { paths, motion, shape: `${cols}:${!!flip}` },
  );
  const wrapped = coords || !!clues;
  const line: ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = at(r * cols + c);
      const x = cells[i];
      if (x.hidden) {
        line.push(<span key={i} className="z-hole" />);
        continue;
      }
      const row = Math.floor(i / cols);
      const col = i % cols;
      const dark = (rows - 1 - row + col) % 2 === 0;
      const name = x.label ?? `${String.fromCharCode(97 + col)}${rows - row}`;
      const edge =
        blocks &&
        `${c < cols - 1 && (c + 1) % blocks[1] === 0 ? 'r' : ''}${r < rows - 1 && (r + 1) % blocks[0] === 0 ? 'b' : ''}`;
      const props = {
        className: cx('z-cell', x.className),
        'data-cell': i,
        'data-dark': (look === 'checkered' && dark) || undefined,
        'data-tone': x.tone,
        'data-mark': x.mark,
        'data-selected': x.selected || undefined,
        'data-cursor': i === cursor || undefined,
        'data-edge': edge || undefined,
        'data-last': x.last || undefined,
        'data-dim': x.dim || undefined,
        'data-struck': x.struck || undefined,
        'data-empty': x.empty || undefined,
        'data-own': x.seat === undefined ? undefined : true,
        style: x.seat === undefined ? undefined : vars({ '--z-c-own': seatColor(x.seat) }),
        'aria-label': name,
      };
      const inner = (
        <>
          {x.note && <small className="z-note">{x.note}</small>}
          {x.content}
        </>
      );
      line.push(
        live ? (
          <button
            key={i}
            type="button"
            {...props}
            tabIndex={i === stop ? 0 : -1}
            aria-pressed={x.selected}
            aria-disabled={x.disabled || undefined}
            onFocus={() => setFocus(i)}
            onClick={(e) => {
              // Pointer presses on a draggable board are handled on release.
              if (onDrag && e.detail > 0) return;
              if (!x.disabled) onCell?.(i);
            }}
          >
            {inner}
          </button>
        ) : (
          <span key={i} role="img" {...props}>
            {inner}
          </span>
        ),
      );
    }
  }

  const board = (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx('z-cells', wrapped ? undefined : className)}
      data-look={look}
      data-drag={onDrag ? true : undefined}
      style={{
        ...vars({
          '--z-cols': cols,
          '--z-aspect': aspect,
          '--z-cell-gap': `${space}px`,
          maxWidth: `${widest}px`,
        }),
        ...(wrapped ? {} : style),
      }}
      onKeyDown={key}
      {...pointer}
    >
      {line}
    </div>
  );
  const seq = (n: number) => Array.from({ length: n }, (_, k) => (flip ? n - 1 - k : k));
  if (clues) {
    const side = (name: keyof Clues, n: number) =>
      clues[name] && (
        <div className="z-clue-side" data-side={name}>
          {seq(n).map((k) => {
            const c = clues[name]![k];
            const x: Clue = isCell(c) ? (c as Clue) : { content: c as ReactNode };
            return (
              <span
                key={k}
                className="z-clue"
                data-tone={x.tone}
                data-noted={x.note != null || undefined}
                data-long={
                  ((typeof x.content === 'string' || typeof x.content === 'number') &&
                    String(x.content).length > 3) ||
                  undefined
                }
                {...(x.label ? { role: 'img', 'aria-label': x.label } : {})}
              >
                {x.content}
                {x.note != null && <small>{x.note}</small>}
              </span>
            );
          })}
        </div>
      );
    const sides = (clues.left ? 1 : 0) + (clues.right ? 1 : 0);
    return (
      <div
        className={cx('z-clues', className)}
        data-look={look}
        style={{
          ...vars({ '--z-cell-gap': `${space}px` }),
          maxWidth: `${widest + sides * 48}px`,
          gridTemplateColumns: `${clues.left ? 'auto ' : ''}minmax(0, 1fr)${clues.right ? ' auto' : ''}`,
          gridTemplateAreas: [
            clues.top && `"${clues.left ? '. ' : ''}top${clues.right ? ' .' : ''}"`,
            `"${clues.left ? 'left ' : ''}board${clues.right ? ' right' : ''}"`,
            clues.bottom && `"${clues.left ? '. ' : ''}bottom${clues.right ? ' .' : ''}"`,
          ]
            .filter(Boolean)
            .join(' '),
          ...style,
        }}
      >
        {side('top', cols)}
        {side('left', rows)}
        {board}
        {side('right', rows)}
        {side('bottom', cols)}
      </div>
    );
  }
  if (!coords) return board;
  return (
    <div
      className={cx('z-coords', className)}
      style={{ maxWidth: `${cols * maxCell + (cols - 1) * space + 26}px`, ...style }}
    >
      <div aria-hidden="true">
        {seq(rows).map((r) => (
          <span key={r}>{rows - r}</span>
        ))}
      </div>
      {board}
      <i />
      <div aria-hidden="true">
        {seq(cols).map((c) => (
          <span key={c}>{String.fromCharCode(97 + c)}</span>
        ))}
      </div>
    </div>
  );
}

export interface Step {
  from: number;
  to: number;
}

/**
 * Pick a piece, then where it goes. Spread `cell(i)` into each cell and pass
 * `pick` to `onCell`. `choose` settles several moves between the same cells.
 */
export function useMove<M extends Step>(
  moves: readonly M[],
  onMove: (move: M) => void,
  choose?: (moves: M[]) => void,
) {
  const seq = useContext(MatchContext)?.seq ?? 0;
  const [held, setHeld] = useState<{ from: number; seq: number } | null>(null);
  const from =
    held && held.seq === seq && moves.some((m) => m.from === held.from) ? held.from : null;
  const targets = from === null ? [] : moves.filter((m) => m.from === from).map((m) => m.to);
  const can = (i: number) => moves.some((m) => m.from === i);
  const clear = () => setHeld(null);
  const pick = (i: number) => {
    const hits = from === null ? [] : moves.filter((m) => m.from === from && m.to === i);
    if (hits.length) {
      clear();
      if (hits.length > 1 && choose) choose(hits);
      else onMove(hits[0]);
    } else setHeld(i !== from && can(i) ? { from: i, seq } : null);
  };
  return {
    from,
    targets,
    clear,
    pick,
    /** Props for the `Pile` numbered `i`. */
    pile: (i: number) => {
      const target = targets.includes(i);
      return {
        onPick: () => pick(i),
        selected: i === from,
        target,
        movable: can(i),
        disabled: !target && !can(i),
      };
    },
    cell: (i: number): Pick<Cell, 'selected' | 'mark' | 'disabled'> => {
      const target = targets.includes(i);
      return {
        selected: i === from || undefined,
        mark: target ? 'dot' : undefined,
        disabled: !target && !can(i),
      };
    },
  };
}

const EMBLEMS = [
  'M12 6a6 6 0 1 0 .01 0z',
  'M12 5l7 13H5z',
  'M6.5 6.5h11v11h-11z',
  'M12 4l7 8-7 8-7-8z',
  'M10 5h4v5h5v4h-5v5h-4v-5H5v-4h5z',
  'M12 4l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 16.4 7 19.2l1.2-5.6L4 9.8l5.6-.6z',
];

/** A simple piece that fills its cell. */
export function Token({
  seat,
  color,
  shape = 'disc',
  count,
  crowned,
  marked,
  size,
  label,
  className,
  children,
}: {
  seat?: Seat;
  /** `light`, `dark`, or any CSS color. */
  color?: 'light' | 'dark' | (string & {});
  shape?: 'disc' | 'square' | 'diamond' | 'glyph';
  count?: number;
  crowned?: boolean;
  /** Adds a shape of its own for each seat, so color is not the only difference. */
  marked?: boolean;
  /** Width in pixels. Defaults to most of a cell. */
  size?: number;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const fill =
    color === 'light'
      ? 'var(--z-paper)'
      : color === 'dark'
        ? 'var(--z-ink)'
        : (color ?? (seat === undefined ? 'var(--z-paper)' : seatColor(seat)));
  return (
    <span
      className={cx('z-token', className)}
      data-shape={shape}
      data-dark={color === 'dark' || undefined}
      data-crowned={crowned || undefined}
      data-colored={(shape === 'glyph' && (color !== undefined || seat !== undefined)) || undefined}
      {...(label ? { role: 'img', 'aria-label': label } : {})}
      style={vars({ '--z-fill': fill, '--z-t': size === undefined ? undefined : `${size}px` })}
    >
      {children ??
        count ??
        (marked && seat !== undefined ? (
          <svg className="z-emblem" viewBox="0 0 24 24" aria-hidden="true">
            <path d={EMBLEMS[seat % EMBLEMS.length]} />
          </svg>
        ) : null)}
    </span>
  );
}
