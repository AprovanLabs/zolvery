// Scrolling the page for the player while its content is still arriving.
import { type RefObject, useEffect } from 'react';

/** Signs that the player is scrolling or using the page themselves. */
const HANDS = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

/** Longer than a request may take, so a change much later leaves the page alone. */
const PATIENCE = 15_000;

/**
 * Calls `stop` once: when the player takes over the page, after `ms`, or when
 * the returned function is called.
 */
export function untilTouched(stop: () => void, ms?: number) {
  const done = new AbortController();
  const end = () => {
    if (done.signal.aborted) return;
    done.abort();
    clearTimeout(timer);
    stop();
  };
  const timer = ms === undefined ? undefined : setTimeout(end, ms);
  for (const kind of HANDS)
    window.addEventListener(kind, end, { passive: true, signal: done.signal });
  return end;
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
