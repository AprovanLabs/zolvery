import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import type { EdgeGrid, EdgeNet } from '../play/edges';
import { lag, sound } from '../view/sound';
import { cx, seatColor, vars } from './base';
import { useShifts } from './board';
import { useFit } from './fit';
import type { Cell } from './grid';
import { animate, GLIDE } from './motion';

/** One line on an `EdgeBoard`. */
export interface Edge {
  /** Draws the line. A `seat` or `color` draws it too. */
  on?: boolean;
  /** Colors the line for this seat. */
  seat?: Seat;
  /** Any CSS color. */
  color?: string;
  /** Makes the line stand out as the latest move. */
  last?: boolean;
  /** Crosses the line out, for one ruled out. */
  crossed?: boolean;
  /** Marks the line as part of a suggested or chosen way. */
  hint?: boolean;
  /** Fades the line back. */
  dim?: boolean;
  /** Something small drawn upright at the middle of the line, such as a pip or a price. */
  content?: ReactNode;
  /** Defaults to a name such as `a5 top`. */
  label?: string;
  /** Can't be pressed, though arrow keys still reach it. */
  disabled?: boolean;
  hidden?: boolean;
  className?: string;
}

/** A cell between the lines of an `EdgeBoard`, or a point of an `edgeNet`. */
export type EdgeCell = Pick<Cell, 'content' | 'label' | 'tone' | 'seat' | 'color' | 'last' | 'won'>;

const MARGIN = 0.36;
const NET_MARGIN = 0.32;
const NODE = 0.38;

type Shape = EdgeGrid | EdgeNet;
const isNet = (g: Shape): g is EdgeNet => 'around' in g;
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

interface EdgePlan {
  width: number;
  height: number;
  x: number[];
  y: number[];
  order: number[];
  /** On a network: each edge's direction and length, and where points sit. */
  net?: { ux: number[]; uy: number[]; len: number[]; px: number[]; py: number[] };
}

const plans = new WeakMap<Shape, EdgePlan>();

function netPlan(g: EdgeNet): EdgePlan {
  const xs = g.at.map((p) => p[0]);
  const ys = g.at.map((p) => p[1]);
  const x0 = Math.min(...xs) - NET_MARGIN;
  const y0 = Math.min(...ys) - NET_MARGIN;
  const px = xs.map((v) => v - x0);
  const py = ys.map((v) => v - y0);
  const dx = g.edges.map((e) => px[g.beside(e)[1]] - px[g.beside(e)[0]]);
  const dy = g.edges.map((e) => py[g.beside(e)[1]] - py[g.beside(e)[0]]);
  const len = g.edges.map((e) => Math.hypot(dx[e], dy[e]) || 1);
  const x = g.edges.map((e) => px[g.beside(e)[0]] + dx[e] / 2);
  const y = g.edges.map((e) => py[g.beside(e)[0]] + dy[e] / 2);
  return {
    width: Math.max(...px) + NET_MARGIN,
    height: Math.max(...py) + NET_MARGIN,
    x,
    y,
    order: g.edges
      .slice()
      .sort((a, b) => Math.round(y[a] * 4) - Math.round(y[b] * 4) || x[a] - x[b]),
    net: { ux: dx.map((v, e) => v / len[e]), uy: dy.map((v, e) => v / len[e]), len, px, py },
  };
}

/** Where the middle of each edge sits, in cells. */
export function edgePlan(g: Shape): EdgePlan {
  let plan = plans.get(g);
  if (plan) return plan;
  if (isNet(g)) {
    plan = netPlan(g);
    plans.set(g, plan);
    return plan;
  }
  const x = g.edges.map((e) => MARGIN + g.edgeAt(e)[1] + (g.flat(e) ? 0.5 : 0));
  const y = g.edges.map((e) => MARGIN + g.edgeAt(e)[0] + (g.flat(e) ? 0 : 0.5));
  plan = {
    width: g.cols + 2 * MARGIN,
    height: g.rows + 2 * MARGIN,
    x,
    y,
    order: g.edges.slice().sort((a, b) => y[a] - y[b] || x[a] - x[b]),
  };
  plans.set(g, plan);
  return plan;
}

/**
 * The edge meant by a press at `(x, y)`. The nearest edge wins, unless it is
 * closed and an open one is nearly as close. -1 when none is near.
 */
