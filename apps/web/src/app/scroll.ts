// Scrolling the page for the player while its content is still arriving.
import { type RefObject, useEffect } from 'react';

/** Signs that the player is scrolling or using the page themselves. */
const HANDS = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

/** Longer than a request may take, so a change much later leaves the page alone. */
const PATIENCE = 15_000;

/**
 * Calls `stop` once: when the player takes over the page, after `ms`, or when
 * the returned function is called. `late` follows it when the time ran out.
 */
export function untilTouched(stop: () => void, ms?: number, late?: () => void) {
  const done = new AbortController();
  const end = () => {
    if (done.signal.aborted) return;
    done.abort();
    clearTimeout(timer);
    stop();
  };
  const timer =
    ms === undefined
      ? undefined
      : setTimeout(() => {
          end();
          late?.();
        }, ms);
  for (const kind of HANDS)
    window.addEventListener(kind, end, { passive: true, signal: done.signal });
  return end;
}

/**
 * Scrolls back to `y` once the page has loaded enough to reach it. Returns a
 * function that lets go. With `patient`, it doesn't try before the page is tall
 * enough: a native web view claims to reach `y` too early, then falls back to the top.
 */
export function restoreScroll(y: number, patient = false) {
  let frame = 0;
  const letGo = untilTouched(
    () => cancelAnimationFrame(frame),
    1500,
    patient ? () => window.scrollTo(0, y) : undefined,
  );
  const step = () => {
    if (!patient || document.documentElement.scrollHeight - window.innerHeight >= y - 2) {
      window.scrollTo(0, y);
      if (Math.abs(window.scrollY - y) <= 2) return letGo();
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return letGo;
}

/**
 * Scrolls `el` into view and keeps it there as content around it loads, until
 * the player takes over. Returns a function that lets go.
 */
export function holdInView(el: HTMLElement, block: ScrollLogicalPosition = 'center') {
  const show = () => el.scrollIntoView({ block });
  show();
  // Whatever grows above `el` also grows something that contains it.
  const sizes = new ResizeObserver(show);
  for (let at: Element | null = el; at; at = at.parentElement) sizes.observe(at);
  return untilTouched(() => sizes.disconnect(), PATIENCE);
}

/** Holds the element in `ref` in view while `on`. */
export function useHeldInView(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (on && ref.current) return holdInView(ref.current);
  }, [ref, on]);
}
