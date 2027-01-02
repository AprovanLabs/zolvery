import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import type { Dir } from '../play/grid';
import type { HexShape } from '../play/hex';
import { type MazeWalls, mazeGrid, readMaze } from '../play/maze';
import type { TerritoryMap } from '../play/territory';
import { pickCell } from '../runtime/pick';
import { MatchContext } from '../view/context';
import { type Box, cx, seatColor, vars } from './base';
import { useMarked, useShifts } from './board';
import { describeCell } from './describe';
import { useFit } from './fit';
import {
  FRAME_MARGIN,
  HexGround,
  hexLayout,
  hexNear,
  hexPlace,
  hexToward,
  PEG_MARGIN,
  TILE_MARGIN,
} from './hex';
import { useKeys } from './keys';
import { Emblem } from './named';
import { Ground, type Link, type Places, Points, placesLayout, placesRoute } from './points';
import { dragDir, keyDir } from './steer';
import { TerritoryGround, territoryAt, territoryLayout, useMapRoom } from './territory';
import { type Trail, TrailLayer, trailShares } from './trail';
import { WallLayer } from './walls';

export type { Places, Trail };

export interface Cell {
  content?: ReactNode;
  /** Defaults to a chess-style name such as `e4`. */
  label?: string;
  tone?: 'soft' | 'hold' | 'good' | 'bad' | 'used' | 'ink' | 'dark' | 'accent';
  /** Tints the cell in this seat's color. */
  seat?: Seat;
  /** Fills the cell with any CSS color. A `tone` covers it. */
  color?: string;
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
  /** Names what this cell holds as a piece for `useDragDrop`. */
  grab?: string;
  /** Names this cell as a target for `useDragDrop`. */
  drop?: string;
  className?: string;
}

