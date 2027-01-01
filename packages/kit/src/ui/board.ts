// Moves pieces across a board when its position changes.
import { useContext, useLayoutEffect, useRef } from 'react';
import { MatchContext } from '../view/context';
import { audible, lag, sound } from '../view/sound';
import {
  after,
  animate,
  bump,
  carriedFrom,
  cheer,
  FALL,
  flip,
  GLIDE,
  land,
  occupy,
  pending,
  settle,
  still,
  vanish,
} from './motion';
import { follow, type Held, infer, type Shifts } from './shifts';

type El = HTMLElement | SVGElement;
type Point = { x: number; y: number };

/** What a board says about one place. */
export interface Place {
  /** Names the kind of piece, for pieces the kit didn't draw. False for none. */
  piece?: string | number | false | null;
  count?: number;
  won?: boolean;
}

interface Spot extends Held {
  box: HTMLElement;
  /** The piece on top. */
  el: El;
  /** How many pieces are drawn. */
  drawn: number;
  w: number;
  h: number;
  /** A copy of the piece and whatever wraps it inside its cell. */
  copy: El | null;
  look: string;
}

interface Seen {
  spots: (Spot | null)[];
  boxes: (HTMLElement | undefined)[];
  paths: string;
  seq: number;
  won: string;
  shape: string;
}

const PIECES = '.z-token, .z-figure:not([data-still]), [data-piece]';

function piecesIn(box: HTMLElement, named: boolean): El[] {
  const found = [...box.querySelectorAll<El>(PIECES)].filter(
    (el) => !el.parentElement?.closest(PIECES) || !box.contains(el.parentElement.closest(PIECES)),
  );
  if (found.length || !named) return found;
  const last = [...box.children].filter((c) => !c.matches('.z-note, .z-trail, .z-trail-tag')).pop();
  return last ? [last as El] : [];
}

function kindOf(el: El): [kind: string, side: string] {
  const fill = el.style.getPropertyValue('--z-fill');
  const side = el.getAttribute('data-side') ?? (/--z-seat-/.test(fill) ? fill : '');
  const named = el.getAttribute('data-piece');
  if (named) return [named, side];
  if (el.classList.contains('z-figure')) return [`f${el.getAttribute('data-name')}|${fill}`, side];
  const shape = el.getAttribute('data-shape') ?? '';
  const face = shape === 'glyph' ? (el.textContent ?? '') : '';
  return [`t${shape}|${fill}|${face}`, side || fill];
}

const middle = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

function read(box: HTMLElement, place: Place): Spot | null {
  if (place.piece === false || place.piece === null || place.count === 0) return null;
  const named = place.piece !== undefined;
  const els = piecesIn(box, named);
  const el = els[els.length - 1];
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const [kind, side] = kindOf(el);
  const name = named ? `n${place.piece}` : kind;
  return {
    kind: name,
    side: named ? side || name : side,
    count: place.count ?? els.length,
    box,
    el,
    drawn: els.length,
    ...middle(r),
    w: r.width,
    h: r.height,
    copy: null,
    look: box.getAttribute('class') ?? '',
  };
}

/** Copies a piece inside empty stand-ins for its wrappers, so its styles still apply. */
function copyOf(s: Spot): El {
  let copy = s.el.cloneNode(true) as El;
  for (let w = s.el.parentElement; w && w !== s.box; w = w.parentElement) {
    const wrap = w.cloneNode(false) as El;
    wrap.setAttribute('data-wrap', '');
    wrap.style.display = 'contents';
    wrap.append(copy);
    copy = wrap;
  }
  return copy;
}

const same = (a: Spot | null, b: Spot | null) =>
  a === b || (!!a && !!b && a.kind === b.kind && a.count === b.count);

/** Keeps a moving piece above the others. */
const flying = new WeakMap<Element, Animation>();
function lift(el: Element, a: Animation | null) {
  if (!a) return;
  flying.set(el, a);
  el.setAttribute('data-flying', '');
  after(a, () => {
    if (flying.get(el) !== a) return;
    flying.delete(el);
    el.removeAttribute('data-flying');
  });
}

/**
 * A copy of a piece floating over the board. It sits in a stand-in for its
 * cell, so styles written for that cell still apply.
 */
