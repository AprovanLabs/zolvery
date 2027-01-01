// Keeps parts of a view from shrinking and growing as turns pass.
import { type ReactNode, type RefObject, useContext, useLayoutEffect, useRef } from 'react';
import { MatchContext } from '../view/context';
import { cx, vars } from './base';

const px = (v: string) => Number.parseFloat(v) || 0;

/** Whether heights measured now belong to the same layout as before. */
const layoutOf = (el: HTMLElement) => {
  const board = el.closest<HTMLElement>('.z-board');
  const s = board?.style;
  return `${innerWidth}:${s?.getPropertyValue('--z-width')}:${s?.getPropertyValue('--z-grow')}`;
};

/** The height to keep, given the tallest so far and the natural height now. */
export function keepHeight(kept: number, natural: number, most = Number.POSITIVE_INFINITY) {
  return Math.max(kept, Math.min(natural, most));
}

/** The most empty room a part of a board holds by default. */
export const SLACK_HELD = 200;

/**
 * The height a part of a board keeps by default. A part that shrinks by more
 * than `slack` has moved on to another phase and takes its new size.
 */
export function holdHeight(kept: number, natural: number, slack = SLACK_HELD) {
  return kept - natural > slack ? natural : Math.max(kept, natural);
}

/** Elements held after a match ends, while its header still tells the last moves. */
const lingering = new Set<() => void>();

/** Lets go of every height held past the end of a match. */
export function releaseHeld() {
  for (const go of [...lingering]) go();
}

/** Every holder now running, so that a board can be measured without them. */
const holders = new Set<{ el: HTMLElement; free(): void; fit(): void }>();
let measuring = false;

/** Spare room a growing board lends out, which held heights leave out of account. */
export const lent = new WeakMap<HTMLElement, <T>(work: () => T) => T>();

/** Whether anything inside `root` holds its height. */
export const holding = (root: HTMLElement) => [...holders].some((h) => root.contains(h.el));

/** Holds every height inside `root` afresh. */
export function rehold(root: HTMLElement) {
  const inside = [...holders].filter((h) => root.contains(h.el));
  // Parts first, then the board around them.
  for (const h of inside) if (h.el !== root) h.fit();
  for (const h of inside) if (h.el === root) h.fit();
}

/** Runs `work` with every held height inside `root` let go for the moment. */
export function unheld<T>(root: HTMLElement, work: () => T): T {
  const inside = [...holders].filter((h) => root.contains(h.el));
  if (!inside.length) return work();
  for (const h of inside) h.free();
  measuring = true;
  try {
    return work();
  } finally {
    measuring = false;
    rehold(root);
  }
}

/** One inline style laid over what React drew. */
class Laid {
  private was = '';
  private put = '';
  constructor(
    readonly el: HTMLElement,
    readonly prop: string,
  ) {}
  get on() {
    return !!this.put;
  }
  set(value: string) {
    if (!this.put) this.was = this.el.style.getPropertyValue(this.prop);
    this.el.style.setProperty(this.prop, value);
    this.put = this.el.style.getPropertyValue(this.prop);
  }
  free() {
    if (!this.put) return;
    if (this.el.style.getPropertyValue(this.prop) === this.put) {
      if (this.was) this.el.style.setProperty(this.prop, this.was);
      else this.el.style.removeProperty(this.prop);
    }
    this.put = '';
  }
}

/** One element held at a least height. */
class Hold {
  private least: Laid;
  private align: Laid;
  constructor(
    readonly el: HTMLElement,
    private mark = 'data-steady',
  ) {
    this.least = new Laid(el, 'min-height');
    this.align = new Laid(el, 'align-content');
  }
  free() {
    if (!this.least.on) return;
    this.least.free();
    this.align.free();
    this.el.removeAttribute(this.mark);
  }
  hold(height: number, top = false) {
    const s = getComputedStyle(this.el);
    const edge =
      s.boxSizing === 'border-box'
        ? 0
        : px(s.paddingTop) + px(s.paddingBottom) + px(s.borderTopWidth) + px(s.borderBottomWidth);
    // Rows of a grid would otherwise stretch apart.
    if (top && s.display === 'grid' && s.alignContent === 'normal') this.align.set('start');
    this.least.set(`${height - edge}px`);
    this.el.setAttribute(this.mark, '');
  }
}

