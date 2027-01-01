import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  type BlockGate,
  type BlockLayout,
  type BlockMove,
  type BlockShape,
  blockSize,
  flipBlock,
  type GridBlock,
  turnBlock,
} from '../play/blocks';
import { cellOutline } from '../play/celloutline';
import { type Dir, type GridShape, ORTHO } from '../play/grid';
import { roomNow, watchRoom } from '../view/room';
import { reopened, sound, warm } from '../view/sound';
import { cx, vars } from './base';
import { nudge, type Pulled, pressTargets, puller } from './blockmoves';
import { type Cell, type Clues, Grid } from './grid';
import { useKeys } from './keys';
import { after, animate, GLIDE, occupy, settle, still } from './motion';
import { cue, type SoundCue } from './sound';
import { keyDir } from './steer';

/** How one block looks and is named. */
export interface BlockLook {
  /** What the block is, such as `Crate`. Defaults to `Block`. */
  label?: string;
  /** Any CSS color. Defaults to the game's accent. */
  color?: string;
  /** Colors the block to mark news. */
  tone?: 'good' | 'bad' | 'hold';
  /** Fades the block. */
  dim?: boolean;
  /** Text or a number in each cell, in the order of the shape's cells. */
  text?: readonly (string | number | null | undefined)[];
  /** Draws lines between the block's cells, as on a domino. */
  seams?: boolean;
  /** SVG drawn on the block, one unit per cell from the top left of its box. */
  art?: ReactNode;
  className?: string;
}

export interface BlockBoardProps {
  /** From `blockLayout`. */
  layout: BlockLayout;
  blocks: readonly GridBlock[];
  /** Hears each move. Without it the board only shows the blocks. */
  onMove?: (move: BlockMove) => void;
  look?: (block: number) => BlockLook | undefined;
  /**
   * Lets players turn blocks, with a button or the T key. `at` is where the
   * turned block rests, or -1 in the tray.
   */
  onTurn?: (block: number, shape: BlockShape, at: number) => void;
  /** Lets players flip blocks too, with a button or the F key, through `onTurn`. */
  flips?: boolean;
  /** The block picked up, when the game keeps track of it. */
  selected?: number | null;
  onSelect?: (block: number | null) => void;
  /** Shows a tray beneath the board for blocks that are off it. On by default when blocks lift. */
  tray?: boolean;
  /** Outlines a suggested move. */
  hint?: BlockMove | null;
  /** Adds to what a cell says or holds. A `color` tints the floor beneath the blocks. */
  cell?: (index: number) => Pick<Cell, 'label' | 'content' | 'note' | 'color'> | undefined;
  /** SVG drawn on the floor beneath the blocks, one unit per cell. */
  floor?: ReactNode;
  /** `open` leaves walled cells out of the board, for a board of any shape. */
  walls?: 'solid' | 'open';
  clues?: Clues;
  /** Largest cell width in pixels. Short screens get smaller cells. */
  maxCell?: number;
  /** What a move sounds like. `false` keeps the board quiet. */
  sound?: SoundCue | false;
  label?: string;
  className?: string;
  style?: CSSProperties;
}

const outlines = new Map<string, string>();
function outline(shape: BlockShape, inset = 0.07) {
  const key = `${inset}:${shape.join(';')}`;
  let d = outlines.get(key);
  if (d === undefined) {
    const [h, w] = blockSize(shape);
    const on = new Set(shape.map(([r, c]) => r * w + c));
    d = cellOutline(h, w, (i) => on.has(i), { round: 0.2, inner: 0.08, inset });
    if (outlines.size > 400) outlines.clear();
    outlines.set(key, d);
  }
  return d;
}

function seamsOf(shape: BlockShape) {
  const on = new Set(shape.map(([r, c]) => `${r},${c}`));
  let d = '';
  for (const [r, c] of shape) {
    if (on.has(`${r},${c + 1}`)) d += `M${c + 1} ${r + 0.2}V${r + 0.8}`;
    if (on.has(`${r + 1},${c}`)) d += `M${c + 0.2} ${r + 1}H${c + 0.8}`;
  }
  return d;
}

const TONES = { good: 'var(--z-good)', bad: 'var(--z-bad)', hold: 'var(--z-hold)' };

