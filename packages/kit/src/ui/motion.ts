// Short card movements. They use `translate` and `scale`, which leave `transform` to styles.
import { useLayoutEffect, useRef } from 'react';

export const still = () =>
  typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.2, 0.8, 0.3, 1)';

export function animate(
  el: Element | null | undefined,
  frames: Keyframe[],
  ms: number,
  delay = 0,
  fill: FillMode = 'backwards',
) {
  if (!el || still() || !el.animate) return null;
  const a = el.animate(frames, { duration: ms, delay, easing: EASE, fill });
  a.id = 'z';
  return a;
}

export function settle(el: Element) {
  for (const a of el.getAnimations?.() ?? []) if (a.id === 'z') a.cancel();
}

/** Slides an element into place from an offset. */
export function slide(el: Element, dx: number, dy: number, ms = 240, delay = 0, fade = false) {
  const from: Keyframe = { translate: `${dx}px ${dy}px` };
  const to: Keyframe = { translate: '0 0' };
  if (fade) {
    from.opacity = 0;
    to.opacity = 1;
  }
  return animate(el, [from, to], ms, delay);
}

export const flip = (el: Element, delay = 0) =>
  animate(el, [{ scale: '0.05 1' }, { scale: '1 1' }], 220, delay);

export const shake = (el: Element) =>
  animate(
    el,
    [0, -5, 5, -3, 0].map((x) => ({ translate: `${x}px 0` })),
    260,
  );

// Where cards sat just before they left one place, so they can travel to the next.
const spots = new Map<string, { x: number; y: number; w: number; at: number }>();

export function leave(id: string, el: Element) {
  if (id.startsWith('??')) return;
  const r = el.getBoundingClientRect();
  spots.delete(id);
  spots.set(id, { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, at: Date.now() });
  if (spots.size > 80) spots.delete(spots.keys().next().value!);
}

/** Slides a card from where it just was. Answers whether it knew. */
export function travel(id: string, el: HTMLElement, ms = 260) {
  const was = spots.get(id);
  if (!was || Date.now() - was.at > 600) return false;
  spots.delete(id);
  const r = el.getBoundingClientRect();
  const dx = was.x - (r.left + r.width / 2);
  const dy = was.y - (r.top + r.height / 2);
  if (Math.abs(dx) + Math.abs(dy) < 2) return true;
  const k = r.width ? was.w / r.width : 1;
  el.setAttribute('data-flying', '');
  const a = animate(
    el,
    [
      { translate: `${dx}px ${dy}px`, scale: `${k}` },
      { translate: '0 0', scale: '1' },
    ],
    ms,
  );
  const land = () => el.removeAttribute('data-flying');
  if (a) a.finished.then(land, land);
  else land();
  return true;
}

/** Stable keys for cards, counting repeats of the same card. */
export function keysOf(cards: readonly (string | null)[]) {
  const seen = new Map<string, number>();
  return cards.map((c) => {
    const id = c ?? '??';
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return n ? `${id}#${n}` : id;
  });
}

type Spot = { x: number; y: number; i: number; down: boolean; el: HTMLElement };

export const dealIn = (el: HTMLElement, delay: number) => {
  slide(el, 0, -40, 260, delay, true);
};

/**
 * Moves the `[data-card]` elements of a container when they change. New cards
 * enter, moved cards glide, and a card turned face up flips.
 */
export function useCardMotion(
  ref: { current: HTMLElement | null },
  ids: readonly string[],
  layout: string,
  {
    enter = dealIn,
    deal = true,
    travels = true,
    gap = 45,
    round,
    off,
  }: {
    off?: boolean;
    round?: string | number;
    enter?: (el: HTMLElement, delay: number, order: number) => void;
    /** Whether cards present at the start enter too. */
    deal?: boolean;
    travels?: boolean;
    gap?: number;
  } = {},
) {
  const before = useRef<Map<string, Spot> | null>(null);
  const how = useRef(enter);
  how.current = enter;
  const signature = `${ids.join()}|${layout}|${round}`;
  const was = useRef(round);

  // The old elements are still on screen while this renders.
  if (before.current && travels && typeof document !== 'undefined') {
    for (const [id, s] of before.current)
      if (
        (!ids.includes(id) || was.current !== round) &&
        s.el.isConnected &&
        !s.el.hasAttribute('data-left')
      ) {
        leave(id, s.el);
        s.el.setAttribute('data-left', '');
      }
  }

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || off) return;
    const els = [...box.querySelectorAll<HTMLElement>('[data-card]')];
    const old = was.current === round ? before.current : null;
    const again = was.current !== round;
    was.current = round;
    const now = new Map<string, Spot>();
    const fresh: HTMLElement[] = [];
    for (const el of els) settle(el);
    els.forEach((el, i) => {
      const id = el.dataset.card!;
      const spot = { x: el.offsetLeft, y: el.offsetTop, i, down: id.startsWith('??'), el };
      now.set(id, spot);
      const was = old?.get(id);
      if (!was) fresh.push(el);
      else if (Math.abs(was.x - spot.x) + Math.abs(was.y - spot.y) > 1)
        slide(el, was.x - spot.x, was.y - spot.y, 220);
    });
    const turned = new Set<number>();
    if (old && old.size <= now.size)
      for (const [id, s] of old) if (s.down && !now.has(id)) turned.add(s.i);
    before.current = now;
    if (!old && !deal && !again) return;
    const step = Math.min(gap, Math.max(400, gap * 3) / Math.max(1, fresh.length));
    let k = 0;
    for (const el of fresh) {
      const id = el.dataset.card!;
      const spot = now.get(id)!;
      if (travels && !again && travel(id, el)) continue;
      if (!spot.down && turned.has(spot.i)) flip(el, k * step);
      else how.current(el, k * step, k);
      k++;
    }
  }, [signature]);
}
