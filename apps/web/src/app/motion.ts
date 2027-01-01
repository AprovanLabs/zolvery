// Short movements of app layers. Timing and easing are tokens in `app.css`,
// where an element says how it arrives with `animation: var(--appear)` and the
// `--away-*` properties. `leave()` plays the same movement backward.
import { useLayoutEffect, useRef } from 'react';

/** Whether the person prefers reduced motion. */
export const still = () =>
  typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Copies of the page's styles, for the sealed layer that leaving elements fade in. */
let copied: { key: string; sheet: CSSStyleSheet } | null = null;
function styles(): CSSStyleSheet {
  const all = [...document.styleSheets].flatMap((s) => {
    try {
      return [s.cssRules];
    } catch {
      return [];
    }
  });
  const key = all.map((r) => r.length).join();
  if (copied?.key !== key) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(all.flatMap((r) => [...r].map((rule) => rule.cssText)).join('\n'));
    copied = { key, sheet };
  }
  return copied.sheet;
}

/** Gives a copy what cloning leaves behind: typed values, drawings, and scroll. */
function fill(from: Element, to: Element, later: (() => void)[]) {
  if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) {
    to.value = from.value;
    to.checked = from.checked;
  } else if (from instanceof HTMLTextAreaElement && to instanceof HTMLTextAreaElement)
    to.value = from.value;
  else if (from instanceof HTMLCanvasElement && to instanceof HTMLCanvasElement && from.width)
    to.getContext('2d')?.drawImage(from, 0, 0);
  const { scrollTop, scrollLeft } = from;
  if (scrollTop || scrollLeft)
    later.push(() => {
      to.scrollTop = scrollTop;
      to.scrollLeft = scrollLeft;
    });
  for (let i = 0; i < from.children.length; i++) fill(from.children[i], to.children[i], later);
}

/**
 * Lets a picture of `el` fade away where it stood, while `el` itself goes at
 * once. The picture takes no input and sits in a sealed layer, out of reach of
 * assistive technology and of anything that looks through the page.
 */
function leave(el: HTMLElement | null) {
  if (!el?.isConnected || still() || !('adoptedStyleSheets' in document)) return;
  if (!el.offsetWidth || !el.offsetHeight) return;
  const look = getComputedStyle(el);
  const width = Number.parseFloat(look.width) || el.offsetWidth;
  const height = Number.parseFloat(look.height) || el.offsetHeight;
  const box = el.getBoundingClientRect();
  const modal = el instanceof HTMLDialogElement && el.open;
  const parent = el.parentElement!;
  const around = parent.closest('dialog[open]');

  const copy = el.cloneNode(true) as HTMLElement;
  const later: (() => void)[] = [];
  fill(el, copy, later);
  for (const f of copy.querySelectorAll('iframe, video, audio, dialog')) f.remove();
  copy.setAttribute('data-leaving', '');
  Object.assign(copy.style, {
    position: 'fixed',
    inset: 'auto',
    left: `${box.left + (box.width - width) / 2}px`,
    top: `${box.top + (box.height - height) / 2}px`,
    width: `${width}px`,
    height: `${height}px`,
    minWidth: '0',
    minHeight: '0',
    maxWidth: 'none',
    maxHeight: 'none',
    margin: '0',
    transform: 'none',
    fontFamily: look.fontFamily,
    fontSize: look.fontSize,
    fontWeight: look.fontWeight,
    lineHeight: look.lineHeight,
    color: look.color,
    textAlign: look.textAlign,
  });
  // Closed partway in, it leaves from where it was.
  copy.style.setProperty('--left-from', look.opacity);

  const host = document.createElement('div');
  host.className = 'leaving';
  host.inert = true;
  if (look.zIndex !== 'auto') host.style.zIndex = look.zIndex;
  host.setAttribute('aria-hidden', 'true');
  const root = host.attachShadow({ mode: 'closed' });
  root.adoptedStyleSheets = [styles()];
  const before = modal ? new Set(document.querySelectorAll('dialog[open]')) : null;
  if (modal) {
    const shade = document.createElement('div');
    shade.className = 'leaving-shade';
    root.append(shade);
  }
  root.append(copy);

  // Once the page has changed. An element still there was only rehearsing.
  queueMicrotask(() => {
    if (el.isConnected) return;
    if (around && !around.isConnected) return;
    // A layer that takes its place at once needs no farewell.
    if (!modal && el.className && [...parent.children].some((c) => c.className === el.className))
      return;
    (around ?? document.body).append(host);
    if (modal && host.showPopover) {
      host.popover = 'manual';
      host.showPopover();
    }
    for (const f of later) f();
    // A dialog that takes this one's place keeps the page shaded.
    if (before)
      setTimeout(() => {
        for (const next of document.querySelectorAll('dialog[open]'))
          if (!before.has(next)) {
            next.setAttribute('data-shaded', '');
            root.querySelector('.leaving-shade')?.remove();
          }
      });
    const moving = copy.getAnimations();
    Promise.allSettled(moving.map((a) => a.finished)).then(() => host.remove());
  });
}

/** A ref that lets a layer fade out when it unmounts. */
export const leaves = (el: HTMLElement | null) => () => leave(el);

/** Like `leaves`, for a layer whose component reads its element too. */
export function useLeave<T extends HTMLElement>(on = true) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (on) leave(el);
    };
  }, [on]);
  return ref;
}

/** Safari shows `:active` on touch only where something listens for touches. */
export function feelPresses() {
  document.addEventListener('touchstart', () => {}, { passive: true });
}