export function edgeNear(
  g: Shape,
  x: number,
  y: number,
  shown: (e: number) => boolean,
  open: (e: number) => boolean,
) {
  const plan = edgePlan(g);
  let best = -1;
  let least = 0.75;
  for (const e of g.edges) {
    if (!shown(e)) continue;
    if (plan.net) {
      const { ux, uy, len } = plan.net;
      const rx = x - plan.x[e];
      const ry = y - plan.y[e];
      const half = len[e] / 2;
      const t = Math.max(-half, Math.min(half, rx * ux[e] + ry * uy[e]));
      const off = Math.hypot(rx - t * ux[e], ry - t * uy[e]);
      const d = off + (Math.abs(t) / half) * 0.12 + (open(e) ? 0 : 0.12);
      if (d < least) {
        least = d;
        best = e;
      }
      continue;
    }
    if (isNet(g)) continue;
    const dx = Math.abs(x - plan.x[e]);
    const dy = Math.abs(y - plan.y[e]);
    const along = g.flat(e) ? dx : dy;
    const off = g.flat(e) ? dy : dx;
    // Lean toward the middle of an edge, so corners don't decide.
    const d = Math.hypot(off, along * 0.6) + (open(e) ? 0 : 0.12);
    if (d < least) {
      least = d;
      best = e;
    }
  }
  return best;
}

/**
 * The edge an arrow key reaches from `e`, or -1. Keys along an edge follow its
 * line. Keys across it step to the next edge that runs the other way, so every
 * edge can be reached.
 */
export function edgeToward(
  g: Shape,
  e: number,
  [down, right]: readonly [number, number],
  ok: (j: number) => boolean,
) {
  const { x, y, net } = edgePlan(g);
  const follow = isNet(g)
    ? Math.abs(net!.ux[e] * right + net!.uy[e] * down) > 0.7
    : g.flat(e) === (right !== 0);
  let best = -1;
  let least = Infinity;
  for (const j of g.edges) {
    if (j === e || !ok(j)) continue;
    const along = (x[j] - x[e]) * right + (y[j] - y[e]) * down;
    const side = (x[j] - x[e]) * down + (y[j] - y[e]) * right;
    if (along < 0.1 || Math.abs(side) > along * (net ? 1.6 : 1)) continue;
    const cost = along + Math.abs(side) * (follow ? 1.5 : 0.5) + (side > 0 ? 0.01 : 0);
    if (cost < least) {
      least = cost;
      best = j;
    }
  }
  return best;
}

const isOn = (e: Edge) => e.on ?? (e.seat !== undefined || e.color !== undefined);
const pct = (n: number, of: number) => `${Math.round((n / of) * 100000) / 1000}%`;

/**
 * A board played on the lines between cells, for Dots and Boxes, mazes, and
 * loop puzzles, or on the lines of a network. `grid` comes from `edgeGrid`,
 * or from `edgeNet`, whose points `cell` describes. A press anywhere picks the
 * nearest line, and a finger may slide to adjust before letting go.
 */