/** Whether a mutation is a player folding something open or shut. */
const folds = (m: MutationRecord) => m.type === 'attributes' && m.attributeName === 'aria-expanded';
/** What a player unfolds takes its room only for as long as it stays open. */
function track(opened: Set<Element>, el: Element) {
  if (el.getAttribute('aria-expanded') === 'true' || (el as HTMLDetailsElement).open)
    opened.add(el);
  else opened.delete(el);
}

/**
 * Holds an element at the tallest it has been in this match, so what lies
 * below stays put. `most` caps the height held outside a `Council`. Gives the space back when
 * the match ends, the screen changes, or a player folds something inside.
 * With `rows`, each row of a grid keeps its own height.
 */
export function useSteady(
  ref: RefObject<HTMLElement | null>,
  on = true,
  most?: number,
  rows = false,
) {
  const match = useContext(MatchContext);
  const live = on && !!match && !match.run;
  const over = !!match?.result;
  const ended = useRef(over);
  ended.current = over;
  const fit = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!live || !el || typeof ResizeObserver === 'undefined') return;
    // The place around it already holds its height.
    if (el.parentElement?.closest('.z-steady')) return;
    own.add(el);
    let kept = 0;
    let lines: number[] = [];
    const cap = el.closest('.z-council') ? undefined : most;
    let key = layoutOf(el);
    const hold = new Hold(el);
    let held = false;
    const opened = new Set<Element>();
    const free = () => {
      hold.free();
      if (!held) return;
      held = false;
      el.style.gridTemplateRows = '';
      el.removeAttribute('data-steady');
    };
    const stop = () => {
      lingering.delete(stop);
      kept = 0;
      lines = [];
      free();
    };
    const measure = () => {
      if (measuring) return;
      if (ended.current) {
        if (el.closest('.z-board')?.querySelector('.z-rolehead-text[data-ask]'))
          lingering.add(stop);
        else stop();
        return;
      }
      lingering.delete(stop);
      const now = layoutOf(el);
      if (now !== key) {
        key = now;
        kept = 0;
        lines = [];
      }
      free();
      for (const o of opened) if (!o.isConnected) opened.delete(o);
      if (opened.size) return;
      if (rows) {
        const at = getComputedStyle(el).gridTemplateRows.split(' ').map(px);
        lines = at.map((h, i) => keepHeight(lines[i] ?? 0, h));
        if (lines.some((h, i) => h > (at[i] ?? 0) + 1)) {
          el.style.gridTemplateRows = lines.map((h) => `minmax(${h}px, auto)`).join(' ');
          el.setAttribute('data-steady', '');
          held = true;
        }
        return;
      }
      const natural = el.offsetHeight;
      kept = keepHeight(kept, natural, cap);
      if (kept > natural + 1) hold.hold(kept);
    };
    const again = () => {
      kept = 0;
      lines = [];
      measure();
    };
    // Content that changes while the box is held leaves its size alone.
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    sizes.observe(el);
    const changes = new MutationObserver((list) => {
      for (const m of list) if (folds(m)) track(opened, m.target as Element);
      if (list.some(folds)) measure();
      else if (list.some((m) => m.target !== el || m.type === 'childList')) measure();
    });
    changes.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ['aria-expanded'],
    });
    el.addEventListener('toggle', again, true);
    el.addEventListener('z-unsteady', again);
    const holder = { el, free, fit: measure };
    holders.add(holder);
    fit.current = measure;
    measure();
    return () => {
      fit.current = null;
      own.delete(el);
      holders.delete(holder);
      lingering.delete(stop);
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      el.removeEventListener('toggle', again, true);
      el.removeEventListener('z-unsteady', again);
      free();
    };
  }, [ref, live, most, rows]);

  useLayoutEffect(() => fit.current?.());
}

/** Elements that hold their own height. */
const own = new WeakSet<Element>();

/** Parts that stay in place and size themselves. What lies between them is held. */
const FIXED =
  '.z-steady, .z-status, .z-heading, .z-seats, .z-stats, .z-bar, .z-roster, .z-rolehead, .z-controls, .z-cells, .z-coords, .z-clues, .z-grid, .z-edges, .z-hand, .z-keys, .z-letters, .z-map';
