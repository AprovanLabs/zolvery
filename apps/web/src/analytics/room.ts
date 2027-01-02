// Keeps the consent prompt clear of the controls a page is for.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Controls the prompt never covers. */
const KEY = [
  '.btn-primary',
  '.entry-new > .btn',
  '.entry .card > .btn',
  '.resume-list li',
  '.alerts-offer:not([data-held])',
  '.dock',
  '.table-dock',
  '.seek-pill',
  'input:not([type="checkbox"], [type="radio"])',
  'textarea',
].join(', ');

/** While any of these is open the prompt steps aside. */
const BUSY = '.toast, .table-toast, .pick-list, dialog[open]';
const TYPING =
  'input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, [contenteditable]';

const GAP = 10;

/**
 * How far to raise `box` so that it covers none of `controls`, or null when
 * that would take more than `most`. A `held` lift stays or gives way.
 */
export function liftFor(
  box: Box,
  controls: readonly Box[],
  most: number,
  held?: number,
): number | null {
  let lift = held ?? 0;
  for (;;) {
    const top = box.top - lift;
    const bottom = box.bottom - lift;
    const hit = controls.find(
      (c) =>
        c.left < box.right + GAP &&
        c.right > box.left - GAP &&
        c.top < bottom + GAP &&
        c.bottom > top - GAP,
    );
    if (!hit) return lift;
    if (held !== undefined) return null;
    // Always higher, whatever rounding does.
    lift = Math.max(lift + 1, Math.ceil(box.bottom - hit.top + GAP));
    if (lift > most) return null;
  }
}

/** Where `el` rests without any lift. */
function rest(el: HTMLElement): Box {
  const left = el.offsetLeft;
  const bottom = el.offsetTop + el.offsetHeight;
  return { left, bottom, right: left + el.offsetWidth, top: bottom - el.offsetHeight };
}

/** The lift that clears `el` now, or null when it should step aside. */
export function roomFor(el: HTMLElement, waits: boolean, held?: number): number | null {
  if (document.querySelector(BUSY)) return null;
  const focus = document.activeElement;
  if (focus && !el.contains(focus) && focus.matches(TYPING)) return null;
  if (waits && document.querySelector('.play:not([data-setup])')) return null;
  const controls: Element[] = [...document.querySelectorAll(KEY)];
  if (focus && focus !== document.body && focus.matches(':focus-visible')) controls.push(focus);
  const boxes = controls
    .filter((c) => !el.contains(c))
    .map((c) => c.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  const box = rest(el);
  return liftFor(box, boxes, Math.max(0, Math.min(140, box.top - innerHeight / 2)), held);
}

/** Calls `fn` whenever the page around the prompt may have moved. */
export function watchRoom(el: HTMLElement, fn: () => void) {
  let frame = 0;
  const soon = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        fn();
      });
  };
  const changes = new MutationObserver((all) => {
    if (all.some((m) => !el.contains(m.target))) soon();
  });
  changes.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'data-setup', 'class'],
  });
  const sizes = new ResizeObserver(soon);
  sizes.observe(document.body);
  sizes.observe(el);
  const events = ['scroll', 'resize', 'focusin', 'focusout', 'animationend'];
  for (const e of events) addEventListener(e, soon, { capture: true, passive: true });
  fn();
  return () => {
    cancelAnimationFrame(frame);
    changes.disconnect();
    sizes.disconnect();
    for (const e of events) removeEventListener(e, soon, { capture: true });
  };
}
