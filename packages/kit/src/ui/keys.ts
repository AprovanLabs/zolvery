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