interface GridProps extends Box {
  /** Needed unless `hex`, `map`, `places`, or `walls` is given. */
  columns?: number;
  /** Draws this hex board in place of rows and columns. */
  hex?: HexShape;
  /**
   * Draws a map from `territoryMap()`, one cell for each territory, with its
   * coasts, regions, mountains, rivers, passes, and sea crossings. It turns to
   * suit the screen and keeps a symmetric map's `half` at the bottom. A
   * `mark` outlines the territory.
   */
  map?: TerritoryMap;
  /** Turns a hex board clockwise in sixths of a circle. */
  turn?: number;
  /** Routes to draw beneath the pieces, such as the latest move. Each is a list of cells or a `Trail` with its own look. */
  trail?: readonly (readonly number[] | Trail)[];
  /**
   * Makes a board played on points, with lines through the centers of cells.
   * `true` joins every neighbor. A list such as `[[0, 6], [0, 42]]` draws only those lines.
   */
  points?: boolean | readonly Link[];
  /**
   * Sets each cell wherever you choose on a board of points, in place of rows
   * and columns. `points` joins them with lines. Create it once at the top of a file.
   */
  places?: Places;
  /**
   * SVG drawn beneath the cells, such as curved tracks or joined walls. Units
   * are those of a `places` board, or one per cell on rows and columns, where
   * plain cells turn clear to show it and `gap` defaults to 0. `cellOutline`
   * traces groups of cells.
   */
  ground?: ReactNode;
  /** Hears the cell under the mouse or keyboard focus that can be pressed. */
  onAim?: (index: number | null) => void;
  gap?: number;
  /** Describes one cell, counted row by row from the top left. */
  cell?: (index: number) => Cell | ReactNode;
  /** Defaults to `columns`. */
  rows?: number;
  onCell?: (index: number) => void;
  /**
   * `raised` lifts each tile that can be pressed. `framed` sets tiles on a tinted board.
   * `pegs` draws a hex or `points` board as holes joined by lines.
   */
  look?: 'plain' | 'checkered' | 'tiles' | 'raised' | 'framed' | 'pegs';
  /** Clues or targets beside each row and column, such as `{ right: [7, { content: 9, tone: 'good' }] }`. */
  clues?: Clues;
  /** Turns the board around. */
  flip?: boolean;
  /** Letters and numbers along the edges. */
  coords?: boolean;
  /** Draws thick lines every `[rows, columns]`. */
  blocks?: readonly [rows: number, cols: number];
  /** A region number per cell, or -1 for none. Thick lines divide regions, each tinted unless its cell has a `color`. */
  regions?: readonly number[];
  /**
   * Draws walls between cells, for a maze. Give it a `Maze` from
   * `generateMaze`, which also sets the board's size. Pieces travel along the
   * passages, and arrow keys move a `cursor` only through openings. `marked`
   * lists edges drawn dashed in the accent color, such as doors or walls that
   * can open; arrow keys may cross those.
   */
  walls?: MazeWalls & { marked?: readonly number[] };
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
  /**
   * Steers one piece around the board, as in a maze or a pushing puzzle.
   * Hears arrow keys and W, A, S, D pressed anywhere in the view, and swipes
   * across the board. A long drag steps again for each cell crossed. A plain
   * press still goes to `onCell`, and `cursor` marks the piece.
   */
  onSteer?: (dir: Dir) => void;
  /** A drag across cells. `done` is true on release, and `to` equals `from` when cancelled. */
  onDrag?: (from: number, to: number, done: boolean) => void;
  /**
   * Paints across cells with a drag. Hears each cell reached, in order, with
   * the cell where the drag began. A plain press still goes to `onCell`.
   */
  onPaint?: (cell: number, from: number, stroke: number) => void;
  /** A right click on a cell. */
  onAlt?: (index: number) => void;
  /** Cell width divided by height. */
  aspect?: number;
  /** Largest cell width in pixels. Defaults to 64, or 110 on a `map`. A board that fills grows past it. */
  maxCell?: number;
  /** Cells each piece passed through in the latest move, like `[[from, to]]`. Moves are guessed without it. */
  paths?: readonly (readonly number[])[];
  /**
   * `'drop'` drops new pieces from above, `'place'` never slides them, `'glide'`
   * slides them smoothly along long `paths`, `'step'` moves them all at once
   * and quickly, as when one pushes another, and `false` is still.
   */
  motion?: boolean | 'drop' | 'place' | 'glide' | 'step';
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

// Soft tints that stay apart from each other and from gold pieces.
const REGION_TINTS = [
  '#cfe0ff',
  '#ffd3c2',
  '#c9ecd3',
  '#e6d6ff',
  '#ffd0e3',
  '#c4eef0',
  '#f3e3c3',
  '#dfe2ea',
  '#e2efb8',
  '#f2cfe9',
];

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
  if (props.cell && props.map && !props.hex) return <MapCells {...props} map={props.map} />;
  // Points replace tiles. Only `pegs` keeps its look.
  if (props.cell && (props.points || props.places) && !props.hex)
    return (
      <Cells {...props} cell={props.cell} look={props.look === 'pegs' ? 'pegs' : 'plain'} gap={0} />
    );
  if (props.cell && props.walls && !props.hex)
    return <Cells {...props} cell={props.cell} look="plain" />;
  if (props.cell) return <Cells {...props} cell={props.cell} />;
  return <Layout {...props} />;
}