/** Parts that may come and go but would look wrong stretched. */
const RIGID =
  '.z-trick, .z-button, .z-tile, .z-card, .z-die, .z-badge, .z-tag, .z-choice, .z-field, .z-meter, button, input, select, textarea, canvas, img, details, hr, table';
/** Parts a board's own holding leaves entirely alone. */
const APART = '.z-council, .z-shots, .z-arena, .z-board';
/** Boards that swap whole screens. */
const SCREENS = '.z-party';
/** Kit parts that center what they hold. */
const CENTERED = '.z-table, .z-row, .z-piles, .z-dice, .z-cardfield';
/** Motion classes come and go on the same part. */
const PASSING = /^z-(appear|bump|shake|rise)$/;
const MOST_PARTS = 24;

const inFlow = (el: Element): el is HTMLElement => {
  if (!(el instanceof HTMLElement)) return false;
  const s = getComputedStyle(el);
  return s.display !== 'none' && s.position !== 'absolute' && s.position !== 'fixed';
};
const stacked = (el: HTMLElement) => {
  const s = getComputedStyle(el);
  if (s.display === 'block' || s.display === 'flow-root') return true;
  if (s.display === 'flex') return s.flexDirection === 'column' && s.flexWrap === 'nowrap';
  return s.display === 'grid' && s.gridTemplateColumns.split(' ').length === 1;
};
const fixed = (el: HTMLElement) => el.matches(FIXED);
const rigid = (el: HTMLElement) => own.has(el) || el.matches(RIGID);
const kindOf = (el: HTMLElement) =>
  `${el.tagName}.${[...el.classList].find((c) => !PASSING.test(c)) ?? ''}`;

/** The parts stacked in a board's column, looking through wrappers around a grid or a hand. */
function partsOf(el: HTMLElement, depth = 0): HTMLElement[] {
  if (!stacked(el)) return [];
  const kids = [...el.children].filter(inFlow).slice(0, MOST_PARTS);
  return kids.flatMap((k) => {
    if (depth > 1 || fixed(k) || rigid(k) || k.matches(CENTERED) || k.matches('.z-panel'))
      return [k];
    if (kids.length > 1 && !k.querySelector('.z-cells, .z-grow, .z-hand, .z-controls, .z-seats'))
      return [k];
    const inner = partsOf(k, depth + 1);
    return inner.length > 1 ? inner : [k];
  });
}

/** The top of an element in the page, untouched by transforms. */
function topOf(el: HTMLElement) {
  let y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null)
    y += e.offsetTop;
  return y;
}

/**
 * Holds the other parts of a board's column at the tallest they have been:
 * tables, panels, rows, and whatever a game draws itself. A part drawn anew
 * keeps what the one before it held, and the stretch between two fixed parts
 * keeps its length when something in it comes and goes.
 */
