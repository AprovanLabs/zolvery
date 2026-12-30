import { type RefObject, useLayoutEffect } from 'react';

/** The width an element leaves for its content. */
function room(el: HTMLElement) {
  const s = getComputedStyle(el);
  return el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
}

const fits = new WeakMap<HTMLElement, () => void>();
/** Grids whose width a growing board looks after. */
export const tended = new WeakSet<HTMLElement>();
/** Fits a grid again at the size it has now. */
export const refit = (el: HTMLElement) => fits.get(el)?.();

/**
 * A size container has no width of its own, so it collapses inside a wrapper
 * that shrinks to fit. This gives it one, and only when that widens it, so
 * layouts that already work stay as they are.
 */
export function useFit(ref: RefObject<HTMLElement | null>, natural: number) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const outer = (el.closest('.z-coords, .z-clues') as HTMLElement | null) ?? el;
    let seen = false;
    const fit = () => {
      el.style.removeProperty('contain-intrinsic-inline-size');
      seen = el.getClientRects().length > 0 && document.documentElement.clientWidth > 0;
      const before = el.offsetWidth;
      if (!seen || before >= natural - 8) return;
      el.style.setProperty('contain-intrinsic-inline-size', `${natural}px`);
      const after = el.offsetWidth;
      if (after < before + 24) {
        el.style.removeProperty('contain-intrinsic-inline-size');
        return;
      }
      // A wrapper without a limit would now run past the board.
      const host = (el.closest('.z-board') as HTMLElement | null) ?? document.body;
      const over = outer.offsetWidth - room(host);
      if (over > 0) {
        el.style.setProperty('contain-intrinsic-inline-size', `${Math.max(0, after - over)}px`);
      }
    };
    const resized = () => {
      if (!tended.has(el)) fit();
    };
    fits.set(el, fit);
    fit();
    addEventListener('resize', resized);
    // A hidden board gets its first layout later.
    const watch = new ResizeObserver(() => {
      if (!seen) fit();
    });
    watch.observe(el);
    return () => {
      removeEventListener('resize', resized);
      watch.disconnect();
      fits.delete(el);
      el.style.removeProperty('contain-intrinsic-inline-size');
    };
  }, [ref, natural]);
}