function Face({ shape, look = {} }: { shape: BlockShape; look?: BlockLook }) {
  const d = outline(shape);
  const fill = look.tone ? TONES[look.tone] : look.color;
  return (
    <g
      className={cx('z-block', look.className)}
      data-dim={look.dim || undefined}
      style={fill ? vars({ '--z-block': fill }) : undefined}
    >
      <path className="z-block-under" d={d} transform="translate(0 0.06)" />
      <g className="z-block-top">
        <path className="z-block-face" d={d} />
        {look.seams && <path className="z-block-seams" d={seamsOf(shape)} />}
        {look.text?.map((t, k) =>
          t == null || !shape[k] ? null : (
            <text key={k} className="z-block-text" x={shape[k][1] + 0.5} y={shape[k][0] + 0.52}>
              {t}
            </text>
          ),
        )}
        {look.art}
      </g>
    </g>
  );
}

/** One block drawn by itself, for a list of pieces or a legend. */
export function BlockPiece({
  shape,
  size = 28,
  ...look
}: BlockLook & {
  shape: BlockShape;
  /** Width of one cell in pixels. */
  size?: number;
}) {
  const [h, w] = blockSize(shape);
  return (
    <svg
      className="z-block-piece"
      viewBox={`0 0 ${w} ${h}`}
      width={w * size}
      height={h * size}
      role="img"
      aria-label={look.label}
      aria-hidden={look.label ? undefined : true}
    >
      <Face shape={shape} look={look} />
    </svg>
  );
}

const GRIPS = {
  across: 'z-block-cell z-block-across',
  down: 'z-block-cell z-block-down',
  straight: 'z-block-cell z-block-grab',
  around: 'z-block-cell z-block-grab',
  lift: 'z-block-cell z-block-grab',
  none: 'z-block-cell',
};

const WAYS = ['up', 'right', 'down', 'left'];
const wayOf = (d: Dir) => ORTHO.findIndex((o) => o[0] === d[0] && o[1] === d[1]);
const place = (x: number, y: number) => `translate(${x}px, ${y}px)`;

/** Room around a fenced board, in cells. */
const FENCE = 0.16;
const PORCH = 0.62;

/** The fence around a board, broken at each gate. */
function fencePath(g: GridShape, gates: readonly BlockGate[]) {
  const o = 0.07;
  const r = 0.16;
  // Each side runs clockwise: top, right, bottom, left.
  const sides = [
    { len: g.cols, at: (t: number) => `${t} ${-o}` },
    { len: g.rows, at: (t: number) => `${g.cols + o} ${t}` },
    { len: g.cols, at: (t: number) => `${g.cols - t} ${g.rows + o}` },
    { len: g.rows, at: (t: number) => `${-o} ${g.rows - t}` },
  ];
  const corners = [
    `${g.cols + o} ${-o}`,
    `${g.cols + o} ${g.rows + o}`,
    `${-o} ${g.rows + o}`,
    `${-o} ${-o}`,
  ];
  let d = `M${sides[0].at(r)}`;
  sides.forEach((s, k) => {
    const gaps = gates
      .filter((gate) => wayOf(gate.dir) === k)
      .map((gate) => {
        const from = k % 2 ? g.row(gate.cell) : g.col(gate.cell);
        const to = from + (gate.width ?? 1);
        return k < 2 ? [from, to] : [s.len - to, s.len - from];
      })
      .sort((a, b) => a[0] - b[0]);
    for (const [a, b] of gaps)
      d += `L${s.at(Math.max(a, r) + 0.04)}M${s.at(Math.min(b, s.len - r) - 0.04)}`;
    d += `L${s.at(s.len - r)}Q${corners[k]} ${sides[(k + 1) % 4].at(r)}`;
  });
  return d;
}

/** Where a gate's middle lies on the edge, and how far it is turned. */
function gateSpot(g: GridShape, gate: BlockGate) {
  const k = wayOf(gate.dir);
  const half = (gate.width ?? 1) / 2;
  const x = g.col(gate.cell);
  const y = g.row(gate.cell);
  const [mx, my] = [
    [x + half, 0],
    [g.cols, y + half],
    [x + half, g.rows],
    [0, y + half],
  ][k];
  return { half, transform: `translate(${mx} ${my}) rotate(${k * 90})` };
}

