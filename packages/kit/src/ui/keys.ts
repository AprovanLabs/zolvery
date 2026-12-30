import { useEffect, useRef } from 'react';

/**
 * Hears keys pressed anywhere in the view. Text fields keep their keys, and
 * other controls keep Enter and Space. Return true when a key was handled.
 */
export function useKeys(onKey: ((key: string, e: KeyboardEvent) => boolean | void) | undefined) {
  const latest = useRef(onKey);
  latest.current = onKey;
  const on = !!onKey;
  useEffect(() => {
    if (!on) return;
    const listen = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, select, textarea, [contenteditable], dialog')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        if (e.repeat) return;
        const control = el?.closest?.('button, a, summary, [role="button"]');
        if (control?.matches(':focus-visible')) return;
      }
      if (latest.current?.(e.key, e) === true) e.preventDefault();
    };
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, [on]);
}

/**
 * Gives keyboard players their place back when `ready` turns to a new value
 * and focus was lost, as when the control they pressed went away. A hand of
 * cards comes first, then the primary button, then a board.
 */
export function useKeepFocus(ready: string | number | false | null | undefined) {
  const keyed = useRef(false);
  useEffect(() => {
    const on = new AbortController();
    const o = { signal: on.signal, capture: true };
    document.addEventListener('keydown', () => (keyed.current = true), o);
    document.addEventListener('pointerdown', () => (keyed.current = false), o);
    return () => on.abort();
  }, []);
  useEffect(() => {
    if (ready === false || ready === null || ready === undefined || ready === '') return;
    if (!keyed.current) return;
    const at = document.activeElement as HTMLButtonElement | null;
    if (at && at !== document.body && !at.disabled) return;
    const find = (q: string) => document.querySelector<HTMLElement>(q);
    (
      find('.z-hand button[tabindex="0"]:enabled') ??
      find('button[data-primary]:enabled') ??
      find('.z-cell[tabindex="0"]') ??
      find('button:enabled')
    )?.focus({ preventScroll: true });
  }, [ready]);
}

/** Whether the latest press came from a finger, which can't hover to preview. */
export function useTouch() {
  const touch = useRef(false);
  useEffect(() => {
    const on = new AbortController();
    const o = { signal: on.signal, capture: true };
    document.addEventListener('pointerdown', (e) => (touch.current = e.pointerType !== 'mouse'), o);
    document.addEventListener('keydown', () => (touch.current = false), o);
    return () => on.abort();
  }, []);
  return touch;
}