function ghost(layer: HTMLElement, s: Spot, origin: DOMRect) {
  const shell = document.createElement('span');
  shell.className = s.look;
  shell.setAttribute('data-copy', '');
  const cell = s.box.getBoundingClientRect();
  const css = getComputedStyle(s.box);
  for (const v of ['--z-c', '--seat', '--z-seat'])
    if (css.getPropertyValue(v)) shell.style.setProperty(v, css.getPropertyValue(v));
  Object.assign(shell.style, {
    position: 'absolute',
    display: 'grid',
    gridTemplate: 'none',
    placeContent: 'center',
    placeItems: 'center',
    minWidth: '0',
    minHeight: '0',
    maxWidth: 'none',
    maxHeight: 'none',
    margin: '0',
    padding: '0',
    border: '0',
    background: 'none',
    boxShadow: 'none',
    outline: 'none',
    aspectRatio: 'auto',
    overflow: 'visible',
    transform: 'none',
    animation: 'none',
    opacity: '1',
    left: `${s.x - origin.left - cell.width / 2}px`,
    top: `${s.y - origin.top - cell.height / 2}px`,
    width: `${cell.width}px`,
    height: `${cell.height}px`,
    font: css.font,
    color: css.color,
  });
  const copy = (s.copy ?? copyOf(s)).cloneNode(true) as El;
  for (const n of [copy, ...copy.querySelectorAll('*')])
    for (const a of ['id', 'aria-label', 'role', 'data-flying', 'data-probe-seat', 'tabindex'])
      n.removeAttribute(a);
  let piece = copy;
  while (piece.hasAttribute('data-wrap')) piece = piece.firstElementChild as El;
  piece.style.animation = 'none';
  piece.style.margin = '0';
  piece.style.flex = 'none';
  if (!piece.classList.contains('z-token') && !piece.classList.contains('z-figure')) {
    piece.style.width = `${s.w}px`;
    piece.style.height = `${s.h}px`;
  }
  // One piece leaving a counted stack doesn't carry the count.
  if (s.count > s.drawn && /^\d+$/.test(piece.textContent ?? '') && !piece.childElementCount)
    piece.textContent = '';
  shell.append(copy);
  layer.append(shell);
  return shell;
}

/** Keyframes through `points` for an element that rests at `rest`. */
function route(points: Point[], rest: Point, hop: number): Keyframe[] {
  const at = (x: number, y: number) => `${(x - rest.x).toFixed(1)}px ${(y - rest.y).toFixed(1)}px`;
  const n = points.length - 1;
  const frames: Keyframe[] = [];
  points.forEach((p, i) => {
    if (n === 1) {
      frames.push({ translate: at(p.x, p.y) });
      return;
    }
    frames.push({ translate: at(p.x, p.y), scale: '1', offset: i / n, easing: 'ease-out' });
    const q = points[i + 1];
    if (q)
      frames.push({
        translate: at((p.x + q.x) / 2, (p.y + q.y) / 2 - hop),
        scale: '1.1',
        offset: (i + 0.5) / n,
        easing: 'ease-in',
      });
  });
  return frames;
}

