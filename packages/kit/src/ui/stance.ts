// Chooses which way a shot table lies and where its controls go.
import { type RefObject, useContext, useLayoutEffect, useRef, useState } from 'react';
import { MatchContext } from '../view/context';
import { portraitNow, roomNow, watchRoom } from '../view/room';

/** Sizes in pixels that `aim.css` repeats. */
export const BAR = 44;
export const GAP = 8;
export const ROW = 40;
/** Width of the column of controls beside a table, plain and with a game's own tools. */
export const COLUMN = 52;
export const WIDE_COLUMN = 76;
/** A table turns only when one side is this much longer than the other. */
const LONG = 1.2;
/** The shortest a table's long side is drawn, however little room there is. */
const LEAST = 260;
/** Below this height a wide table may move its controls aside. */
const SHORT = 340;
/** Room kept free, so a status line that wraps doesn't push the page. */
const SPARE = 6;
const SETTLE = 1000;

export interface Space {
  /** Pixels free for the table and its controls. */
  width: number;
  height: number;
  /** Whether the window is taller than wide. */
  portrait: boolean;
}

export interface Stance {
  turned: boolean;
  /** Whether the fine aim and spin stand beside the table. */
  beside: boolean;
  /** Size of the drawn table in pixels. */
  width: number;
  height: number;
}

export interface Shape {
  /** Size of the table in its own units, with `margin` around it. */
  w: number;
  h: number;
  margin: number;
  turn: 'auto' | boolean;
  /** Tallest the table may be drawn. */
  tall?: number;
  /** Width of the controls when they stand beside the table. */
  column: number;
  /** Height of the only controls, which go beneath or beside. Replaces a shot table's. */
  pad?: number;
}

/** Whether a table turns a quarter to lie along a portrait window. */
export function turns(w: number, h: number, portrait: boolean) {
  return portrait && w >= h * LONG;
}

/** The largest table that fits `space`. `beside` holds an earlier choice. */
export function stance(shape: Shape, space: Space, beside?: boolean): Stance {
  const turned = shape.turn === 'auto' ? turns(shape.w, shape.h, space.portrait) : shape.turn;
  const vw = (turned ? shape.h : shape.w) + 2 * shape.margin;
  const vh = (turned ? shape.w : shape.h) + 2 * shape.margin;
  const most = shape.tall ? shape.tall / vh : Infinity;
  const fit = (w: number, h: number) => Math.max(0, Math.min(w / vw, h / vh, most));
  if (shape.pad !== undefined) {
    const room = shape.pad ? shape.pad + GAP : 0;
    const below = fit(space.width, space.height - room);
    const by = fit(space.width - room, space.height);
    const aside = room > 0 && by > below * 1.05;
    const k = Math.min(
      (space.width - (aside ? room : 0)) / vw,
      Math.max(aside ? by : below, Math.min(most, LEAST / Math.max(vw, vh))),
    );
    return { turned, beside: aside, width: Math.floor(vw * k), height: Math.floor(vh * k) };
  }
  const under = fit(space.width - BAR - GAP, space.height - ROW - GAP);
  const side = fit(space.width - BAR - shape.column - 2 * GAP, space.height);
  // Controls stay beneath unless moving them aside makes the table clearly
  // larger. A table lying wide keeps them beneath except on short screens.
  const may = vh > vw || space.height < SHORT;
  const aside = beside ?? (may && side > under * 1.05);
  const across = (space.width - BAR - GAP - (aside ? shape.column + GAP : 0)) / vw;
  const k = Math.min(
    across,
    Math.max(aside ? side : under, Math.min(most, LEAST / Math.max(vw, vh))),
  );
  return { turned, beside: aside, width: Math.floor(vw * k), height: Math.floor(vh * k) };
}

/** Height the rest of the page takes around `el`, without gaps a growing board added. */
function around(el: HTMLElement) {
  let extra = 0;
  for (let up = el.parentElement; up; up = up.parentElement) {
    const held = up.style.rowGap;
    if (!held) continue;
    const kids = [...up.children].filter((c) => c.getClientRects().length).length;
    up.style.rowGap = '';
    const own = Number.parseFloat(getComputedStyle(up).rowGap) || 0;
    up.style.rowGap = held;
    extra += Math.max(0, Number.parseFloat(held) - own) * Math.max(0, kids - 1);
  }
  return document.body.getBoundingClientRect().height - el.getBoundingClientRect().height - extra;
}

/** Lays out the table inside `ref` to fit the space the host has. */
export function useStance(ref: RefObject<HTMLElement | null>, shape: Shape): Stance | null {
  const [now, setNow] = useState<Stance | null>(null);
  const over = useRef(false);
  over.current = !!useContext(MatchContext)?.result;
  const { w, h, margin, turn, tall, column, pad } = shape;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const form = { w, h, margin, turn, tall, column, pad };
    let key = '';
    let since = 0;
    let held: Stance | null = null;
    const read = () => {
      const width = el.clientWidth;
      if (!width) return;
      const room = roomNow();
      // Without word from the host, only the screen says how tall a phone is.
      const narrow = width < 560;
      const whole =
        room || (narrow ? Math.min(720, (globalThis.screen?.height || 900) - 150) : 680);
      const portrait = portraitNow() ?? (room ? room > width : narrow);
      const height = whole - around(el) - SPARE;
      const space = { width, height, portrait };
      const next = `${width}:${room}:${portrait}`;
      let s: Stance;
      if (next !== key || !held) {
        key = next;
        since = performance.now();
        s = stance(form, space);
      } else if (over.current) return;
      else if (performance.now() - since < SETTLE) s = stance(form, space);
      else {
        // During play the table holds still unless something else needs the room.
        s = stance(form, space, held.beside);
        if (s.height >= held.height - SPARE) return;
      }
      if (held && s.turned === held.turned && s.beside === held.beside && s.width === held.width)
        return;
      held = s;
      setNow(s);
    };
    read();
    const off = watchRoom(read);
    // A growing board resizes itself while observers run, so this one watches
    // only what lies inside the board and answers a frame later.
    let later = 0;
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(later);
      later = requestAnimationFrame(read);
    });
    for (const c of el.parentElement?.children ?? [el]) watch.observe(c);
    return () => {
      off();
      watch.disconnect();
      cancelAnimationFrame(later);
    };
  }, [ref, w, h, margin, turn, tall, column, pad]);
  return now;
}
