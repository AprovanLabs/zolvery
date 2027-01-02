// Grows a board's play area and cards into the height the host has spare.
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { MatchContext } from '../view/context';
import { roomNow, watchRoom } from '../view/room';
import { refit, tended } from './fit';
import { CARDS, chooseGrowth, columnWidth, MOST, SLACK, scaled, share, WIDEST } from './grow';
import { RING_MOST } from './ring';
import { lent, rehold, unheld } from './steady';

/** How a hand is laid out at one growth. A `height` of 0 leaves it to the cards. */
export interface HandBox {
  w: number;
  least: number;
  height: number;
}
/** What a hand grows by. `narrower` is how much narrower the hand is ungrown. */
export interface HandGrowth {
  grow: number;
  narrower: number;
}
interface HandPart {
  el: HTMLElement;
  lay(width: number, g: number, narrower: number): HandBox;
  take(s: HandGrowth): void;
}

const NONE: HandGrowth = { grow: 1, narrower: 0 };
const px = (v: string) => Number.parseFloat(v) || 0;
const shown = (el: Element) => el.getClientRects().length > 0;
const tall = () => document.body.getBoundingClientRect().height;
const all = (root: Element, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
const SETTLE = 1000;
/** The most times a space is solved in a few seconds, so a restless view settles. */
const SOLVES = 12;
/** Room kept free, so a status line that wraps doesn't push the page. */
const SPARE = 8;

/** Inline styles laid over what React drew. */
class Over {
  private held = new Map<HTMLElement, Map<string, { was: string; put: string; lent?: string }>>();
  set(el: HTMLElement, prop: string, value: string) {
    let props = this.held.get(el);
    if (!props) {
      props = new Map();
      this.held.set(el, props);
    }
    const now = el.style.getPropertyValue(prop);
    const h = props.get(prop);
    el.style.setProperty(prop, value);
    const put = el.style.getPropertyValue(prop);
    props.set(prop, { was: h && h.put === now ? h.was : now, put });
  }
  /** Whether something else rewrote a style held here. */
  stale(above: Over) {
    for (const [el, props] of this.held)
      if (el.isConnected)
        for (const [p, h] of props)
          if (el.style.getPropertyValue(p) !== h.put && !above.held.get(el)?.has(p)) return true;
    return false;
  }
  /** Runs `work` with these styles lifted. */
  without<T>(work: () => T): T {
    const lifted: [HTMLElement, string, string][] = [];
    for (const [el, props] of this.held)
      for (const [p, h] of props) {
        if (el.style.getPropertyValue(p) !== h.put) continue;
        lifted.push([el, p, h.put]);
        if (h.was) el.style.setProperty(p, h.was);
        else el.style.removeProperty(p);
      }
    try {
      return work();
    } finally {
      for (const [el, p, put] of lifted) {
        const now = el.style.getPropertyValue(p);
        const h = this.held.get(el)?.get(p);
        // A height held underneath stays beneath what is lent, unless it is taller.
        if (h) h.was = now;
        if (h && p === 'min-height' && px(now) > px(h.lent ?? put)) {
          h.lent ??= put;
          h.put = now;
        } else if (h?.lent) h.put = h.lent;
        el.style.setProperty(p, h?.put ?? put);
      }
    }
  }
  clear() {
    for (const [el, props] of this.held)
      for (const [p, h] of props) {
        if (el.style.getPropertyValue(p) !== h.put) continue;
        if (h.was) el.style.setProperty(p, h.was);
        else el.style.removeProperty(p);
      }
    this.held.clear();
  }
}

/** The left edge of an element in the page, untouched by transforms. */
function leftOf(el: HTMLElement) {
  let x = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null)
    x += e.offsetLeft + (e === el ? 0 : e.clientLeft);
  return x;
}