/** How far along the way each of `points` lies. */
function lengths(points: Point[]): number[] {
  const far = [0];
  for (let i = 1; i < points.length; i++)
    far.push(far[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return far;
}

/** Keyframes that glide through `points` without stopping, for long ways and pieces carried as one. */
function glide(points: Point[], rest: Point): Keyframe[] {
  const far = lengths(points);
  const all = far[far.length - 1] || 1;
  return points.map((p, i) => ({
    translate: `${(p.x - rest.x).toFixed(1)}px ${(p.y - rest.y).toFixed(1)}px`,
    offset: far[i] / all,
  }));
}

type Where = (root: HTMLElement, i: number) => Point;

/** When each move of `shifts` sets off and how long it takes, for both motion and sound. */
function schedule(
  root: HTMLElement,
  old: Seen,
  now: Seen,
  shifts: Shifts,
  motion: Motion,
  together: boolean,
  find?: Where,
) {
  const where = (i: number): Point => {
    const b = now.boxes[i];
    return b ? middle(b.getBoundingClientRect()) : (find?.(root, i) ?? { x: 0, y: 0 });
  };
  const many = shifts.moves.filter((m) => m.after < 0).length;
  const quick = motion === 'step';
  const gap = many > 1 && !together && !quick ? Math.min(90, 300 / many) : 0;
  let order = 0;
  const ends: number[] = [];
  const moves = shifts.moves.map(({ path, after: prior }, k) => {
    const hops = path.length - 1;
    const a = old.spots[path[0]];
    const b = now.spots[path[hops]];
    const delay = quick ? 0 : prior >= 0 ? Math.max(0, ends[prior] - 40) : order++ * gap;
    const start = a ?? b;
    if (!start) {
      ends[k] = delay;
      return null;
    }
    const points = path.map((i, j) => (j === 0 && a) || (j === hops && b) || where(i));
    if (hops === 1 && a) points[0] = carriedFrom(points[0]);
    const far = Math.hypot(points[hops].x - points[0].x, points[hops].y - points[0].y);
    const long = motion === 'glide' && hops > 1;
    const ms = quick
      ? Math.min(420, 90 + (lengths(points)[hops] / Math.max(1, start.h)) * 35)
      : long
        ? Math.min(1100, 320 + (lengths(points)[hops] / Math.max(1, start.h)) * 32)
        : together
          ? Math.min(640, 260 + 130 * hops)
          : hops > 1
            ? Math.min(460, 120 * hops)
            : Math.min(300, 180 + far * 0.4);
    ends[k] = delay + ms;
    return { start, points, delay, ms, long, smooth: together || long || quick };
  });
  return { moves, ends };
}
type Schedule = ReturnType<typeof schedule>;

const fallFor = (fall: number) => Math.min(420, 140 + fall * 0.7);
const placing = (shifts: Shifts) => Math.min(40, 240 / Math.max(1, shifts.placed.length));

/** Sounds each piece as it lands, is taken, or turns. */
function hear(
  root: HTMLElement,
  now: Seen,
  shifts: Shifts,
  plan: Schedule,
  drop: boolean,
  quiet = false,
) {
  const say = (name: 'place' | 'take' | 'flip', ms: number, force = 1) =>
    sound(name, { at: root, force, delay: lag(ms) });
  const takes = new Set(shifts.taken.map((t) => t.by));
  shifts.moves.forEach(({ path }, k) => {
    const move = plan.moves[k];
    if (!move || (quiet && k > 0)) return;
    const { delay, ms, smooth } = move;
    const hops = path.length - 1;
    if (!smooth) for (let j = 1; j < hops; j++) say('place', delay + (ms * j) / hops, 0.7);
    if (now.spots[path[hops]] && !takes.has(k))
      say('place', delay + ms * (hops > 1 && !smooth ? 1 : 0.8), quiet ? 0.5 : 1);
  });
  for (const { by } of shifts.taken) say('take', by >= 0 ? Math.max(0, plan.ends[by] - 80) : 0);
  const step = Math.max(placing(shifts), 80);
  const top = drop ? root.getBoundingClientRect().top : 0;
  shifts.placed.forEach((at, k) => {
    const b = now.spots[at];
    if (b) say('place', drop ? fallFor(b.y - top + b.h / 2) * 0.78 : k * step + 80);
  });
  if (shifts.turned.length) say('flip', 40);
}

function play(
  root: HTMLElement,
  old: Seen,
  now: Seen,
  shifts: Shifts,
  plan: Schedule,
  motion: Motion,
  done: () => void,
) {
  const drop = motion === 'drop';
  let layer: HTMLElement | null = null;
  let origin: DOMRect;
  const runs: (Animation | null)[] = [];
  let cleared = false;
  const clear = () => {
    if (cleared) return;
    cleared = true;
    layer?.remove();
    root.removeAttribute('data-moving');
  };
  const float = (s: Spot) => {
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'z-ghosts';
      layer.setAttribute('aria-hidden', 'true');
      if (getComputedStyle(root).position === 'static') root.setAttribute('data-moving', '');
      root.append(layer);
      origin = layer.getBoundingClientRect();
    }
    return ghost(layer, s, origin);
  };

  const { ends } = plan;
  // The latest arrival at each place is the one drawn on top.
  const final = new Map(shifts.moves.map((m, k) => [m.path[m.path.length - 1], k]));
  const reached = new Set<number>();

  shifts.moves.forEach(({ path }, k) => {
    const hops = path.length - 1;
    const from = path[0];
    const to = path[hops];
    const a = old.spots[from];
    const b = now.spots[to];
    const move = plan.moves[k];
    if (!move) return;
    const { start, points, delay, ms, long, smooth } = move;
    const hop = Math.min(10, start.h * 0.25);
    const ease = long ? 'ease-in-out' : hops > 1 && !smooth ? 'linear' : GLIDE;
    const frames = (rest: Point) => (smooth ? glide(points, rest) : route(points, rest, hop));
    const last = final.get(to) === k;
    // A copy travels when the drawn piece stays put or looks unlike the one that left.
    const counted = !!b && b.count > b.drawn && old.spots[to]?.kind === b.kind;
    const unlike =
      !!a && !!b && !b.el.matches('.z-token, .z-figure') && (b.h < a.h / 2 || b.w < a.w / 2);

    if (b && last && !counted && !unlike) {
      const run = animate(b.el, frames(b), ms, delay, 'backwards', ease);
      lift(b.el, run);
      // Marks on the place wait for a piece with far to go.
      if (long && run) {
        b.box.setAttribute('data-awaiting', '');
        after(run, () => b.box.removeAttribute('data-awaiting'));
      }
      runs.push(run);
      reached.add(to);
      return;
    }
    const look = a && (counted || unlike || !b || a.count === 1) ? a : (b ?? a)!;
    const g = float(look);
    g.style.zIndex = '1';
    const run = animate(g, frames(look), ms, delay, 'both', ease);
    after(run, () => g.remove());
    runs.push(run);
    if (!b) return;
    if (!reached.has(to) && old.spots[to]?.kind !== b.kind)
      runs.push(animate(b.el, [{ opacity: 0 }, { opacity: 0 }], delay + ms));
    reached.add(to);
    if (last) runs.push(bump(b.el, delay + ms - 30, 1.12));
  });

  for (const { at, by } of shifts.taken) {
    const a = old.spots[at];
    if (!a) continue;
    const g = float(a);
    const run = vanish(g, by >= 0 ? Math.max(0, ends[by] - 130) : 0);
    after(run, () => g.remove());
    runs.push(run);
  }

  const step = placing(shifts);
  let latest = Math.max(0, ...ends);
  shifts.placed.forEach((at, k) => {
    const b = now.spots[at];
    if (!b) return;
    if (drop) {
      const fall = b.y - root.getBoundingClientRect().top + b.h / 2;
      const ms = fallFor(fall);
      const run = animate(
        b.el,
        [
          { translate: `0 ${-fall}px`, easing: FALL },
          { translate: '0 0', offset: 0.78, easing: 'ease-out' },
          { translate: `0 ${-Math.min(6, fall / 12)}px`, offset: 0.89, easing: 'ease-in' },
          { translate: '0 0' },
        ],
        ms,
        0,
        'backwards',
        'linear',
      );
      lift(b.el, run);
      runs.push(run);
      latest = Math.max(latest, ms);
    } else if (old.spots[at]) runs.push(bump(b.el, k * step));
    else runs.push(land(b.el, k * step));
  });
  for (const at of shifts.turned) {
    const b = now.spots[at];
    if (b) runs.push(flip(b.el));
  }
  occupy(Math.min(latest, motion === 'glide' ? 1100 : 600));
  const live = runs.filter((r): r is Animation => !!r);
  Promise.allSettled(live.map((r) => r.finished)).then(() => {
    clear();
    done();
  });
  return () => {
    for (const r of live) r.cancel();
    clear();
  };
}

type Motion = boolean | 'drop' | 'place' | 'glide' | 'step';

/** Animates the places of a board between renders. */
export function useShifts(
  ref: { current: HTMLElement | null },
  find: (root: HTMLElement) => (HTMLElement | undefined)[],
  describe: (box: HTMLElement, i: number) => Place,
  {
    paths,
    motion = true,
    shape = '',
    together = false,
    where,
    way,
  }: {
    paths?: readonly (readonly number[])[];
    motion?: Motion;
    shape?: string;
    together?: boolean;
    /** Where on screen a place without a box lies. */
    where?: Where;
    /** The way a guessed move takes between two places. */
    way?: (from: number, to: number) => number[] | null;
  } = {},
) {
  const seq = useContext(MatchContext)?.seq ?? 0;
  const seen = useRef<Seen | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const on = motion !== false && !still();
  const watch = on || (motion !== false && audible());

  // The old pieces are still on screen while this renders.
  if (on && seen.current)
    for (const s of seen.current.spots) if (s && !s.copy && s.el.isConnected) s.copy = copyOf(s);

  useLayoutEffect(() => () => stop.current?.(), []);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !watch) {
      seen.current = null;
      return;
    }
    const old = seen.current;
    const boxes = find(root);
    const places = boxes.map((b, i) => (b ? describe(b, i) : {}));
    const sig = paths?.length ? paths.map((p) => p.join()).join(';') : '';
    const won = places.flatMap((p, i) => (p.won ? [i] : []));
    const now: Seen = {
      boxes,
      spots: boxes.map((b, i) => (b ? read(b, places[i]) : null)),
      paths: sig,
      seq,
      won: won.join(),
      shape: `${shape}|${boxes.length}`,
    };
    seen.current = now;
    if (!old || old.shape !== now.shape || seq < old.seq) return;
    const changed = now.spots.some((s, i) => !same(s, old.spots[i]));
    const fresh = !!sig && (sig !== old.paths || seq !== old.seq);
    if (changed) {
      stop.current?.();
      for (const s of now.spots) if (s) settle(s.el);
      // Measured again now that nothing is mid-flight.
      now.spots = boxes.map((b, i) => (b ? read(b, places[i]) : null));
      const told = fresh && paths && follow(old.spots, now.spots, paths, motion === 'step');
      const shifts =
        told ||
        infer(old.spots, now.spots, motion === true || motion === 'glide' || motion === 'step');
      if (!told && way)
        for (const m of shifts.moves) m.path = way(m.path[0], m.path[m.path.length - 1]) ?? m.path;
      const plan = schedule(root, old, now, shifts, motion, together, where);
      if (audible()) hear(root, now, shifts, plan, motion === 'drop', motion === 'step');
      if (!on) return;
      const end = play(root, old, now, shifts, plan, motion, () => {
        if (stop.current === end) stop.current = null;
      });
      stop.current = end;
    } else if (stop.current) {
      // Keep resting positions while pieces are in flight.
      now.spots.forEach((s, i) => {
        const o = old.spots[i];
        if (s && o) Object.assign(s, { x: o.x, y: o.y });
      });
    }
    if (won.length && now.won !== old.won) {
      const wait = changed ? pending() : 0;
      const gap = Math.min(70, 360 / won.length);
      won.forEach((i, k) => {
        const s = now.spots[i];
        cheer(s && s.drawn === 1 ? s.el : boxes[i], wait + k * gap);
      });
    }
  });
}