export function useSteadyBoard(ref: RefObject<HTMLElement | null>, on = true) {
  const match = useContext(MatchContext);
  const live = on && !!match && !match.run;
  const over = !!match?.result;
  const seq = match?.seq ?? 0;
  const now = useRef({ over, seq });
  now.current = { over, seq };
  const fit = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const board = ref.current;
    if (!live || !board || typeof ResizeObserver === 'undefined') return;
    if (board.parentElement?.closest('.z-board')) return;
    const kept = new Map<string, number>();
    let holds: { free(): void }[] = [];
    const forget = () => kept.clear();
    const opened = new Set<Element>();
    let key = layoutOf(board);
    const since = performance.now();
    const first = now.current.seq;
    const free = () => {
      for (const h of holds) h.free();
      holds = [];
    };
    const remember = (name: string, natural: number) => {
      const h = holdHeight(kept.get(name) ?? 0, natural);
      kept.set(name, h);
      return h;
    };
    const measure = () => {
      if (measuring) return;
      free();
      const without = lent.get(board);
      if (without) without(place);
      else place();
    };
    const place = () => {
      if (now.current.over || board.matches(SCREENS) || board.querySelector(APART)) {
        forget();
        return;
      }
      const at = layoutOf(board);
      // Fonts and first measurements settle before anything is remembered.
      const settling = now.current.seq === first && performance.now() - since < 1000;
      if (at !== key || settling || kept.size > 200) forget();
      key = at;
      const parts = partsOf(board);
      if (parts.length < 2) return;

      const seen = new Map<string, number>();
      const names = parts.map((el) => {
        const k = kindOf(el);
        const n = seen.get(k) ?? 0;
        seen.set(k, n + 1);
        return `${k}#${n}`;
      });
      const natural = parts.map((el) => el.offsetHeight);
      for (const el of opened) if (!el.isConnected) opened.delete(el);
      if (opened.size) return;

      let from = 0;
      for (let i = 0; i <= parts.length; i++) {
        if (i < parts.length && !fixed(parts[i])) continue;
        const before = parts[from - 1];
        const after = parts[i];
        const run = parts.slice(from, i);
        const runName = `${names[from - 1] ?? '^'}>${names[i] ?? '$'}`;
        const span = () => {
          const a = before ? topOf(before) + before.offsetHeight : topOf(board);
          const b = after ? topOf(after) : topOf(board) + board.offsetHeight;
          return b - a;
        };
        const start = span();
        const target = remember(runName, start);
        // Each part keeps its own height, as far as the stretch around it allows.
        let room = target - start;
        let last: Hold | null = null;
        let lastHeight = 0;
        run.forEach((el, j) => {
          last = null;
          if (rigid(el)) return;
          const h = natural[from + j];
          const want = remember(names[from + j], h);
          const extra = Math.max(0, Math.min(want - h, room));
          room -= extra;
          const hold = new Hold(el, 'data-kept');
          holds.push(hold);
          last = hold;
          lastHeight = h + extra;
          if (extra > 1) hold.hold(lastHeight, !el.matches(CENTERED));
        });
        const left = target - span();
        if (left > 1) {
          if (last) {
            (last as Hold).hold(lastHeight + left, !(last as Hold).el.matches(CENTERED));
          } else {
            const end = run[run.length - 1] ?? before;
            const [el, side] = after ? [after, 'margin-top'] : [end, 'margin-bottom'];
            const gap = new Laid(el, side);
            gap.set(`${px(getComputedStyle(el).getPropertyValue(side)) + left}px`);
            holds.push(gap);
          }
        }
        from = i + 1;
      }
    };
    const again = () => {
      forget();
      measure();
    };
    const fold = (el: Element) => {
      track(opened, el);
      measure();
    };
    const toggled = (e: Event) => fold(e.target as Element);
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    sizes.observe(board);
    const changes = new MutationObserver((list) => {
      const folded = list.filter(folds);
      for (const m of folded) fold(m.target as Element);
      if (!folded.length) measure();
    });
    changes.observe(board, {
      childList: true,
      subtree: true,
      attributeFilter: ['aria-expanded'],
    });
    board.addEventListener('toggle', toggled, true);
    board.addEventListener('z-unsteady', again);
    const holder = { el: board, free, fit: measure };
    holders.add(holder);
    fit.current = measure;
    measure();
    return () => {
      fit.current = null;
      holders.delete(holder);
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      board.removeEventListener('toggle', toggled, true);
      board.removeEventListener('z-unsteady', again);
      free();
    };
  }, [ref, live]);

  useLayoutEffect(() => fit.current?.());
}

/** Lets go of the height held around `el`, as when a player folds part of it away. */
export const unsteady = (el: Element | null) =>
  el?.dispatchEvent(new Event('z-unsteady', { bubbles: true }));

/**
 * A place for content that comes and goes between turns, such as the
 * controls of each phase. It keeps the height of the tallest content it has
 * held, so nothing around it moves. `height` reserves room from the start.
 */
export function Steady({
  height,
  className,
  children,
}: {
  /** Room to reserve before anything has filled it, in pixels or as a CSS length. */
  height?: number | string;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useSteady(ref);
  return (
    <div
      ref={ref}
      className={cx('z-steady', className)}
      data-room={height ? true : undefined}
      style={
        height
          ? vars({ '--z-steady': typeof height === 'number' ? `${height}px` : height })
          : undefined
      }
    >
      {children}
    </div>
  );
}
