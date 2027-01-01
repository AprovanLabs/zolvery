// Shares the window between a game and the pill under it, so the pill never
// covers the game. The game gets the space above and scrolls inside it when
// it is too tall. The strip keeps one height, except while the pill opens to
// hold choices that fit nowhere else.
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { still } from '../app/motion';

/** Smallest a game is drawn to fit above the resting pill. Taller games scroll. */
const FIT = 0.72;
/** Most an open pill shrinks a game further. Past that the game keeps its size and scrolls. */
const GIVE = 0.9;

/**
 * The scale that fits a game `tall` pixels high into the space above the pill.
 * `rest` is that space at rest and `now` is what the pill leaves at the moment.
 */
export function fitFor(tall: number, rest: number, now: number): number {
  if (tall <= 0 || rest <= 0) return 1;
  const whole = Math.min(1, rest / tall);
  if (whole < FIT) return 1;
  if (now >= rest) return whole;
  const need = now / tall;
  if (need >= whole) return whole;
  return need >= whole * GIVE ? need : whole;
}

/**
 * Where to scroll so a stretch from `top` to `bottom` shows in a view `view`
 * tall. Moves as little as it can, and favors `lead` when all can't fit.
 */
export function scrollFor(
  at: number,
  view: number,
  top: number,
  bottom: number,
  lead: [number, number] = [top, bottom],
  gap = 16,
): number {
  let [a, z] = [top - gap, bottom + gap];
  if (z - a > view) [a, z] = [lead[0] - gap, lead[1] + gap];
  if (z - a > view) return Math.max(0, a);
  if (a < at) return Math.max(0, a);
  if (z > at + view) return z - view;
  return at;
}

/** The scrolling space around a frame, when the window is shared. */
export const stageOf = (frame: Element) =>
  frame.closest<HTMLElement>('.play-stage:has(+ .voice-dock[data-split])');

/** Keeps a layer over a frame, following its place and scale. */
export function overlay(el: HTMLElement | null, f: HTMLIFrameElement | null) {
  if (!el || !f) return;
  const r = f.getBoundingClientRect();
  const o = el.getBoundingClientRect();
  const [x, y, k] = (el.dataset.at ?? '0,0,1').split(',').map(Number);
  const nx = x + r.left - o.left;
  const ny = y + r.top - o.top;
  // The frame may be drawn smaller to fit above the pill.
  const nk = f.offsetWidth ? r.width / f.offsetWidth : 1;
  if (Math.abs(nx - x) > 0.2 || Math.abs(ny - y) > 0.2 || Math.abs(nk - k) > 0.001) {
    el.dataset.at = `${nx},${ny},${nk}`;
    el.style.translate = `${nx}px ${ny}px`;
    el.style.scale = Math.abs(nk - 1) > 0.001 ? `${nk}` : '';
    el.style.setProperty('--k', `${nk}`);
  }
}