export function EdgeBoard({
  grid: g,
  edge,
  cell,
  onEdge,
  onAim,
  aim,
  dots = true,
  guides = true,
  maxCell = 96,
  label = 'Board',
  className,
}: {
  grid: EdgeGrid | EdgeNet;
  /** Describes one line. `true` draws it. */
  edge: (index: number) => Edge | boolean;
  /** Describes the space between lines, or a point of an `edgeNet`. */
  cell?: (index: number) => EdgeCell | ReactNode;
  /** Omit for a read-only board. */
  onEdge?: (index: number) => void;
  /** Hears the line under the pointer or keyboard focus that can be pressed. */
  onAim?: (index: number | null) => void;
  /** Previews the line about to be drawn in this seat's color. */
  aim?: Seat | null;
  /** Marks the corners. */
  dots?: boolean;
  /** Shows faint lines where one can still be drawn. */
  guides?: boolean;
  /** Largest cell width in pixels. */
  maxCell?: number;
  label?: string;
  className?: string;
}) {
  const plan = edgePlan(g);
  const net = plan.net;
  const flat = (e: number) => isNet(g) || g.flat(e);
  const ref = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(-1);
  const [hover, setHover] = useState(-1);
  const [held, setHeld] = useState(-1);
  const touch = useRef<{ id: number; at: number } | null>(null);
  const touched = useRef(false);
  const told = useRef<number | null>(null);
  const widest = Math.round(plan.width * maxCell);
  useFit(ref, widest);

  const edges: Edge[] = g.edges.map((e) => {
    const x = edge(e);
    return typeof x === 'boolean' ? { on: x } : x;
  });
  const cells: EdgeCell[] = g.cells.map((i) => {
    const c = cell?.(i);
    return typeof c === 'object' && c !== null && !('$$typeof' in c) && !Array.isArray(c)
      ? (c as EdgeCell)
      : { content: c as ReactNode };
  });
  const shown = (e: number) => !edges[e].hidden;
  const open = (e: number) => !!onEdge && e >= 0 && shown(e) && !edges[e].disabled;

  useShifts(
    ref,
    (root) => Array.from(root.querySelectorAll<HTMLElement>(':scope > .z-edge-cell')),
    (_, i) => ({ won: cells[i]?.won }),
    { motion: 'place' },
  );

  // New lines grow from one end.
  const before = useRef<boolean[] | null>(null);
  useLayoutEffect(() => {
    const now = edges.map(isOn);
    const was = before.current;
    before.current = now;
    if (!was || was.length !== now.length || !ref.current) return;
    const fresh = g.edges.filter((e) => now[e] && !was[e]);
    if (fresh.length > 12) return;
    fresh.forEach((e, k) => {
      sound('place', { at: ref.current, force: 0.8, delay: lag(k * 80 + 80) });
      animate(
        ref.current!.querySelector(`[data-line="${e}"] > i`),
        [{ scale: flat(e) ? '0 1' : '1 0' }, { scale: '1 1' }],
        200,
        k * 40,
        'backwards',
        GLIDE,
      );
    });
  });

  const tell = (e: number) => {
    const now = open(e) ? e : null;
    if (told.current === now) return;
    told.current = now;
    onAim?.(now);
  };
  const point = (e: MouseEvent) => {
    const el = ref.current!;
    const box = el.getBoundingClientRect();
    const unit = el.clientWidth / plan.width;
    const x = (e.clientX - box.left - el.clientLeft) / unit;
    const y = (e.clientY - box.top - el.clientTop) / unit;
    return edgeNear(g, x, y, shown, open);
  };
  const indexOf = (t: EventTarget | null) => {
    const el = (t as Element | null)?.closest?.('[data-line]');
    return el ? Number(el.getAttribute('data-line')) : -1;
  };

  let stop = focus >= 0 && focus < g.edgeCount && shown(focus) ? focus : -1;
  if (stop < 0) stop = plan.order.find(open) ?? plan.order.find(shown) ?? -1;

  const key = (ev: KeyboardEvent) => {
    const i = indexOf(ev.target);
    const d = ARROWS[ev.key];
    if (i < 0 || !d || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    ev.preventDefault();
    const j = edgeToward(g, i, d, shown);
    if (j < 0) return;
    setFocus(j);
    ref.current?.querySelector<HTMLElement>(`[data-line="${j}"]`)?.focus();
  };

  // A finger previews the line and draws it on release.
  const drop = () => {
    touch.current = null;
    setHeld(-1);
    tell(-1);
  };
  const down = (ev: PointerEvent) => {
    touched.current = ev.pointerType !== 'mouse';
    if (!touched.current || !ev.isPrimary) return;
    const e = point(ev);
    touch.current = { id: ev.pointerId, at: e };
    setHeld(e);
    tell(e);
  };
  const slide = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse') {
      const e = point(ev);
      setHover(e);
      tell(e);
      return;
    }
    const t = touch.current;
    if (!t || t.id !== ev.pointerId) return;
    const e = point(ev);
    if (e === t.at) return;
    t.at = e;
    setHeld(e);
    tell(e);
  };
  const up = (ev: PointerEvent) => {
    const t = touch.current;
    if (!t || t.id !== ev.pointerId) return;
    const e = point(ev);
    drop();
    if (open(e)) onEdge!(e);
  };
  const click = (ev: MouseEvent) => {
    if (ev.detail === 0) {
      const e = indexOf(ev.target);
      if (open(e)) onEdge!(e);
      return;
    }
    // Fingers were handled on release.
    if (touched.current) return;
    const e = point(ev);
    if (open(e)) onEdge!(e);
  };

  const aimed = held >= 0 ? held : hover;
  const place = (x: number, y: number, w: number, h: number) => ({
    left: pct(x, plan.width),
    top: pct(y, plan.height),
    width: pct(w, plan.width),
    height: pct(h, plan.height),
  });

  let corners = '';
  if (dots && net) for (const i of g.cells) corners += `M${net.px[i]} ${net.py[i]}h0`;
  else if (dots && !isNet(g))
    for (let r = 0; r <= g.rows; r++)
      for (let c = 0; c <= g.cols; c++) corners += `M${MARGIN + c} ${MARGIN + r}h0`;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx(net ? 'z-edges z-grow' : 'z-edges', className)}
      data-net={net ? true : undefined}
      data-guides={guides || undefined}
      data-aim={open(aimed) || undefined}
      data-live={plan.order.some(open) || undefined}
      style={vars({
        '--z-span': plan.width,
        '--z-aim': aim == null ? undefined : seatColor(aim),
        aspectRatio: `${plan.width} / ${plan.height}`,
        maxWidth: `${widest}px`,
      })}
      onKeyDown={key}
      onBlur={() => tell(-1)}
      onPointerDown={onEdge && down}
      onPointerMove={onEdge && slide}
      onPointerUp={onEdge && up}
      onPointerCancel={onEdge && drop}
      onPointerLeave={
        onEdge &&
        ((ev) => {
          if (ev.pointerType !== 'mouse') return;
          setHover(-1);
          tell(-1);
        })
      }
      onClick={onEdge && click}
    >
      {cells.map((c, i) => {
        const fill = c.color ?? (c.seat === undefined ? undefined : seatColor(c.seat));
        return (
          <span
            key={`c${i}`}
            className="z-edge-cell"
            data-box={i}
            data-tone={c.tone}
            data-own={c.seat === undefined ? undefined : true}
            data-color={c.color === undefined ? undefined : true}
            data-last={c.last || undefined}
            style={{
              ...(isNet(g)
                ? place(net!.px[i] - NODE / 2, net!.py[i] - NODE / 2, NODE, NODE)
                : place(MARGIN + g.col(i), MARGIN + g.row(i), 1, 1)),
              ...vars({ '--z-c-own': fill }),
            }}
            {...(c.label ? { role: 'img', 'aria-label': c.label } : {})}
          >
            {c.content}
          </span>
        );
      })}
      {plan.order.map((e) => {
        const x = edges[e];
        if (x.hidden) return null;
        const level = flat(e);
        const [w, h] = net ? [net.len[e] * 0.8, 0.4] : level ? [0.8, 0.5] : [0.5, 0.8];
        const turn = net ? Math.round((Math.atan2(net.uy[e], net.ux[e]) * 1800) / Math.PI) / 10 : 0;
        const ink = x.color ?? (x.seat === undefined ? undefined : seatColor(x.seat));
        const props = {
          className: cx('z-edge', x.className),
          'data-line': e,
          'data-way': level ? 'across' : 'down',
          'data-hint': x.hint || undefined,
          'data-dim': x.dim || undefined,
          'data-on': isOn(x) || undefined,
          'data-own': ink === undefined ? undefined : true,
          'data-last': x.last || undefined,
          'data-crossed': x.crossed || undefined,
          'data-aim': (e === aimed && open(e)) || undefined,
          'aria-label':
            x.label ??
            (isNet(g) ? `${g.beside(e)[0] + 1} to ${g.beside(e)[1] + 1}` : g.edgeName(e)),
          style: {
            ...place(plan.x[e] - w / 2, plan.y[e] - h / 2, w, h),
            ...(net ? { rotate: `${turn}deg` } : {}),
            ...vars({ '--z-ink-of': ink, '--z-turn': net ? `${-turn}deg` : undefined }),
          },
        };
        const inner = (
          <>
            <i />
            {x.content != null && <b>{x.content}</b>}
          </>
        );
        return onEdge ? (
          <button
            key={e}
            type="button"
            {...props}
            tabIndex={e === stop ? 0 : -1}
            aria-disabled={x.disabled || undefined}
            onFocus={(ev) => {
              setFocus(e);
              if (ev.currentTarget.matches(':focus-visible')) tell(e);
            }}
          >
            {inner}
          </button>
        ) : (
          <span key={e} {...props} role={x.label || isOn(x) ? 'img' : undefined}>
            {inner}
          </span>
        );
      })}
      {dots && (
        <svg
          className="z-edge-dots"
          viewBox={`0 0 ${plan.width} ${plan.height}`}
          aria-hidden="true"
        >
          <path d={corners} />
        </svg>
      )}
    </div>
  );
}
