import { useEffect, useRef, useState } from 'react';
import { sound } from '../view/sound';
import { carry } from './motion';

export interface DragDrop {
  /** The value of the `data-grab` being dragged, or null. */
  held: string | null;
  /** The value of the `data-drop` under it, or null. */
  over: string | null;
}

export interface DragOptions {
  /** Whether a piece may land on a target. Every target takes every piece by default. */
  accepts?(piece: string, target: string): boolean;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The `[data-drop]` target inside `root` at or near a point. */
export function dropAt(root: ParentNode, x: number, y: number, ok?: (target: string) => boolean) {
  let hit: HTMLElement | null = null;
  let gap = 16;
  for (const t of root.querySelectorAll<HTMLElement>('[data-drop]')) {
    if (ok && !ok(t.dataset.drop!)) continue;
    const r = t.getBoundingClientRect();
    const g = Math.max(r.left - x, 0, x - r.right) + Math.max(r.top - y, 0, y - r.bottom);
    if (g < gap) [hit, gap] = [t, g];
  }
  return hit;
}

/**
 * Lets pieces be dragged onto targets inside `ref`, by mouse or finger. Mark
 * pieces `data-grab="id"` and targets `data-drop="id"`. The target under a
 * dragged piece gets `data-over`. A short press stays a click, so keep
 * `onClick` for tapping and keyboards. Arrow keys move focus between the
 * buttons inside.
 */
export function useDragDrop(
  ref: { current: HTMLElement | null },
  onDrop: ((piece: string, target: string) => void) | undefined,
  { accepts }: DragOptions = {},
): DragDrop {
  const [now, setNow] = useState<DragDrop>({ held: null, over: null });
  const latest = useRef({ onDrop, accepts });
  latest.current = { onDrop, accepts };
  const on = !!onDrop;

  useEffect(() => {
    const root = ref.current;
    if (!on || !root) return;
    const stop = new AbortController();
    const signal = stop.signal;
    let drag: {
      id: number;
      from: HTMLElement;
      piece: string;
      x: number;
      y: number;
      ghost: HTMLElement | null;
      over: HTMLElement | null;
    } | null = null;
    let dropped = false;

    const find = (piece: string, x: number, y: number) =>
      dropAt(root, x, y, (t) => latest.current.accepts?.(piece, t) ?? true);
    const lift = (from: HTMLElement) => {
      const r = from.getBoundingClientRect();
      const ghost = from.cloneNode(true) as HTMLElement;
      for (const el of [ghost, ...ghost.querySelectorAll('*')]) {
        for (const a of ['id', 'aria-label', 'role', 'data-grab', 'data-drop', 'data-place']) {
          el.removeAttribute(a);
        }
        el.removeAttribute('data-cell');
      }
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('data-ghost', '');
      ghost.tabIndex = -1;
      Object.assign(ghost.style, {
        position: 'fixed',
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        margin: '0',
        zIndex: '20',
        pointerEvents: 'none',
        boxSizing: 'border-box',
      });
      (from.parentElement ?? root).append(ghost);
      from.setAttribute('data-lifted', '');
      sound('tap', { at: from });
      return ghost;
    };
    const finish = () => {
      const d = drag;
      drag = null;
      if (!d?.ghost) return null;
      d.ghost.remove();
      d.from.removeAttribute('data-lifted');
      d.over?.removeAttribute('data-over');
      setNow({ held: null, over: null });
      return d;
    };

    root.setAttribute('data-drags', '');
    // A touch drag ends without a click, so the next press anywhere must count.
    addEventListener(
      'pointerdown',
      () => {
        dropped = false;
      },
      { signal, capture: true },
    );
    root.addEventListener(
      'pointerdown',
      (e) => {
        const from = (e.target as Element).closest<HTMLElement>('[data-grab]');
        if (!from || e.button !== 0 || drag) return;
        drag = {
          id: e.pointerId,
          from,
          piece: from.dataset.grab!,
          x: e.clientX,
          y: e.clientY,
          ghost: null,
          over: null,
        };
      },
      { signal },
    );
    addEventListener(
      'pointermove',
      (e) => {
        const d = drag;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        const fresh = !d.ghost;
        if (!d.ghost) {
          if (Math.hypot(dx, dy) < 8) return;
          d.ghost = lift(d.from);
        }
        d.ghost.style.translate = `${dx}px ${dy}px`;
        const over = find(d.piece, e.clientX, e.clientY);
        if (over === d.over && !fresh) return;
        d.over?.removeAttribute('data-over');
        over?.setAttribute('data-over', '');
        d.over = over;
        setNow({ held: d.piece, over: over?.dataset.drop ?? null });
      },
      { signal },
    );
    addEventListener(
      'pointerup',
      (e) => {
        if (drag?.id !== e.pointerId) return;
        const d = finish();
        if (!d) return;
        dropped = true;
        const to = find(d.piece, e.clientX, e.clientY);
        if (!to) return;
        carry(d.from.getBoundingClientRect(), e.clientX - d.x, e.clientY - d.y);
        latest.current.onDrop?.(d.piece, to.dataset.drop!);
      },
      { signal },
    );
    addEventListener('pointercancel', (e) => drag?.id === e.pointerId && finish(), { signal });
    // The click that ends a drag isn't a press.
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
    root.addEventListener(
      'touchmove',
      (e) => {
        if (drag && e.cancelable) e.preventDefault();
      },
      { signal, passive: false },
    );
    root.addEventListener(
      'keydown',
      (e) => {
        const way = ARROWS[e.key];
        const here = e.target as HTMLElement;
        if (!way || e.defaultPrevented || !here.matches('button')) return;
        const mid = (el: Element) => {
          const r = el.getBoundingClientRect();
          return [r.left + r.width / 2, r.top + r.height / 2];
        };
        const [x, y] = mid(here);
        let best: HTMLElement | null = null;
        let score = Infinity;
        for (const b of root.querySelectorAll<HTMLElement>('button:enabled')) {
          if (b === here) continue;
          const [bx, by] = mid(b);
          const along = (bx - x) * way[0] + (by - y) * way[1];
          const across = Math.abs((bx - x) * way[1]) + Math.abs((by - y) * way[0]);
          if (along < 8 || (way[0] && across > along)) continue;
          const s = along + across * 3;
          if (s < score) [best, score] = [b, s];
        }
        e.preventDefault();
        best?.focus();
      },
      { signal },
    );
    return () => {
      stop.abort();
      finish();
      root.removeAttribute('data-drags');
    };
  }, [on, ref]);
  return now;
}