/** Brings targets, in pixels of the frame, into view. Returns the way back. */
export function reveal(frame: HTMLIFrameElement, boxes: { y: number; h: number }[]) {
  const stage = stageOf(frame);
  if (!stage || !boxes.length || stage.scrollHeight <= stage.clientHeight + 1) return () => {};
  const f = frame.getBoundingClientRect();
  const k = f.height / (frame.offsetHeight || 1);
  const from = stage.scrollTop;
  const base = f.top - stage.getBoundingClientRect().top + from;
  const span = (b: { y: number; h: number }): [number, number] => [
    base + b.y * k,
    base + (b.y + b.h) * k,
  ];
  const all = boxes.map(span);
  const to = scrollFor(
    from,
    stage.clientHeight,
    Math.min(...all.map((s) => s[0])),
    Math.max(...all.map((s) => s[1])),
    all[all.length - 1],
  );
  if (Math.abs(to - from) < 1) return () => {};
  const go = (top: number) => stage.scrollTo({ top, behavior: still() ? 'instant' : 'smooth' });
  go(to);
  let mine = true;
  const quit = new AbortController();
  for (const kind of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
    addEventListener(kind, () => (mine = false), { passive: true, signal: quit.signal });
  return () => {
    quit.abort();
    if (mine) go(from);
  };
}

const px = (v: string) => Number.parseFloat(v) || 0;

/** Height of everything in the stage besides the frame. */
function beside(stage: HTMLElement, frame: HTMLElement) {
  let n = 0;
  for (const c of stage.children) {
    if (c === frame) continue;
    const s = getComputedStyle(c);
    if (s.display === 'none' || s.position === 'absolute' || s.position === 'fixed') continue;
    n += (c as HTMLElement).offsetHeight + px(s.marginTop) + px(s.marginBottom);
  }
  return n;
}

/**
 * Lays out the dock under the game while `on`. `face` changes whenever the
 * pill's content does.
 */
export function useRoom(dock: RefObject<HTMLElement | null>, on: boolean, face: unknown) {
  const fit = useRef(() => {});

  useLayoutEffect(() => {
    const el = dock.current;
    const stage = el?.previousElementSibling as HTMLElement | null | undefined;
    const hold = el?.querySelector<HTMLElement>('.voice-hold');
    if (!on || !el || !hold || !stage?.classList.contains('play-stage')) return;
    let scaled: HTMLElement | null = null;
    let grown = false;
    let ease: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      clearTimeout(ease);
      if (!scaled) return;
      scaled.style.height = scaled.style.transition = '';
      const f = scaled.querySelector('iframe');
      if (f) f.style.transform = f.style.transformOrigin = f.style.transition = '';
      scaled = null;
    };
    const leave = () => {
      reset();
      el.removeAttribute('data-split');
      el.removeAttribute('data-room-keep');
      el.style.height = '';
    };

    const run = () => {
      // After a match the result and what follows it take the page back.
      if (stage.querySelector(':scope > .play-result')) {
        if (el.hasAttribute('data-split')) leave();
        return;
      }
      el.setAttribute('data-split', '');
      const s = getComputedStyle(el);
      const rest = px(s.minHeight);
      if (el.getAttribute('data-room-keep') !== `${rest}`)
        el.setAttribute('data-room-keep', `${rest}`);

      // Only an open pill takes more, measured at its settled size.
      const body = hold.querySelector<HTMLElement>('.voice-pill[data-open] > .voice-face');
      const form = hold.querySelector<HTMLElement>('form');
      const inside = body
        ? body.offsetHeight +
          (form ? form.offsetHeight + px(getComputedStyle(hold).rowGap) : 0) +
          px(s.getPropertyValue('--voice-gap')) +
          px(s.paddingBottom)
        : 0;
      const tall = Math.max(rest, Math.ceil(inside));
      if (el.style.height !== `${tall}px`) el.style.height = `${tall}px`;
      const moved = grown !== tall > rest;
      grown = tall > rest;

      const frame = stage.querySelector<HTMLElement>(':scope > .game-frame[data-ready]');
      const inner = frame?.querySelector('iframe');
      if (scaled && scaled !== frame) reset();
      if (!frame || !inner) return;
      const other = beside(stage, frame);
      const now = stage.clientHeight - other;
      const game = inner.offsetHeight;
      const k = fitFor(game, now + (el.offsetHeight - rest), now);
      if (moved && !still() && (scaled || k <= 0.999)) {
        if (!scaled) {
          frame.style.height = `${game}px`;
          inner.style.transform = 'scale(1)';
          frame.getBoundingClientRect();
        }
        frame.style.transition = 'height 280ms var(--ease)';
        inner.style.transition = 'transform 280ms var(--ease)';
        clearTimeout(ease);
        ease = setTimeout(() => {
          frame.style.transition = inner.style.transition = '';
          run();
        }, 320);
      }
      if (k > 0.999 && !inner.style.transition) return reset();
      scaled = frame;
      inner.style.transformOrigin = '50% 0';
      inner.style.transform = `scale(${k})`;
      frame.style.height = `${Math.floor(game * k)}px`;
    };
    fit.current = run;

    const sizes = new ResizeObserver(run);
    const watch = () => {
      sizes.disconnect();
      for (const c of [stage, hold, ...stage.children, ...stage.querySelectorAll('iframe')])
        sizes.observe(c);
      for (const c of hold.querySelectorAll('.voice-face, form')) sizes.observe(c);
      run();
    };
    const changes = new MutationObserver(watch);
    changes.observe(stage, { childList: true, subtree: false });
    changes.observe(hold, { childList: true, subtree: true });
    const ready = new MutationObserver(run);
    ready.observe(stage, { attributes: true, attributeFilter: ['data-ready'], subtree: true });
    addEventListener('resize', run);
    watch();
    return () => {
      fit.current = () => {};
      sizes.disconnect();
      changes.disconnect();
      ready.disconnect();
      removeEventListener('resize', run);
      leave();
    };
  }, [dock, on]);

  // Before paint, so the pill never shows over the game.
  useLayoutEffect(() => fit.current(), [face]);
}