const GRIDS = '.z-cells, .z-grow';
const HELD = '.z-hand, .z-trick, .z-bouts, .z-pile, .z-ghost, .z-ghosts';
/** Pieces sized by a CSS length, and the property that holds it. */
const PIECES: [string, string][] = [
  ['.z-trick, .z-pile', '--z-card-w'],
  ['.z-card[data-face]:not([data-small])', '--z-w'],
  ['.z-die', '--z-die'],
  ['.z-dice-empty', '--z-die-size'],
];
const WATCHED = `${GRIDS}, .z-table, ${PIECES.map(([s]) => s).join(', ')}`;
const SPILLS = `${GRIDS}, .z-coords, .z-clues, .z-trick, .z-pile, .z-dice-row, .z-die, .z-dice-empty, .z-card[data-face]`;

/** How far the content of a board runs past its sides. */
function spillOf(board: HTMLElement) {
  const edge = (el: HTMLElement) => {
    const s = getComputedStyle(el);
    const x = leftOf(el);
    return [x + px(s.paddingLeft), x + el.offsetWidth - px(s.paddingRight)];
  };
  const outer = edge(board);
  let most = 0;
  const check = (el: HTMLElement, box: number[]) => {
    if (!el.offsetWidth) return;
    const x = leftOf(el);
    most = Math.max(most, box[0] - x, x + el.offsetWidth - box[1]);
  };
  for (const c of board.children) if (c instanceof HTMLElement) check(c, outer);
  for (const el of all(board, SPILLS)) {
    const up = el.parentElement;
    if (!up || up.closest(`${HELD}, .z-cells, .z-coords, .z-clues`)) continue;
    const host = up.closest<HTMLElement>('.z-table, .z-panel');
    check(el, host ? edge(host) : outer);
  }
  return most;
}

/** The column whose gaps can loosen: the board, or the one wrapper inside it. */
function columnOf(board: HTMLElement): HTMLElement | null {
  let el = board;
  for (let i = 0; i < 3; i++) {
    const s = getComputedStyle(el);
    if (s.display !== 'flex' || s.flexDirection !== 'column') return null;
    const kids = [...el.children].filter(shown) as HTMLElement[];
    if (kids.length !== 1) return kids.length > 1 ? el : null;
    el = kids[0];
  }
  return null;
}

/** Empty width beside a grid inside the box that holds it. */
function freeBeside(el: HTMLElement, w: number) {
  const up = el.parentElement;
  if (!up) return 0;
  const s = getComputedStyle(up);
  const stacked = s.display === 'block' || (s.display === 'flex' && s.flexDirection === 'column');
  return stacked ? Math.max(0, up.clientWidth - px(s.paddingLeft) - px(s.paddingRight) - w) : 0;
}

const gridsIn = (board: HTMLElement) =>
  all(board, GRIDS).filter((el) => shown(el) && !el.parentElement?.closest(GRIDS));

class Growth {
  board: HTMLElement | null = null;
  hands = new Set<HandPart>();
  over = false;
  seats = 4;
  private grow = 1;
  private key = '';
  private since = 0;
  private seen = 0;
  private answered = false;
  private grids: HTMLElement[] = [];
  private known = new WeakSet<HTMLElement>();
  private base = 0;
  private sizes = new Over();
  private extras = new Over();
  private queued = false;
  private solves = 0;
  private burst = 0;
  private frame = 0;