function MapCells(props: GridProps & { map: TerritoryMap }) {
  const { turned, room } = useMapRoom(props.map);
  const plan = territoryLayout(props.map, turned, props.flip);
  // Leaves room for scores above and controls below.
  const fit = room ? Math.max(240, room - 220) / plan.height : Infinity;
  return (
    <Cells
      key={+turned}
      {...props}
      cell={props.cell!}
      look="plain"
      gap={0}
      turn={+turned}
      maxCell={Math.min(props.maxCell ?? 110, Math.max(36, fit))}
    />
  );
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
  walls,
  columns: cols = walls?.cols ?? 1,
  rows = walls?.rows ?? cols,
  hex,
  map: chart,
  turn = 0,
  trail,
  points,
  places,
  ground,
  onAim,
  cell,
  onCell: press,
  onKey,
  cursor,
  onCursor,
  onSteer,
  onDrag,
  onPaint,
  onAlt,
  look = 'plain',
  clues: hints,
  flip,
  coords: letters,
  blocks,
  regions: areas,
  aspect = 1,
  maxCell = 64,
  paths,
  motion,
  gap,
  label = 'Board',
  className,
  style,
}: GridProps & { cell: (index: number) => Cell | ReactNode }) {
  const land = chart && !hex ? territoryLayout(chart, !!turn, flip) : null;
  const free = hex || land ? undefined : places;
  const size = hex ? hex.size : land ? land.x.length : free ? free.at.length : rows * cols;
  const sixths = turn + (flip ? 3 : 0);
  const margin = look === 'pegs' ? PEG_MARGIN : look === 'framed' ? FRAME_MARGIN : TILE_MARGIN;
  const plan = hex
    ? hexLayout(hex, sixths, margin)
    : land
      ? land
      : free
        ? placesLayout(free, flip)
        : null;
  const told = useRef<number | null>(null);
  const pressed = useRef<{ el: Element; i: number } | null>(null);
  // Only rows and columns have room for these.
  const coords = !plan && letters;
  const clues = plan ? undefined : hints;
  const regions = plan ? undefined : areas;
  const walled = plan || points ? undefined : walls;
  const match = useContext(MatchContext);
  const [focus, setFocus] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; to: number } | null>(null);
  const dragged = useRef(false);
  const stroke = useRef(0);
  const swipe = useRef<{ x: number; y: number; far: number } | null>(null);
  const steered = cursor !== undefined;
  const onCell = press ?? onCursor;
  const drags = !!(onDrag || onPaint || onSteer);
  const live = !!(onCell || onKey || drags);
  const steer = (d: Dir) => onSteer?.(flip ? [-d[0] || 0, -d[1] || 0] : d);

  const cells: Cell[] = [];
  for (let i = 0; i < size; i++) {
    const c = cell(i);
    const x = isCell(c) ? c : { content: c as ReactNode };
    cells.push(i === cursor && x.selected === undefined && !onSteer ? { ...x, selected: true } : x);
  }
  const at = (pos: number) => (plan ? plan.order[pos] : flip ? size - 1 - pos : pos);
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
    const way = onSteer && keyDir(k);
    if (way) {
      steer(way);
      return true;
    }
    const d = MOVES[k];
    if (!d) return false;
    if (plan) {
      const j = hexToward(plan, i, d, (n) => !cells[n].hidden && !(steered && cells[n].disabled));
      if (j >= 0) {
        if (steered) onCursor?.(j);
        else {
          setFocus(j);
          ref.current?.querySelector<HTMLElement>(`[data-cell="${j}"]`)?.focus();
        }
      }
      return true;
    }
    if (walled && steered) {
      const g = mazeGrid(rows, cols);
      const turn: [number, number] = flip ? [-d[0], -d[1]] : d;
      const e = g.side(i, turn);
      const j = g.step(i, turn);
      const open = !walled.walls[e] || !!walled.marked?.includes(e);
      if (j >= 0 && open && !cells[j].hidden && !cells[j].disabled) onCursor?.(j);
      return true;
    }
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
    (steered || onSteer) && live && stop >= 0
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

  /** The cell meant by a press on a hex board. A near miss finds the cell beside it. */
  const aimed = (e: MouseEvent) => {
    let i = indexOf(e.target);
    if (!plan || (!land && i >= 0 && !cells[i].disabled)) return i;
    const box = ref.current!.getBoundingClientRect();
    const unit = box.width / plan.width;
    const open = (n: number) => !cells[n].hidden && !cells[n].disabled;
    const x = (e.clientX - box.left) / unit;
    const y = (e.clientY - box.top) / unit;
    if (land) {
      // Cells overlap on a map, so the outline under the pointer decides.
      const hit = territoryAt(land, x, y);
      if (hit >= 0 && !cells[hit].hidden) i = hit;
      if (i >= 0 && open(i)) return i;
      const j = hexNear(plan, x, y, Math.min(0.9, 24 / unit), open);
      return j >= 0 ? j : i;
    }
    // Small cells forgive more.
    const j = hexNear(plan, x, y, Math.max(0.62, Math.min(1, 22 / unit)), open);
    return j >= 0 ? j : i;
  };
  if (told.current !== null && (!cells[told.current] || cells[told.current].disabled))
    told.current = null;
  const tell = (i: number) => {
    const now = i >= 0 && !cells[i].disabled ? i : null;
    if (told.current === now) return;
    told.current = now;
    onAim?.(now);
  };
  const under = (e: PointerEvent) => {
    if (land) {
      const box = ref.current!.getBoundingClientRect();
      const unit = box.width / land.width;
      return territoryAt(land, (e.clientX - box.left) / unit, (e.clientY - box.top) / unit);
    }
    return indexOf(document.elementFromPoint(e.clientX, e.clientY));
  };
  const pointer = drags && {
    onPointerDown(e: PointerEvent) {
      dragged.current = false;
      stroke.current++;
      const i = land ? under(e) : indexOf(e.target);
      if (i < 0 || e.button !== 0) return;
      drag.current = { from: i, to: i };
      swipe.current = { x: e.clientX, y: e.clientY, far: 18 };
      (e.target as Element).releasePointerCapture?.(e.pointerId);
      ref.current?.setPointerCapture?.(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      const d = drag.current;
      if (!d) return;
      const w = onSteer && swipe.current;
      if (w) {
        const dx = e.clientX - w.x;
        const dy = e.clientY - w.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < w.far) return;
        const wide = (ref.current?.clientWidth ?? 0) / cols;
        swipe.current = { x: e.clientX, y: e.clientY, far: Math.max(36, wide) };
        dragged.current = true;
        steer(dragDir(dx, dy));
        return;
      }
      const i = under(e);
      if (i < 0 || i === d.to) return;
      if (onPaint) {
        if (!dragged.current) onPaint(d.from, d.from, stroke.current);
        // A quick drag skips cells, so fill in the ones between.
        if (plan) onPaint(i, d.from, stroke.current);
        const [r0, c0] = [Math.floor(d.to / cols), d.to % cols];
        const [dr, dc] = [Math.floor(i / cols) - r0, (i % cols) - c0];
        const n = plan ? 0 : Math.max(Math.abs(dr), Math.abs(dc));
        for (let k = 1; k <= n; k++) {
          const j = (r0 + Math.round((dr * k) / n)) * cols + c0 + Math.round((dc * k) / n);
          onPaint(j, d.from, stroke.current);
        }
      }
      d.to = i;
      dragged.current = true;
      onDrag?.(d.from, i, false);
    },
    onPointerUp() {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (dragged.current) onDrag?.(d.from, d.to, true);
      else if (!cells[d.from].disabled) onCell?.(d.from);
    },
    onPointerCancel() {
      const d = drag.current;
      drag.current = null;
      if (d && dragged.current) onDrag?.(d.from, d.from, true);
    },
  };

  const wrapped = coords || !!clues;
  // Chrome takes a quick drag for a fling and spends the next tap stopping it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!drags || !el) return;
    const hold = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', hold, { passive: false });
    return () => el.removeEventListener('touchmove', hold);
  }, [drags, wrapped]);

  const backed = !!ground && !plan && !points;
  const space = walled
    ? 0
    : (gap ?? (backed ? 0 : look === 'tiles' || look === 'raised' ? 6 : look === 'framed' ? 5 : 0));
  const widest = plan
    ? Math.round(plan.width * maxCell)
    : cols * maxCell + (cols - 1) * space + (look === 'framed' ? 26 : 6);
  useFit(ref, widest);
  const bends = free?.bends?.length ? placesRoute(free, flip) : null;
  useShifts(
    ref,
    (root) => {
      const boxes: HTMLElement[] = new Array(bends ? bends.x.length : size);
      for (const c of root.children) {
        const i = c.getAttribute('data-cell');
        if (i !== null) boxes[Number(i)] = c as HTMLElement;
      }
      return Array.from(boxes);
    },
    (_, i) => cells[i],
    {
      paths,
      motion: motion ?? (walled ? 'glide' : undefined),
      way: walled ? (a, b) => readMaze({ rows, cols, walls: walled.walls }).path(a, b) : undefined,
      shape: hex ? `hex:${sixths}` : land ? `map:${turn}:${!!flip}` : `${cols}:${!!flip}`,
      where:
        free && plan
          ? (root, i) => {
              const box = root.getBoundingClientRect();
              const unit = box.width / plan.width;
              const { x, y } = bends ?? plan;
              return { x: box.left + x[i] * unit, y: box.top + y[i] * unit };
            }
          : undefined,
    },
  );
  const line: ReactNode[] = [];
  const shade = (i: number) => (((hex!.row(i) - hex!.col(i)) % 3) + 3) % 3 === 0;
  if (hex && plan)
    line.push(
      <HexGround
        key="ground"
        layout={plan}
        cells={cells}
        look={look}
        dark={look === 'checkered' ? shade : undefined}
        live={live}
      />,
    );
  if (land) line.push(<TerritoryGround key="ground" l={land} cells={cells} />);
  if (backed)
    line.push(
      <Ground key="ground" {...{ rows, cols, flip }}>
        {ground}
      </Ground>,
    );
  if ((points || free) && !hex && !land)
    line.push(
      <Points
        key="points"
        points={points || true}
        {...{ rows, cols, flip, plan, ground }}
        shown={(i) => !cells[i].hidden}
      />,
    );
  // Boards with clear cells draw routes in one layer over their ground.
  const layered = !!plan || !!points;
  if (layered && trail?.length) {
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; !plan && i < size; i++) {
      x.push((at(i) % cols) + 0.5);
      y.push(Math.floor(at(i) / cols) + 0.5);
    }
    line.push(
      <TrailLayer
        key="trail"
        routes={trail}
        x={bends?.x ?? plan?.x ?? x}
        y={bends?.y ?? plan?.y ?? y}
        width={plan?.width ?? cols}
        height={plan?.height ?? rows}
      />,
    );
  }
  const shares = !layered && trail?.length ? trailShares(trail, cols, size, flip, space > 0) : null;
  for (let p = 0; p < size; p++) {
    const i = at(p);
    const r = Math.floor(p / cols);
    const c = p % cols;
    const x = cells[i];
    if (x.hidden) {
      if (!plan) line.push(<span key={i} className="z-hole" />);
      continue;
    }
    const row = Math.floor(i / cols);
    const col = i % cols;
    const dark = !plan && (rows - 1 - row + col) % 2 === 0;
    const name =
      x.label ??
      (hex
        ? hex.name(i)
        : land
          ? chart!.territories[i].name
          : free
            ? `${i + 1}`
            : `${String.fromCharCode(97 + col)}${rows - row}`);
    const wall = (q: number) => !!regions && regions[i] !== regions[at(q)];
    const right = !plan && c < cols - 1 && ((blocks && (c + 1) % blocks[1] === 0) || wall(p + 1));
    const below =
      !plan && r < rows - 1 && ((blocks && (r + 1) % blocks[0] === 0) || wall(p + cols));
    // Walls between regions are shared by both cells, so corners close.
    const left = c > 0 && wall(p - 1);
    const above = r > 0 && wall(p - cols);
    const edge = `${right ? 'r' : ''}${below ? 'b' : ''}${left ? 'l' : ''}${above ? 't' : ''}`;
    const color =
      x.color ??
      (regions && x.seat === undefined && regions[i] >= 0
        ? REGION_TINTS[regions[i] % REGION_TINTS.length]
        : undefined);
    const paint =
      x.seat === undefined && color === undefined
        ? undefined
        : vars({
            '--z-c-own': x.seat === undefined ? undefined : seatColor(x.seat),
            '--z-c-fill': color,
          });
    const props = {
      className: cx('z-cell', x.className),
      'data-cell': i,
      'data-grab': x.grab,
      'data-drop': x.drop,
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
      'data-color': color === undefined ? undefined : true,
      style: plan ? { ...hexPlace(plan, i), ...paint } : paint,
      'aria-label': name,
      // The name stays put for whatever finds cells by it.
      'aria-description': x.label === undefined ? describeCell(x, match) : undefined,
    };
    const inner = (
      <>
        {shares?.get(i)}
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
          onFocus={(e) => {
            setFocus(i);
            if (onAim && e.currentTarget.matches(':focus-visible')) tell(i);
          }}
          onClick={(e) => {
            // Pointer presses on a draggable board are handled on release.
            if (drags && e.detail > 0) return;
            // Pointer presses on a hex board are handled by the board.
            if (plan && e.detail > 0) return;
            if (!x.disabled) onCell?.(i);
          }}
          onContextMenu={
            onAlt &&
            ((e) => {
              e.preventDefault();
              // A long touch also asks for a menu.
              if ((e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') return;
              if (drag.current) return;
              if (!x.disabled) onAlt(i);
            })
          }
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

  if (walled)
    line.push(
      <WallLayer
        key="walls"
        rows={rows}
        cols={cols}
        walls={walled.walls}
        marked={walled.marked}
        flip={flip}
        shown={(i) => !cells[i].hidden}
      />,
    );

  const board = (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx('z-cells', wrapped ? undefined : className)}
      data-look={look}
      data-hex={hex || land ? true : undefined}
      data-map={land ? true : undefined}
      data-places={free ? true : undefined}
      data-drag={drags || undefined}
      data-steer={onSteer ? true : undefined}
      data-ground={backed || undefined}
      data-regions={regions ? true : undefined}
      data-walls={walled ? true : undefined}
      style={{
        ...vars({
          '--z-cols': plan ? Math.round(plan.width) : cols,
          '--z-aspect': aspect,
          '--z-cell-gap': `${space}px`,
          '--z-span': plan ? plan.width : undefined,
          aspectRatio: plan ? `${plan.width} / ${plan.height}` : undefined,
          maxWidth: `${widest}px`,
        }),
        ...(wrapped ? {} : style),
      }}
      onKeyDown={key}
      onBlur={onAim ? () => tell(-1) : undefined}
      onPointerOver={onAim ? (e) => e.pointerType === 'mouse' && tell(aimed(e)) : undefined}
      onPointerMove={onAim && land ? (e) => e.pointerType === 'mouse' && tell(aimed(e)) : undefined}
      onPointerLeave={onAim ? () => tell(-1) : undefined}
      onPointerDown={
        onAim && !drags
          ? (e) => {
              pressed.current = e.button === 0 ? { el: e.target as Element, i: aimed(e) } : null;
            }
          : undefined
      }
      onPointerUp={
        onAim && !drags
          ? (e) => {
              // A preview may redraw what was pressed, and then no click follows.
              const p = pressed.current;
              pressed.current = null;
              if (!p || p.el.isConnected || p.i < 0 || cells[p.i]?.disabled) return;
              if (aimed(e) === p.i) onCell?.(p.i);
            }
          : undefined
      }
      onClick={
        plan && onCell && !drags
          ? (e) => {
              if (e.detail === 0) return;
              const i = aimed(e);
              if (i >= 0 && !cells[i].disabled) onCell(i);
            }
          : undefined
      }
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
    const { hits, held: next } = pickCell(moves, from, i);
    if (hits.length) {
      clear();
      if (hits.length > 1 && choose) choose(hits);
      else onMove(hits[0]);
    } else setHeld(next === null ? null : { from: next, seq });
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
      {children ?? count ?? (marked && seat !== undefined ? <Emblem seat={seat} /> : null)}
    </span>
  );
}