interface Drag {
  id: number;
  block: number;
  x: number;
  y: number;
  unit: number;
  /** Offset from the board's corner for a block taken from the tray. */
  ox: number;
  oy: number;
  pull: (dx: number, dy: number) => Pulled;
  now: Pulled | null;
  bumped: boolean;
}

const TOOL_KEYS = { turn: 'T', flip: 'F', off: 'Delete' };
const TOOL_ICONS = {
  turn: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  flip: 'M12 3v18M8 7 3 17h5zM16 7l5 10h-5z',
  off: 'M12 4v11M7 10l5 5 5-5M5 20h14',
};

/**
 * A board of blocks that cover several cells. Players drag a block, or press
 * it and then where it goes. With keys, Enter picks a block up and the arrows
 * slide it. Gates in the `layout` are drawn as openings in a fence.
 */
export function BlockBoard({
  layout,
  blocks: given,
  onMove,
  look,
  onTurn,
  flips,
  selected,
  onSelect,
  tray,
  hint,
  cell,
  floor,
  walls = 'solid',
  clues,
  maxCell = 72,
  sound: heard,
  label = 'Board',
  className,
  style,
}: BlockBoardProps) {
  const g = layout.grid;
  const root = useRef<HTMLDivElement>(null);
  const clip = `b${useId().replace(/\W/g, '')}`;
  const live = !!onMove;
  const tall = useSyncExternalStore(watchRoom, roomNow, () => 0);

  // A dropped block waits where it was let go until the game answers.
  const keyOf = (list: readonly GridBlock[]) =>
    list.map((b) => `${b.at}:${b.shape.join(';')}`).join('|');
  const key = keyOf(given);
  const [wait, setWait] = useState<{ key: string; move: BlockMove } | null>(null);
  const blocks = wait?.key === key ? layout.apply(given, wait.move) : given;
  useEffect(() => {
    if (!wait) return;
    if (wait.key !== key) {
      setWait(null);
      return;
    }
    const t = setTimeout(() => setWait(null), 700);
    return () => clearTimeout(t);
  }, [wait, key]);

  const [own, setOwn] = useState<number | null>(null);
  const [grab, setGrab] = useState(0);
  const chosen = selected === undefined ? own : selected;
  const held = live && chosen !== null && blocks[chosen] ? chosen : null;
  const choose = (i: number | null, k = 0) => {
    setOwn(i);
    setGrab(k);
    if (i !== chosen) onSelect?.(i);
  };

  const [aim, setAim] = useState<number | null>(null);
  const [pulled, setPulled] = useState<{ block: number; at: Pulled } | null>(null);
  const [leaving, setLeaving] = useState<
    { block: number; shape: BlockShape; x: number; y: number }[]
  >([]);

  const on = layout.taken(blocks);
  const lifts = (i: number) => layout.slideOf(blocks[i]) === 'lift';
  const movable = blocks.map((b) => live && layout.slideOf(b) !== 'none');
  const targets =
    held === null ? new Map<number, number>() : pressTargets(layout, blocks, held, grab);
  const nameOf = (i: number) => look?.(i)?.label ?? 'Block';

  // Where each block was last drawn, so the next glide starts there.
  const drawn = useRef<({ x: number; y: number } | null)[]>([]);
  const exits = useRef(new Map<number, { x: number; y: number }[]>());
  const before = useRef<readonly GridBlock[]>(blocks);
  const elOf = (i: number) => root.current?.querySelector<SVGGElement>(`[data-block="${i}"]`);
  const spot = (at: number) => ({ x: g.col(at), y: g.row(at) });

  const waiting = !!wait && wait.key === key;
  const send = (move: BlockMove) => {
    if (!onMove || waiting) return;
    setWait({ key, move });
    onMove(move);
  };

  const refuse = (i: number) => {
    if (heard !== false) sound('nope');
    const el = elOf(i)?.firstElementChild ?? root.current?.querySelector(`[data-slot="${i}"]`);
    const by = el?.closest('.z-backdrop') ? 0.08 : 5;
    animate(
      el,
      [0, -1, 1, -0.6, 0].map((k) => ({ translate: `${k * by}px 0` })),
      240,
    );
  };

  useEffect(() => {
    if (live && heard !== false) warm(['slide', 'place', 'glide', 'bump']);
  }, [live, heard]);

  const shownKey = keyOf(blocks);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = blocks;
    const moved = blocks.flatMap((b, i) => (was[i] && was[i].at !== b.at ? [i] : []));
    const gone: typeof leaving = [];
    let longest = 0;
    blocks.forEach((b, i) => {
      const from = drawn.current[i];
      const old = was[i];
      drawn.current[i] = b.at < 0 ? null : spot(b.at);
      if (!old || old.at === b.at) return;
      const how = layout.slideOf(b);
      if (b.at < 0) {
        const way = how === 'lift' || !from ? null : layout.wayOut(was, i);
        if (!way || still()) return;
        const end = spot(way.path[way.path.length - 1]);
        const [h, w] = blockSize(b.shape);
        const d = way.gate.dir;
        const far = (d[0] ? h : w) + PORCH;
        gone.push({ block: i, shape: b.shape, x: end.x + d[1] * far, y: end.y + d[0] * far });
        exits.current.set(i, [from!, ...way.path.slice(1).map(spot)]);
        return;
      }
      const el = elOf(i);
      if (!el) return;
      settle(el);
      const to = spot(b.at);
      if (!from) {
        animate(el, [{ opacity: 0 }, { opacity: 1 }], 180);
        return;
      }
      const route =
        how === 'around' && from.x === g.col(old.at) && from.y === g.row(old.at)
          ? (layout.path(was, i, b.at) ?? [old.at, b.at]).map(spot)
          : [from, to];
      let far = 0;
      for (let k = 1; k < route.length; k++)
        far += Math.abs(route[k].x - route[k - 1].x) + Math.abs(route[k].y - route[k - 1].y);
      if (far < 0.02) return;
      const ms = Math.min(420, 110 + far * 45);
      longest = Math.max(longest, ms);
      animate(
        el,
        route.map((p) => ({ transform: place(p.x, p.y) })),
        ms,
        0,
        'backwards',
        route.length > 2 ? 'linear' : GLIDE,
      );
    });
    if (gone.length) {
      longest = Math.max(longest, 420);
      setLeaving((l) => [...l.filter((x) => !gone.some((y) => y.block === x.block)), ...gone]);
    } else if (moved.length)
      setLeaving((l) => (l.length ? l.filter((x) => blocks[x.block]?.at < 0) : l));
    if (longest && !still()) occupy(longest);
    if (!moved.length || heard === false || reopened()) return;
    if (heard) return cue(heard);
    const i = moved[0];
    if (moved.length > 1) sound('sweep', { force: 0.5 });
    else if (lifts(i)) sound(blocks[i].at < 0 ? 'take' : 'place', { at: root.current });
    else if (blocks[i].at < 0) sound('glide');
    else sound('slide', { force: 0.6 });
  }, [shownKey]);

  useLayoutEffect(() => {
    for (const l of leaving) {
      const route = exits.current.get(l.block);
      if (!route) continue;
      exits.current.delete(l.block);
      const el = root.current?.querySelector(`[data-leaving="${l.block}"]`);
      const frames = [...route, l].map((p, k, all) => ({
        transform: place(p.x, p.y),
        opacity: k === all.length - 1 ? 0 : 1,
      }));
      after(animate(el, frames, 420, 0, 'both', 'cubic-bezier(0.4, 0, 0.6, 1)'), () =>
        setLeaving((all) => all.filter((x) => x !== l)),
      );
    }
  }, [leaving]);

  // Keyboard focus stays on the block it slides.
  const follow = useRef(false);
  useLayoutEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    if (held === null || blocks[held].at < 0) return;
    const c = layout.cells(blocks[held].shape, blocks[held].at)?.[grab];
    root.current?.querySelector<HTMLElement>(`[data-cell="${c}"]`)?.focus({ preventScroll: true });
  }, [shownKey]);

  const press = (c: number) => {
    const to = targets.get(c);
    if (held !== null && to !== undefined) {
      choose(null);
      setAim(null);
      send([held, to]);
      return;
    }
    const i = on[c];
    if (i < 0 || !movable[i] || i === held) return choose(null);
    if (!layout.moves(blocks, i).length && !(onTurn && lifts(i))) return refuse(i);
    choose(i, layout.cells(blocks[i].shape, blocks[i].at)!.indexOf(c));
  };

  const turn = (i: number, how: 'turn' | 'flip') => {
    if (!onTurn) return;
    const b = blocks[i];
    const shape = how === 'turn' ? turnBlock(b.shape) : flipBlock(b.shape);
    const at = b.at < 0 ? -1 : layout.turned(blocks, i, shape);
    if (b.at >= 0 && at < 0) return refuse(i);
    onTurn(i, shape, at);
    if (heard !== false) sound('flip');
  };
  const canLift =
    held !== null && blocks[held].at >= 0 && lifts(held) && layout.legal(blocks, [held, -1]);
  const takeOff = () => {
    if (!canLift) return;
    choose(null);
    send([held!, -1]);
  };

  const keyed = (k: string, inGrid: boolean): boolean => {
    if (held === null) return false;
    if (k === 'Escape') {
      choose(null);
      return true;
    }
    const low = k.toLowerCase();
    // R and Backspace belong to a puzzle's Start over and Undo.
    if (onTurn && low === 't') {
      turn(held, 'turn');
      return true;
    }
    if (onTurn && flips && low === 'f') {
      turn(held, 'flip');
      return true;
    }
    if (canLift && k === 'Delete') {
      takeOff();
      return true;
    }
    const d = keyDir(k);
    if (!d || lifts(held)) return false;
    const to = nudge(layout, blocks, held, d);
    if (to === null) refuse(held);
    else {
      follow.current = inGrid;
      if (to < 0) choose(null);
      send([held, to]);
    }
    return true;
  };
  useKeys(
    held === null
      ? undefined
      : (k, e) => {
          if ((e.target as Element | null)?.closest?.('[data-cell]')) return;
          return keyed(k, false);
        },
  );

  // Dragging.
  const latest = useRef({ blocks, on, movable, send, choose, held, heard, waiting });
  latest.current = { blocks, on, movable, send, choose, held, heard, waiting };
  useEffect(() => {
    const el = root.current;
    if (!live || !el) return;
    const stop = new AbortController();
    const signal = stop.signal;
    let drag: Drag | null = null;
    let dropped = false;

    addEventListener('pointerdown', () => (dropped = false), { signal, capture: true });
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || drag) return;
        const t = e.target as Element;
        const { blocks, on, movable } = latest.current;
        const back = el.querySelector('.z-backdrop');
        if (!back) return;
        const box = back.getBoundingClientRect();
        const unit = box.width / g.cols;
        const slot = t.closest('[data-slot]');
        const c = t.closest('[data-cell]');
        const i = slot
          ? Number(slot.getAttribute('data-slot'))
          : c
            ? on[Number(c.getAttribute('data-cell'))]
            : -1;
        if (i < 0 || !movable[i] || latest.current.waiting) return;
        let ox = 0;
        let oy = 0;
        if (slot) {
          slot.setPointerCapture?.(e.pointerId);
          const [h, w] = blockSize(blocks[i].shape);
          // A finger would hide the block, so it rides a little above.
          const up = e.pointerType === 'touch' ? h / 2 + 0.6 : 0;
          ox = (e.clientX - box.left) / unit - w / 2;
          oy = (e.clientY - box.top) / unit - h / 2 - up;
        }
        drag = {
          id: e.pointerId,
          block: i,
          x: e.clientX,
          y: e.clientY,
          unit,
          ox,
          oy,
          pull: puller(layout, blocks, i),
          now: null,
          bumped: false,
        };
      },
      { signal },
    );
    const track = (d: Drag, e: PointerEvent) => {
      const now = d.pull((e.clientX - d.x) / d.unit + d.ox, (e.clientY - d.y) / d.unit + d.oy);
      if (now.stuck && !d.bumped && latest.current.heard !== false) sound('bump', { force: 0.35 });
      d.bumped = now.stuck;
      d.now = now;
      return now;
    };
    addEventListener(
      'pointermove',
      (e) => {
        const d = drag;
        if (!d || d.id !== e.pointerId) return;
        if (!d.now) {
          if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
          const moving = elOf(d.block);
          if (moving) settle(moving);
          if (latest.current.held !== null) latest.current.choose(null);
        }
        setPulled({ block: d.block, at: track(d, e) });
      },
      { signal },
    );
    const end = (d: Drag, keep: boolean) => {
      drag = null;
      dropped = true;
      setPulled(null);
      const { blocks, send } = latest.current;
      const b = blocks[d.block];
      const now = d.now!;
      if (!b) return;
      if (keep && now.to !== b.at) {
        drawn.current[d.block] = { x: now.x, y: now.y };
        send([d.block, now.to]);
        return;
      }
      const back = elOf(d.block);
      if (b.at >= 0 && back)
        animate(
          back,
          [{ transform: place(now.x, now.y) }, { transform: place(g.col(b.at), g.row(b.at)) }],
          140,
        );
    };
    addEventListener(
      'pointerup',
      (e) => {
        const d = drag;
        if (!d || d.id !== e.pointerId) return;
        if (!d.now) {
          drag = null;
          return;
        }
        track(d, e);
        end(d, true);
      },
      { signal },
    );
    addEventListener(
      'pointercancel',
      (e) => {
        if (drag?.id !== e.pointerId) return;
        if (drag.now) end(drag, false);
        else drag = null;
      },
      { signal },
    );
    addEventListener(
      'click',
      (e) => {
        if (!dropped || e.detail === 0) return;
        dropped = false;
        e.stopPropagation();
        e.preventDefault();
      },
      { signal, capture: true },
    );
    // Chrome takes a quick drag for a fling and spends the next tap stopping it.
    el.addEventListener(
      'touchmove',
      (e) => {
        if (drag && e.cancelable) e.preventDefault();
      },
      { signal, passive: false },
    );
    return () => stop.abort();
  }, [live, layout, g]);

  const fenced = layout.gates.length > 0;
  const open = walls === 'open';
  const ground = useMemo(() => {
    let lines = '';
    for (const c of g.cells) {
      if (layout.walled(c)) continue;
      const x = g.col(c);
      const y = g.row(c);
      if (x < g.cols - 1 && !layout.walled(c + 1)) lines += `M${x + 1} ${y}v1`;
      if (y < g.rows - 1 && !layout.walled(c + g.cols)) lines += `M${x} ${y + 1}h1`;
    }
    const solid = g.cells.some((c) => layout.walled(c));
    return {
      lines,
      edge:
        open || fenced
          ? cellOutline(g.rows, g.cols, (c) => !open || !layout.walled(c), {
              round: open ? 0.16 : 0.1,
            })
          : '',
      walls:
        solid && !open
          ? cellOutline(g.rows, g.cols, layout.walled, { round: 0.14, inset: 0.06 })
          : '',
      fence: fenced ? fencePath(g, layout.gates) : '',
    };
  }, [g, layout, open, fenced]);

  const ghost = (i: number, at: number, kind: string) => (
    <path
      key={kind}
      className="z-block-ghost"
      data-kind={kind}
      d={outline(blocks[i].shape, 0.1)}
      transform={`translate(${g.col(at)} ${g.row(at)})`}
    />
  );

  let preview: ReactNode = null;
  if (pulled) {
    const b = blocks[pulled.block];
    if (b && lifts(pulled.block) && pulled.at.to >= 0)
      preview = ghost(pulled.block, pulled.at.to, 'aim');
  } else if (held !== null && aim !== null) {
    const to = targets.get(aim);
    if (to !== undefined && to >= 0) preview = ghost(held, to, 'aim');
  }
  const hinted = hint && blocks[hint[0]] ? hint : null;
  const hintWay = hinted && hinted[1] < 0 ? layout.wayOut(blocks, hinted[0]) : null;
  const openWay = held !== null ? layout.wayOut(blocks, held) : null;

  // A carried block passes over the others.
  const order = blocks.map((_, i) => i);
  if (pulled && blocks[pulled.block] && lifts(pulled.block))
    order.push(...order.splice(pulled.block, 1));

  const extra = g.cells.map((c) => cell?.(c));
  const free = fenced || open || blocks.some((b) => layout.slideOf(b) === 'lift');

  const layer = (
    <>
      {ground.edge && (
        <path className="z-block-floor" d={ground.edge} data-edged={open || undefined} />
      )}
      {extra.map((x, c) =>
        x?.color ? (
          <rect key={c} x={g.col(c)} y={g.row(c)} width={1} height={1} style={{ fill: x.color }} />
        ) : null,
      )}
      <path className="z-block-lines" d={ground.lines} />
      {ground.walls && <path className="z-block-wall" d={ground.walls} />}
      {floor}
      {fenced && (
        <>
          <clipPath id={clip}>
            <rect x={-PORCH} y={-PORCH} width={g.cols + PORCH * 2} height={g.rows + PORCH * 2} />
          </clipPath>
          <path className="z-block-fence" d={ground.fence} />
          {layout.gates.map((gate, k) => {
            const { half, transform } = gateSpot(g, gate);
            const ready = openWay?.gate === gate || hintWay?.gate === gate;
            return (
              <g
                key={k}
                className="z-block-gate"
                data-ready={ready || undefined}
                transform={transform}
              >
                <circle cx={-half + 0.02} cy={-0.07} r={0.1} />
                <circle cx={half - 0.02} cy={-0.07} r={0.1} />
                <path d="M-0.2 -0.24 0 -0.44 0.2 -0.24" />
              </g>
            );
          })}
        </>
      )}
      {hinted && hinted[1] >= 0 && ghost(hinted[0], hinted[1], 'hint')}
      {preview}
      <g clipPath={fenced ? `url(#${clip})` : undefined}>
        {leaving.map((l) => (
          <g key={`out${l.block}`} data-leaving={l.block} style={{ transform: place(l.x, l.y) }}>
            <Face shape={l.shape} look={look?.(l.block)} />
          </g>
        ))}
        {order.map((i) => {
          const b = blocks[i];
          const p = pulled?.block === i ? pulled.at : b.at < 0 ? null : spot(b.at);
          if (!p) return null;
          return (
            <g
              key={i}
              className="z-block-at"
              data-block={i}
              data-held={held === i || undefined}
              data-pulled={pulled?.block === i || undefined}
              data-hint={(hinted?.[0] === i && held !== i) || undefined}
              style={{ transform: place(p.x, p.y) }}
            >
              <g>
                {(held === i || hinted?.[0] === i) && (
                  <path className="z-block-halo" d={outline(b.shape)} />
                )}
                <Face shape={b.shape} look={look?.(i)} />
              </g>
            </g>
          );
        })}
      </g>
    </>
  );

  const wide = held !== null && (lifts(held) || layout.slideOf(blocks[held]) === 'around');
  const describe = (c: number): Cell => {
    const x = extra[c] ?? {};
    const where = g.name(c);
    if (open && layout.walled(c)) return { hidden: true };
    const i = on[c];
    const to = targets.get(c);
    const base = { content: x.content, note: x.note, piece: false as const };
    if (to !== undefined && held !== null) {
      const b = blocks[held];
      let says = `Move ${nameOf(held)} to ${where}`;
      if (to < 0) says = `Move ${nameOf(held)} out through the gate`;
      else if (!wide) {
        const dr = g.row(to) - g.row(b.at);
        const dc = g.col(to) - g.col(b.at);
        says = `Slide ${nameOf(held)} ${WAYS[wayOf([Math.sign(dr), Math.sign(dc)])]} ${Math.abs(dr) + Math.abs(dc)} to ${where}`;
      }
      return {
        ...base,
        label: says,
        mark: 'dot',
        className: wide ? 'z-block-cell z-block-any' : 'z-block-cell',
        selected: i === held || undefined,
      };
    }
    if (i >= 0) {
      const b = blocks[i];
      const k = layout.cells(b.shape, b.at)!.indexOf(c);
      const t = look?.(i)?.text?.[k];
      return {
        ...base,
        label: x.label ?? `${nameOf(i)}${t == null ? '' : ` ${t}`} at ${where}`,
        selected: i === held || undefined,
        disabled: !movable[i],
        className: movable[i] ? GRIPS[layout.slideOf(b)] : 'z-block-cell',
      };
    }
    return {
      ...base,
      label: x.label ?? (layout.walled(c) ? `Wall at ${where}` : where),
      disabled: true,
      className: 'z-block-cell',
    };
  };

  const slots = blocks.flatMap((b, i) => (layout.slideOf(b) === 'lift' ? [i] : []));
  const trayed = tray ?? slots.length > 0;
  const offs = trayed && layout.liftOff && slots.length > 0;
  const tools = live && (!!onTurn || offs);
  const span = Math.max(1, ...slots.map((i) => Math.max(...blockSize(blocks[i].shape))));
  const many = (tray ? blocks.length : slots.length) > 6;
  const unit = Math.max(12, Math.min(28, Math.floor((many ? 60 : 72) / span)));

  const room = ORTHO.map((_, k) =>
    !fenced ? 0 : layout.gates.some((gate) => wayOf(gate.dir) === k) ? PORCH : FENCE + 0.06,
  );
  // Keep the board centered when only one side has a gate.
  room[1] = room[3] = Math.max(room[1], room[3]);
  // Leave height for scores above and controls below.
  const spare = tall - 230 - (trayed ? 100 : 0) - (tools ? 56 : 0);
  const size = tall
    ? Math.min(
        maxCell,
        Math.max(36, Math.floor(Math.max(240, spare) / (g.rows + room[0] + room[2]))),
      )
    : maxCell;

  const board = (
    <Grid
      rows={g.rows}
      columns={g.cols}
      ground={layer}
      cell={describe}
      onCell={live ? press : undefined}
      onKey={live ? (k) => keyed(k, true) : undefined}
      onAim={live ? setAim : undefined}
      clues={clues}
      maxCell={size}
      motion={false}
      label={label}
      className="z-block-grid"
      style={fenced ? { maxWidth: 'none' } : undefined}
    />
  );

  const tool = (name: keyof typeof TOOL_ICONS, text: string, off: boolean, act: () => void) => (
    <button
      type="button"
      className="z-tool"
      data-weight="edit"
      aria-keyshortcuts={TOOL_KEYS[name]}
      disabled={off}
      onClick={act}
    >
      <svg className="z-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d={TOOL_ICONS[name]} />
      </svg>
      <span>{text}</span>
    </button>
  );

  return (
    <div
      ref={root}
      className={cx('z-blockboard', className)}
      data-live={live || undefined}
      data-free={free || undefined}
      data-fenced={fenced || undefined}
      data-pulling={pulled ? true : undefined}
      style={style}
    >
      {fenced ? (
        <div
          className="z-block-yard z-grow"
          style={vars({
            '--z-yard-w': g.cols + room[1] + room[3],
            '--z-yard-max': `${(g.cols + room[1] + room[3]) * size}px`,
            '--z-yard-t': room[0],
            '--z-yard-x': room[1],
            '--z-yard-b': room[2],
          })}
        >
          <div>{board}</div>
        </div>
      ) : (
        board
      )}
      {trayed && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
        <div className="z-block-tray" role="group" aria-label="Pieces left">
          {(tray ? blocks.map((_, i) => i) : slots).map((i) => {
            const b = blocks[i];
            const l = look?.(i) ?? {};
            const [h, w] = blockSize(b.shape);
            // A slot keeps its size while its block turns.
            const side = Math.max(h, w);
            return (
              <button
                key={i}
                type="button"
                className="z-block-slot"
                data-slot={b.at < 0 ? i : undefined}
                data-carried={pulled?.block === i || undefined}
                data-hint={(hinted?.[0] === i && b.at < 0) || undefined}
                aria-label={
                  b.at < 0
                    ? `${nameOf(i)}${l.text ? ` ${l.text.join(' ')}` : ''}`
                    : `${nameOf(i)}, placed`
                }
                aria-pressed={held === i}
                disabled={!movable[i] || b.at >= 0}
                style={{
                  width: Math.max(40, (onTurn ? side : w) * unit + 10),
                  height: Math.max(40, (onTurn ? side : h) * unit + 10),
                }}
                onClick={() => choose(held === i ? null : i)}
              >
                {/* Kept while carried, since a touch ends with the element it began on. */}
                {b.at < 0 && <BlockPiece {...l} label={undefined} shape={b.shape} size={unit} />}
              </button>
            );
          })}
        </div>
      )}
      {tools && (
        <div className="z-block-tools">
          {onTurn && tool('turn', 'Turn', held === null, () => turn(held!, 'turn'))}
          {onTurn && flips && tool('flip', 'Flip', held === null, () => turn(held!, 'flip'))}
          {offs && tool('off', 'Take off', !canLift, takeOff)}
        </div>
      )}
    </div>
  );
}
