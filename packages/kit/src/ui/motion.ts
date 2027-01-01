// Short movements for cards, pieces, and dice. They use `translate`, `scale`,
// and `rotate`, which leave `transform` to styles.
import { useLayoutEffect, useRef } from 'react';
import { quicken } from '../view/prefer';
import { lag, materialAt, reopened, sound } from '../view/sound';

export const still = () =>
  typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.2, 0.8, 0.3, 1)';
export const GLIDE = 'cubic-bezier(0.4, 0.1, 0.2, 1)';
export const FALL = 'cubic-bezier(0.5, 0, 0.9, 0.6)';

export function animate(
  el: Element | null | undefined,
  frames: Keyframe[],
  ms: number,
  delay = 0,
  fill: FillMode = 'backwards',
  easing = EASE,
) {
  if (!el || still() || !el.animate) return null;
  const a = el.animate(frames, { duration: quicken(ms), delay: quicken(delay), easing, fill });
  a.id = 'z';
  return a;
}

let carried: { from: DOMRect; dx: number; dy: number; until: number } | null = null;

/** Notes that a piece was dragged `dx`, `dy` from `from`, so its next glide starts there. */
export const carry = (from: DOMRect, dx: number, dy: number) => {
  carried = { from, dx, dy, until: Date.now() + 400 };
};

/** Where a point inside a just-dropped piece was let go. */
export function carriedFrom<P extends { x: number; y: number }>(p: P): { x: number; y: number } {
  if (!carried || Date.now() > carried.until) return p;
  const { from, dx, dy } = carried;
  if (p.x < from.left || p.x > from.right || p.y < from.top || p.y > from.bottom) return p;
  carried = null;
  return { x: p.x + dx, y: p.y + dy };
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

/** Shakes something that refused. `quiet` leaves out the sound. */
export const shake = (el: Element, quiet = false) => {
  if (!quiet) sound('nope');
  return animate(
    el,
    [0, -5, 5, -3, 0].map((x) => ({ translate: `${x}px 0` })),
    260,
  );
};

/** A new piece settles into place. */
export const land = (el: Element | null | undefined, delay = 0) =>
  animate(
    el,
    [
      { scale: '0.6', opacity: 0 },
      { scale: '1.06', opacity: 1, offset: 0.65 },
      { scale: '1', opacity: 1 },
    ],
    240,
    delay,
  );

/** Draws the eye to something that changed. */
export const bump = (el: Element | null | undefined, delay = 0, by = 1.14) =>
  animate(
    el,
    [{ scale: '1' }, { scale: `${by}`, offset: 0.4 }, { scale: '1' }],
    280,
    delay,
    'none',
  );

/** Something new eases up into view. */
export const rise = (el: Element | null | undefined, delay = 0, by = 6) =>
  animate(
    el,
    [
      { translate: `0 ${by}px`, opacity: 0 },
      { translate: '0 0', opacity: 1 },
    ],
    240,
    delay,
  );

/** A taken piece shrinks away. It stays gone until removed. */
export const vanish = (el: Element, delay = 0) =>
  animate(
    el,
    [
      { scale: '1', opacity: 1 },
      { scale: '1.08', opacity: 1, offset: 0.25 },
      { scale: '0.3', opacity: 0 },
    ],
    220,
    delay,
    'both',
  );

/** A short hop that marks a win. */
export const cheer = (el: Element | null | undefined, delay = 0, by = 7) =>
  animate(
    el,
    [
      { translate: '0 0', scale: '1' },
      { translate: `0 ${-by}px`, scale: '1.08', offset: 0.4 },
      { translate: '0 0', scale: '1' },
    ],
    380,
    delay,
    'none',
  );

/** A ring spreads once from whoever just acted. */
export const pulse = (el: Element | null | undefined, delay = 0) =>
  animate(
    el,
    [
      {
        outlineStyle: 'solid',
        outlineWidth: '3px',
        outlineColor: 'rgb(22 22 22 / 0.5)',
        outlineOffset: '0px',
      },
      {
        outlineStyle: 'solid',
        outlineWidth: '3px',
        outlineColor: 'rgb(22 22 22 / 0)',
        outlineOffset: '8px',
      },
    ],
    700,
    delay,
    'none',
  );

// When the pieces now moving on a board will have landed.
let busyUntil = 0;
export const occupy = (ms: number) => {
  busyUntil = Date.now() + quicken(ms);
};
/**
 * Milliseconds left before moving pieces land, so what follows can wait.
 * Like every time given to `animate`, it is in the units players see.
 */
export const pending = () => Math.max(0, busyUntil - Date.now()) / quicken(1);

/** Runs `then` once an animation ends or is cancelled. */
export function after(a: Animation | null, then: () => void) {
  if (a) a.finished.then(then, then);
  else then();
}

/**
 * Calls `changed` with the previous value whenever `value` changes after
 * mounting. `wait` is how long pieces on a board will still be moving.
 * `hear` sounds the change, also when nothing moves.
 */
export function useChange<T>(
  value: T,
  changed: (was: T, wait: number) => void,
  hear?: (was: T, wait: number) => void,
) {
  const was = useRef(value);
  useLayoutEffect(() => {
    if (Object.is(was.current, value)) return;
    const old = was.current;
    was.current = value;
    // Boards further down the page start moving later in this same commit.
    if (hear) queueMicrotask(() => hear(old, lag(pending())));
    if (!still()) queueMicrotask(() => changed(old, pending()));
  }, [value]);
}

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
  after(a, land);
  return true;
}