const marked = (root: HTMLElement) => {
  const boxes: (HTMLElement | undefined)[] = [];
  for (const b of root.querySelectorAll<HTMLElement>('[data-place]')) {
    const i = Number(b.dataset.place);
    if (Number.isInteger(i) && i >= 0 && i < 1000) boxes[i] = b;
  }
  return Array.from(boxes);
};
const marks = (box: HTMLElement): Place => ({
  count: box.dataset.count === undefined ? undefined : Number(box.dataset.count),
  won: box.hasAttribute('data-won'),
});

/** Animates marked places inside `ref`. */
export const useMarked = (
  ref: { current: HTMLElement | null },
  paths?: readonly (readonly number[])[],
  motion?: Motion,
  together?: boolean,
) => useShifts(ref, marked, marks, { paths, motion, together });

/**
 * Animates pieces on a board you draw yourself. Mark each place with
 * `data-place={n}` and each piece inside with `data-piece="kind"`. `paths`
 * works as on `Grid`. `data-count` and `data-won` on a place work as on a cell.
 * With `together`, every path is travelled at once in one smooth glide, as
 * when a piece carries others on its back.
 */
export function useBoardMotion(
  ref: { current: HTMLElement | null },
  paths?: readonly (readonly number[])[],
  { together }: { together?: boolean } = {},
): void {
  useMarked(ref, paths, true, together);
}
