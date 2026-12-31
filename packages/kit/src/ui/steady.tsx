// Keeps parts of a view from shrinking and growing as turns pass.
import { type ReactNode, type RefObject, useContext, useLayoutEffect, useRef } from 'react';
import { MatchContext } from '../view/context';
import { cx, vars } from './base';

const px = (v: string) => Number.parseFloat(v) || 0;

/** Whether heights measured now belong to the same layout as before. */
const layoutOf = (el: HTMLElement) => {
  const board = el.closest<HTMLElement>('.z-board');
  const s = board?.style;
  return `${innerWidth}:${s?.getPropertyValue('--z-width')}:${s?.getPropertyValue('--z-grow')}`;
};

/** The height to keep, given the tallest so far and the natural height now. */
export function keepHeight(kept: number, natural: number, most = Number.POSITIVE_INFINITY) {
  return Math.max(kept, Math.min(natural, most));
}

/** Elements held after a match ends, while its header still tells the last moves. */
const lingering = new Set<() => void>();

/** Lets go of every height held past the end of a match. */
export function releaseHeld() {
  for (const go of [...lingering]) go();
}

/**
 * Holds an element at the tallest it has been in this match, so what lies
 * below stays put. `most` caps the height held outside a `Council`. Gives the space back when
 * the match ends, the screen changes, or a player folds something inside.
 * With `rows`, each row of a grid keeps its own height.
 */
export function useSteady(
  ref: RefObject<HTMLElement | null>,
  on = true,
  most?: number,
  rows = false,
) {
  const match = useContext(MatchContext);
  const live = on && !!match && !match.run;
  const over = !!match?.result;
  const ended = useRef(over);
  ended.current = over;
  const fit = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!live || !el || typeof ResizeObserver === 'undefined') return;
    // The place around it already holds its height.
    if (el.parentElement?.closest('.z-steady')) return;
    let kept = 0;
    let lines: number[] = [];
    const cap = el.closest('.z-council') ? undefined : most;
    let key = layoutOf(el);
    let held = false;
    const was = el.style.minHeight;
    const free = () => {
      if (!held) return;
      held = false;
      el.style.minHeight = was;
      if (rows) el.style.gridTemplateRows = '';
      el.removeAttribute('data-steady');
    };
    const stop = () => {
      lingering.delete(stop);
      kept = 0;
      lines = [];
      free();
    };
    const measure = () => {
      if (ended.current) {
        if (el.closest('.z-board')?.querySelector('.z-rolehead-text[data-ask]'))
          lingering.add(stop);
        else stop();
        return;
      }
      lingering.delete(stop);
      const now = layoutOf(el);
      if (now !== key) {
        key = now;
        kept = 0;
        lines = [];
      }
      free();
      if (rows) {
        const at = getComputedStyle(el).gridTemplateRows.split(' ').map(px);
        lines = at.map((h, i) => keepHeight(lines[i] ?? 0, h));
        if (lines.some((h, i) => h > (at[i] ?? 0) + 1)) {
          el.style.gridTemplateRows = lines.map((h) => `minmax(${h}px, auto)`).join(' ');
          el.setAttribute('data-steady', '');
          held = true;
        }
        return;
      }
      const natural = el.offsetHeight;
      kept = keepHeight(kept, natural, cap);
      if (kept <= natural + 1) return;
      const s = getComputedStyle(el);
      const edge =
        s.boxSizing === 'border-box'
          ? 0
          : px(s.paddingTop) + px(s.paddingBottom) + px(s.borderTopWidth) + px(s.borderBottomWidth);
      el.style.minHeight = `${kept - edge}px`;
      el.setAttribute('data-steady', '');
      held = true;
    };
    const again = () => {
      kept = 0;
      lines = [];
      measure();
    };
    // Content that changes while the box is held leaves its size alone.
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    sizes.observe(el);
    const changes = new MutationObserver((list) => {
      if (list.some((m) => m.target !== el || m.type === 'childList')) measure();
    });
    changes.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener('toggle', again, true);
    el.addEventListener('z-unsteady', again);
    fit.current = measure;
    measure();
    return () => {
      fit.current = null;
      lingering.delete(stop);
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      el.removeEventListener('toggle', again, true);
      el.removeEventListener('z-unsteady', again);
      free();
    };
  }, [ref, live, most, rows]);

  useLayoutEffect(() => fit.current?.());
}

/** Lets go of the height held around `el`, as when a player folds part of it away. */
export const unsteady = (el: Element | null) =>
  el?.dispatchEvent(new Event('z-unsteady', { bubbles: true }));

/**
 * A place for content that comes and goes between turns, such as the
 * controls of each phase. It keeps the height of the tallest content it has
 * held, so nothing around it moves. `height` reserves room from the start.
 */
export function Steady({
  height,
  className,
  children,
}: {
  /** Room to reserve before anything has filled it, in pixels or as a CSS length. */
  height?: number | string;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useSteady(ref);
  return (
    <div
      ref={ref}
      className={cx('z-steady', className)}
      data-room={height ? true : undefined}
      style={
        height
          ? vars({ '--z-steady': typeof height === 'number' ? `${height}px` : height })
          : undefined
      }
    >
      {children}
    </div>
  );
}
