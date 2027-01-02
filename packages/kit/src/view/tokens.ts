// Design tokens for views that draw on a canvas.
import { contrastOn, watchPreferences } from './prefer';

/**
 * Reads design tokens as plain values for drawing on a canvas. Name them
 * without `--z-`, as in `readTokens(canvas, ['ink', 'accent']).ink`.
 */
export function readTokens<N extends string>(el: Element, names: readonly N[]): Record<N, string> {
  const css = getComputedStyle(el);
  const out = {} as Record<N, string>;
  for (const n of names) out[n] = css.getPropertyValue(`--z-${n}`).trim();
  return out;
}

/**
 * Calls `changed` when the player turns high contrast on or off. Read the
 * tokens again there and redraw. Returns a function that stops listening.
 * CSS can target `[data-contrast] .mine`.
 */
export function watchTokens(changed: () => void): () => void {
  let was = contrastOn();
  return watchPreferences(() => {
    if (contrastOn() === was) return;
    was = !was;
    changed();
  });
}