  plain<T>(work: () => T) {
    return this.extras.without(work);
  }
  resized() {
    // Resizing inside a resize callback is an error, which WebKit reports as
    // a failure that stops the game.
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.fit();
    });
  }

  add(part: HandPart) {
    this.hands.add(part);
    this.later();
    return () => {
      this.hands.delete(part);
    };
  }
  later() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.fit();
    });
  }
  reset() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.release();
    this.grids = [];
    this.key = '';
    this.grow = 1;
  }
  private release() {
    this.extras.clear();
    this.sizes.clear();
    for (const g of this.grids) tended.delete(g);
  }

  /** Scales the length that sizes each piece not yet seen. */
  private pieces(board: HTMLElement) {
    const fresh: [HTMLElement, string][] = [];
    for (const [sel, prop] of PIECES)
      for (const el of all(board, sel)) {
        if (this.known.has(el)) continue;
        this.known.add(el);
        if (prop === '--z-w' && el.parentElement?.closest(HELD)) continue;
        fresh.push([el, prop]);
      }
    if (!fresh.length) return;
    // Read each length at two growths. One that changes, or whose growth the
    // game pins, already looks after itself.
    const names = ['--z-grow', '--z-grow-cards'];
    const was = names.map((n) => board.style.getPropertyValue(n));
    const at = (g: string) => {
      for (const n of names) board.style.setProperty(n, g);
      return fresh.map(([el, prop]) => {
        const s = getComputedStyle(el);
        return names.every((n) => s.getPropertyValue(n).trim() === g)
          ? s.getPropertyValue(prop)
          : '';
      });
    };
    const plain = at('1');
    const grown = at('1.37');
    names.forEach((n, i) => {
      if (was[i]) board.style.setProperty(n, was[i]);
      else board.style.removeProperty(n);
    });
    fresh.forEach(([el, prop], i) => {
      const v = scaled(plain[i], 'var(--z-grow-cards, 1)', grown[i]);
      if (v) this.sizes.set(el, prop, v);
    });
  }

  /** Measures a grid ungrown and returns how to lay it out at growth `g`. */
  private grid(el: HTMLElement) {
    const outer = el.closest<HTMLElement>('.z-coords, .z-clues') ?? el;
    tended.add(el);
    refit(el);
    const box = outer.getBoundingClientRect();
    const inner = el.getBoundingClientRect().width;
    const held = el.style.getPropertyValue('contain-intrinsic-inline-size');
    const limit = getComputedStyle(outer).maxWidth;
    const own = getComputedStyle(el).maxWidth;
    const w = box.width;
    return {
      top: box.top,
      bottom: box.bottom,
      w,
      free: freeBeside(outer, w),
      apply: (g: number) => {
        const up = g > 1;
        this.sizes.set(outer, 'max-width', up ? `${(w * g).toFixed(1)}px` : limit);
        if (outer !== el) this.sizes.set(el, 'max-width', up ? 'none' : own);
        if (held) this.sizes.set(el, 'contain-intrinsic-inline-size', up ? `${inner * g}px` : held);
      },
    };
  }

  fit() {
    const board = this.board;
    const room = roomNow();
    if (!board?.isConnected || !room || !shown(board)) return;
    const width = Math.round(board.parentElement?.clientWidth || innerWidth);
    if (!width) return;
    // A board that asks for another width has moved to another layout.
    const key = `${room}:${width}:${board.style.getPropertyValue('--z-width')}`;
    let most = MOST;

    if (key === this.key) {
      const grids = gridsIn(board);
      const fresh = [...this.hands].filter((h) => !this.known.has(h.el) && shown(h.el));
      const added = grids.some((g) => !this.grids.includes(g));
      if (this.grow > 1) this.pieces(board);
      const moved = Math.abs(tall() - this.seen) >= 1;
      const settling = performance.now() - this.since < SETTLE;
      if (performance.now() - this.burst > SETTLE * 3) {
        this.burst = performance.now();
        this.solves = 0;
      }
      // A new grid is a new layout. Otherwise choose again only while fonts and
      // first measurements arrive, or while nothing has answered growth.
      const again =
        this.solves < SOLVES &&
        (added ||
          this.sizes.stale(this.extras) ||
          (!this.over &&
            ((moved && (settling || !this.answered)) || (fresh.length > 0 && !this.answered))));
      if (added && again) this.since = performance.now();
      if (!again) {
        if (fresh.length) this.adopt(board, fresh);
        const h = tall();
        this.seen = h;
        if (this.over || h <= room + SLACK || (!moved && !fresh.length)) return;
        // Give back spare space before anything shrinks.
        this.extras.clear();
        rehold(board);
        this.seen = tall();
        if (this.seen <= room + SLACK || this.grow <= 1) return;
        most = this.grow;
      }
    } else {
      this.since = performance.now();
      this.key = key;
      this.solves = 0;
      this.burst = this.since;
    }
    unheld(board, () => this.solve(board, room - SPARE, width, most));
    this.seen = tall();
  }

  /** Brings hands that appear later up to the growth already chosen. */
  private adopt(board: HTMLElement, hands: HandPart[]) {
    for (const h of hands) this.known.add(h.el);
    if (this.grow <= 1) return;
    const was = board.style.maxWidth;
    const now = hands.map((h) => Math.floor(h.el.clientWidth));
    board.style.maxWidth = `${this.base}px`;
    const before = hands.map((h) => Math.floor(h.el.clientWidth));
    board.style.maxWidth = was;
    const grow = Math.min(this.grow, CARDS);
    flushSync(() => {
      hands.forEach((h, i) => {
        h.take({ grow, narrower: Math.max(0, now[i] - before[i]) });
      });
    });
  }

  private solve(board: HTMLElement, room: number, width: number, most: number) {
    this.solves++;
    this.release();
    const grids = gridsIn(board);
    this.grids = grids;
    this.known = new WeakSet();
    const hands = [...this.hands].filter((h) => h.el.isConnected && shown(h.el));
    const trial = new Over();
    const marked = hands.map((h) => h.el.getAttribute('data-grown'));
    const lay = (h: HandPart, g: number, less: number) => {
      const b = h.lay(Math.floor(h.el.clientWidth), Math.min(g, CARDS), less);
      h.el.toggleAttribute('data-grown', g > 1);
      trial.set(h.el, '--z-fan-w', `${b.w}px`);
      trial.set(h.el, '--z-hand-h', `${b.least}px`);
      if (b.height) trial.set(h.el, 'height', `${b.height}px`);
    };
    for (const h of hands) {
      this.known.add(h.el);
      lay(h, 1, 0);
    }
    this.sizes.set(board, '--z-grow', '1');
    this.sizes.set(board, '--z-grow-cards', '1');

    const base = board.getBoundingClientRect().width;
    this.base = base;
    const widest = Math.max(base, Math.min(WIDEST, width));
    const sized = grids.map((g) => this.grid(g));
    // Grids side by side widen the column together.
    let across = 0;
    let free = 0;
    for (const a of sized) {
      const row = sized.filter((b) => b.top < a.bottom - 4 && b.bottom > a.top + 4);
      const sum = row.reduce((t, b) => t + b.w, 0);
      if (sum > across) {
        across = sum;
        free = row.reduce((t, b) => t + b.free, 0);
      }
    }
    const before = hands.map((h) => Math.floor(h.el.clientWidth));
    const cards = hands.length > 0 || !!board.querySelector('.z-table, .z-trick, .z-piles');

    // A steady table keeps room for the trick it will hold.
    const probes: { table: HTMLElement; probe: HTMLElement; pad: number }[] = [];
    if (this.seats >= 1 && this.seats <= RING_MOST)
      for (const table of all(board, '.z-table[data-steady]')) {
        if (table.querySelector('.z-trick') || !shown(table)) continue;
        const probe = document.createElement('div');
        probe.className = 'z-trick';
        probe.dataset.sides = String(this.seats);
        probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
        table.append(probe);
        const s = getComputedStyle(table);
        probes.push({ table, probe, pad: px(s.paddingTop) + px(s.paddingBottom) });
      }
    this.pieces(board);
    const height = () =>
      probes.reduce(
        (sum, p) => sum + Math.max(0, p.probe.offsetHeight + p.pad - p.table.offsetHeight),
        tall(),
      );

    const apply = (g: number) => {
      this.sizes.set(board, '--z-grow', g.toFixed(4));
      this.sizes.set(board, '--z-grow-cards', Math.min(g, CARDS).toFixed(4));
      const col = columnWidth(base, g, across, free, cards);
      this.sizes.set(board, 'max-width', `${g > 1 ? Math.ceil(Math.min(widest, col)) : base}px`);
      for (const s of sized) s.apply(g);
      hands.forEach((h, i) => {
        lay(h, g, Math.max(0, Math.floor(h.el.clientWidth) - before[i]));
      });
    };

    const start = height();
    let moved = false;
    const g = chooseGrowth(
      room,
      (x) => {
        apply(x);
        const h = height();
        if (Math.abs(h - start) > 1) moved = true;
        return { height: h, spill: spillOf(board) };
      },
      most,
    );
    this.answered = moved || start >= room - 2 || most < MOST;
    this.grow = g;
    apply(g);
    const taken = hands.map((h, i): HandGrowth => {
      const w = Math.floor(h.el.clientWidth);
      return g > 1
        ? { grow: Math.min(g, CARDS), narrower: Math.max(0, w - before[i]) }
        : { ...NONE };
    });
    const kept = probes.map((p) => [p.table, p.probe.offsetHeight + p.pad] as const);
    for (const p of probes) p.probe.remove();
    trial.clear();
    hands.forEach((h, i) => {
      const m = marked[i];
      if (m === null) h.el.removeAttribute('data-grown');
      else h.el.setAttribute('data-grown', m);
    });
    if (g <= 1) {
      this.release();
      for (const el of grids) refit(el);
    } else
      for (const [t, h] of kept) if (h > t.offsetHeight) this.sizes.set(t, 'min-height', `${h}px`);
    if (hands.length)
      flushSync(() => {
        hands.forEach((h, i) => {
          h.take(taken[i]);
        });
      });

    // Spare height goes to tables and the space between groups.
    const column = columnOf(board);
    if (column && !this.over) {
      const kids = [...column.children].filter(shown) as HTMLElement[];
      const tables = kids.filter((c) => c.matches('.z-table'));
      const extra = share(room - tall(), tables.length, kids.length - 1, Math.min(80, room * 0.1));
      if (extra.table)
        for (const t of tables) {
          this.extras.set(t, 'min-height', `${Math.floor(t.offsetHeight + extra.table)}px`);
          this.extras.set(t, 'align-content', 'center');
        }
      if (extra.gap)
        this.extras.set(column, 'row-gap', `${px(getComputedStyle(column).rowGap) + extra.gap}px`);
    }
    this.seen = tall();
  }
}