/** Like `travel`, accepting any copy of the same card. */
function travelCopy(id: string, el: HTMLElement) {
  if (travel(id, el)) return true;
  const kind = id.split('#')[0];
  for (const other of [...spots.keys()].reverse())
    if (other.split('#')[0] === kind && travel(other, el)) return true;
  return false;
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

/** What cards arriving sound like. Tiles of a harder material clack. */
function cardSounds(box: HTMLElement, laid: number[], turned: number[], dealt: number[]) {
  const material = materialAt(box);
  const hard = material && material !== 'paper';
  const one = (delay: number, force = 1) =>
    sound(hard ? 'place' : 'card', { at: box, delay: lag(delay), force });
  for (const d of laid) one(d);
  for (const d of turned) sound('flip', { material: material ?? 'paper', delay: lag(d) });
  if (dealt.length > 2 && !hard) sound('deal', { delay: lag(dealt[0]) });
  else
    dealt.slice(0, 4).forEach((d, k) => {
      one(Math.max(d, k * 80), dealt.length > 1 ? 0.8 : 1);
    });
}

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
    copies = false,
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
    /** Whether a card may travel from where another copy of it was. */
    copies?: boolean;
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
    const laid: number[] = [];
    const flips: number[] = [];
    const dealt: number[] = [];
    for (const el of fresh) {
      const id = el.dataset.card!;
      const spot = now.get(id)!;
      if (travels && !again && (copies ? travelCopy(id, el) : travel(id, el))) {
        laid.push(160);
        continue;
      }
      if (!spot.down && turned.has(spot.i)) {
        flip(el, k * step);
        flips.push(k * step);
      } else {
        how.current(el, k * step, k);
        dealt.push(k * step + 100);
      }
      k++;
    }
    if (fresh.length && (old || again || !reopened())) cardSounds(box, laid, flips, dealt);
  }, [signature]);
}

const PIPS = ['', '4', '08', '048', '0268', '02468', '023568'];
export const pipsOf = (value: number): string | undefined => PIPS[value];

/** Tumbles a die onto the table, flashing other faces on the way. */
export function tumble(die: HTMLElement, value: number, order = 0, delay = 0) {
  const dir = order % 2 ? 1 : -1;
  const ms = 420;
  const pyramid = die.hasAttribute('data-pyramid') || die.hasAttribute('data-stick');
  const spin = pyramid ? 50 : 110;
  const wait = delay + Math.min(order, 5) * 45;
  if (!reopened()) sound('roll', { delay: lag(delay) });
  const a = animate(
    die,
    [
      { translate: `${dir * 6}px -14px`, rotate: `${dir * spin}deg`, scale: '0.85', opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { translate: '0 1px', rotate: `${dir * -12}deg`, scale: '1.04', offset: 0.62 },
      { translate: '0 -3px', rotate: `${dir * 4}deg`, scale: '1', offset: 0.8 },
      { translate: '0 0', rotate: '0deg', scale: '1', opacity: 1 },
    ],
    ms,
    wait,
    'backwards',
    'ease-out',
  );
  if (!a) return () => {};
  const pips = [...die.querySelectorAll(':scope > i')];
  if (!pips.length && !pyramid) return () => a.cancel();
  const show = (v: number | null) => {
    if (pyramid) {
      if (v === null) die.removeAttribute('data-flash');
      else die.setAttribute('data-flash', v ? '1' : '0');
      return;
    }
    const on = PIPS[v ?? value] ?? '';
    pips.forEach((p, i) => {
      p.toggleAttribute('data-on', on.includes(String(i)));
    });
  };
  let n = order * 2 + value;
  const flash = () => show(pyramid ? n++ % 2 : ((n++ * 5) % 6) + 1);
  flash();
  const timers = [0.2, 0.4].map((t) => setTimeout(flash, quicken(wait + ms * t)));
  let over = false;
  const rest = () => {
    if (over) return;
    over = true;
    for (const t of timers) clearTimeout(t);
    show(null);
  };
  timers.push(setTimeout(rest, quicken(wait + ms * 0.6)));
  after(a, rest);
  return () => {
    rest();
    a.cancel();
  };
}