const FillContext = createContext<Growth | null>(null);
export const FillProvider = ({
  filler,
  children,
}: {
  filler: Growth | null;
  children: ReactNode;
}) => (filler ? <FillContext.Provider value={filler}>{children}</FillContext.Provider> : children);

/** Runs growth for a board. */
export function useGrowth(ref: RefObject<HTMLElement | null>, on: boolean): Growth | null {
  const outer = useContext(FillContext);
  const match = useContext(MatchContext);
  const [filler] = useState(() => new Growth());
  filler.over = !!match?.result;
  filler.seats = match?.seats.length ?? 4;
  const runs = on && !outer;
  useLayoutEffect(() => {
    const board = ref.current;
    if (!runs || !board || typeof ResizeObserver === 'undefined') return;
    filler.board = board;
    lent.set(board, (work) => filler.plain(work));
    const off = watchRoom(() => filler.fit());
    const watch = new ResizeObserver(() => filler.resized());
    watch.observe(board);
    if (board.parentElement) watch.observe(board.parentElement);
    const changes = new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes)
          if (
            n.isConnected &&
            n instanceof Element &&
            (n.matches(WATCHED) || n.querySelector(WATCHED))
          )
            return filler.later();
    });
    changes.observe(board, { childList: true, subtree: true });
    filler.later();
    return () => {
      off();
      watch.disconnect();
      changes.disconnect();
      lent.delete(board);
      filler.reset();
      filler.board = null;
    };
  }, [ref, runs, filler]);
  return runs ? filler : null;
}

/** The growth of a hand inside a board that fills. */
export function useGrowHand(
  ref: RefObject<HTMLElement | null>,
  on: boolean,
  lay: HandPart['lay'],
  measured: () => void,
): HandGrowth {
  const filler = useContext(FillContext);
  const [state, setState] = useState(NONE);
  const now = useRef({ lay, measured });
  now.current = { lay, measured };
  useLayoutEffect(() => {
    const el = ref.current;
    if (!filler || !el || !on) return;
    return filler.add({
      el,
      lay: (w, g, n) => now.current.lay(w, g, n),
      take: (s) => {
        now.current.measured();
        setState(s);
      },
    });
  }, [filler, ref, on]);
  return filler && on ? state : NONE;
}
