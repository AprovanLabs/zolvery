import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import { cardName, isRed, type PlayingCard, rankLabel, suitOf } from '../play/cards';
import { MatchContext } from '../view/context';
import { sound } from '../view/sound';
import { cx, seatColor, vars } from './base';
import { dropAt } from './drag';
import { type CardFaces, type CardProps, Face, SuitMark } from './face';
import { useGrowHand } from './filling';
import { useKeys } from './keys';
import {
  fan,
  fanHeight,
  grownWidth,
  keepRows,
  nearest,
  rack,
  rackFor,
  rackHeight,
  rackRows,
  rowsFor,
  splitRows,
  widthFor,
} from './layout';
import { animate, keysOf, shake, slide, travel, useCardMotion } from './motion';
import { Emblem, useMarks } from './named';
import type { TrickHand, TrickPlay } from './pace';
import { ring } from './ring';

export { SeatTag } from './named';
export type { TrickHand, TrickPlay };
export { type CardFaces, SuitMark };

/** A card in a line of text, such as `10♥`. */
export function CardChip({ card, label }: { card: PlayingCard; label?: string }) {
  return (
    <b className="z-chip" role="img" aria-label={label ?? cardName(card)}>
      <span data-red={isRed(card) || undefined}>{rankLabel(card)}</span>
      <SuitMark suit={suitOf(card)} />
    </b>
  );
}

/** A card. Give `card` for a playing card (`null` is face down) or children for your own. */
export function Card(props: CardProps) {
  return <Face {...props} />;
}

type Test<T = PlayingCard> = (card: T, index: number) => boolean;

/** The width of an element, and the card width a stylesheet asks for with `--z-card-w`. */
function useWidth(ref: { current: HTMLElement | null }) {
  const [box, setBox] = useState({ width: 0, asked: 0 });
  const read = useRef(() => {});
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    read.current = () => {
      const width = Math.floor(el.clientWidth);
      const asked = Number.parseFloat(getComputedStyle(el).getPropertyValue('--z-card-w')) || 0;
      setBox((b) => (b.width === width && b.asked === asked ? b : { width, asked }));
    };
    const now = read.current;
    now();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(now);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return { ...box, reread: () => read.current() };
}

interface Drag {
  id: number;
  from: number;
  at: number;
  x: number;
  y: number;
  mode: 'press' | 'scrub' | 'lift';
  touch: boolean;
  over?: HTMLElement | null;
}

/** Lets cards be dragged out of a `<Hand>` onto elements marked `data-drop="id"`. */
export interface HandDrop<T extends string = PlayingCard> {
  onDrop: (card: T, target: string, index: number) => void;
  /** Whether a card may land on a target. Every target takes every card by default. */
  accepts?: (card: T, target: string, index: number) => boolean;
  /** Hears the card picked up, and null when it is let go. */
  onDrag?: (card: T | null, index: number) => void;
}

/**
 * A hand of cards. Without `onPlay` it is read-only. Cards play with a press
 * or by dragging them up out of the hand.
 */
export function Hand<T extends string = PlayingCard>({
  cards,
  faces,
  confirm,
  onLift,
  onPlay,
  playable,
  selected,
  mark,
  group,
  onAim,
  onRefuse,
  drop,
  layout = 'fan',
  small,
  size,
  slots = 0,
  holds = 0,
  deal,
  label = 'Your hand',
  empty,
  className,
}: {
  /** Null is a face-down card. */
  cards: readonly (T | null)[];
  /** Draws your own cards or tiles, such as `MAHJONG_FACES`. */
  faces?: CardFaces<T>;
  onPlay?: (card: T, index: number) => void;
  /** A first press lifts a card and a second plays it. Dragging up still plays at once. */
  confirm?: boolean;
  /** Hears the card lifted under `confirm`. */
  onLift?: (card: T | null, index: number) => void;
  /** Cards that fail this are disabled. */
  playable?: Test<T>;
  /** Makes the hand a choice of cards. */
  selected?: Test<T>;
  /** Points cards out, as ones just received. Text is added to the card's name. */
  mark?: (card: T, index: number) => boolean | string | undefined;
  /** Leaves space wherever this value changes, to set suits or melds apart. */
  group?: (card: T, index: number) => unknown;
  /** Hears the playable card under the pointer, finger, or keyboard focus. */
  onAim?: (card: T | null) => void;
  /** Hears presses on cards that can't be played, to say why. */
  onRefuse?: (card: T, index: number) => void;
  /** Cards are dragged onto targets on the board, even in a hand with `selected`. */
  drop?: HandDrop<T>;
  /** `fan` overlaps cards and splits a crowded hand in two. `rack` stands tiles side by side. `row` wraps. */
  layout?: 'fan' | 'row' | 'rack';
  small?: boolean;
  /** Card width in pixels. Stylesheets may set `--z-card-w` instead. Cards grow past it to fill space. */
  size?: number;
  /** Empty places shown after the cards. */
  slots?: number;
  /** Sizes cards and keeps height for at least this many, so the layout holds still as they come and go. */
  holds?: number;
  /** A new value deals every card in again. Until then the hand keeps its size, even when every card is replaced. */
  deal?: string | number;
  label?: string;
  empty?: ReactNode;
  className?: string;
}) {
  const match = useContext(MatchContext);
  const seq = match?.seq ?? 0;
  const ref = useRef<HTMLDivElement>(null);
  const { width, asked, reread } = useWidth(ref);
  const fixed = size ?? asked;
  const n = cards.length;
  const total = n + Math.max(0, slots);
  const ids = keysOf(cards);
  const choosing = !!selected;
  const can = (i: number) => {
    const c = cards[i];
    return !!onPlay && c != null && (!playable || playable(c, i));
  };

  // Layout. A hand that split in two keeps its rows and height until the next deal.
  const memo = useRef<{ deal: typeof deal; n: number; rows: number; at: Map<string, number> }>({
    deal,
    n: 0,
    rows: 1,
    at: new Map(),
  });
  const kept = memo.current;
  const fresh = kept.deal !== deal || (n > 0 && !ids.some((id) => kept.at.has(id)));
  // Cards passed along within one deal keep the size of the fullest hand.
  const renewed = fresh && (deal === undefined || kept.deal !== deal);
  const peak = Math.max(holds, renewed ? total : Math.max(kept.n, total));
  const racked = layout === 'rack';
  const ratio = faces?.ratio ?? 1.4;
  const splits = layout === 'fan' && !small && width > 0;
  const breaks = cards.map((c, i) => {
    const prev = cards[i - 1];
    return !!group && i > 0 && c != null && prev != null && group(c, i) !== group(prev, i - 1);
  });
  const extras = Math.max(breaks.filter(Boolean).length, group ? 4 : 0);
  // A hand that grows to fill space keeps the rows it had before.
  const sizing = (at: number, grow: number, less: number) => {
    const was = at - less;
    const base = fixed || (racked ? (small ? 36 : 58) : small ? 48 : was && was < 460 ? 68 : 80);
    const split = layout === 'fan' && !small && was > 0;
    const card = split && !fixed ? widthFor(peak, was, base) : base;
    const { w, rows } =
      racked && was > 0
        ? rackFor(peak, was, base, extras, faces?.least)
        : { w: card, rows: split ? rowsFor(peak, was, card) : 1 };
    const plain = { w, at: was };
    if (grow <= 1) return { base, w, rows, plain };
    const big = grownWidth(peak, at, w, grow, layout, rows, was, extras);
    return { base: Math.max(base, big), w: big, rows, plain };
  };
  const grown = useGrowHand(
    ref,
    !small,
    (at, g, less) => {
      const s = sizing(at, g, less);
      const placed = layout !== 'row' && at > 0 && (total || holds || s.rows > 1);
      return {
        w: s.w,
        least: s.base * ratio + 18,
        height: !placed
          ? 0
          : (racked ? rackHeight(s.w, s.rows, ratio) : fanHeight(Math.min(s.w, at), s.rows)) + 18,
      };
    },
    reread,
  );
  const { base, w, rows, plain } = sizing(width, grown.grow, grown.narrower);
  const stood = racked && width > 0;
  const live = rows > 1 && total <= 5 ? 1 : rows;
  const rowOf = stood
    ? rackRows(total, plain.at, plain.w, live, breaks)
    : live === 1
      ? Array<number>(total).fill(0)
      : (!fresh && kept.rows === live && total === n && keepRows(ids, kept.at, breaks, width, w)) ||
        splitRows(total, width, w, live, breaks);
  // A crowded single row gives its few playable cards more room.
  const open = cards.map((_, i) => can(i));
  const roomy =
    splits && live === 1 && playable && !choosing && open.filter(Boolean).length <= n / 2
      ? open
      : [];
  const shape = stood
    ? rack(width, w, rowOf, breaks, ratio)
    : layout === 'fan' && width > 0
      ? fan(width, w, rowOf, breaks, roomy)
      : null;
  const height = stood ? rackHeight(w, rows, ratio) : fanHeight(Math.min(w, width || w), rows);
  useLayoutEffect(() => {
    if (!width) return;
    memo.current = { deal, n: peak, rows: live, at: new Map(ids.map((id, i) => [id, rowOf[i]])) };
  });

  const [focus, setFocus] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: string; seq: number } | null>(null);
  const [aim, setAim] = useState(-1);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const told = useRef<T | null>(null);
  const tell = (i: number) => {
    const c = i >= 0 && can(i) ? cards[i] : null;
    setAim(c ? i : -1);
    if (told.current !== c) {
      told.current = c;
      onAim?.(c);
    }
  };
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(null), 1500);
    return () => clearTimeout(t);
  }, [sent]);

  const el = (i: number) => ref.current?.children[i] as HTMLElement | undefined;
  const indexOf = (t: EventTarget | null) => {
    const c = (t as Element | null)?.closest?.('[data-card]');
    return c && c.parentElement === ref.current ? [...ref.current!.children].indexOf(c) : -1;
  };

  useCardMotion(
    ref,
    ids,
    `${width}:${grown.grow > 1 ? w : ''}${rowOf.join('')}:${breaks.join()}:${roomy.join()}`,
    {
      round: deal,
      off: !width,
      enter: (card, delay) => {
        const box = ref.current!.getBoundingClientRect();
        const r = card.getBoundingClientRect();
        const dx = (box.left + box.width / 2 - (r.left + r.width / 2)) * 0.6;
        slide(card, dx, -70, 300, delay, true);
      },
    },
  );

  // Under `confirm`, one card stays lifted until the hand changes.
  const holding = ids.join();
  const [lift, setLift] = useState<{ id: string; of: string } | null>(null);
  const lifted =
    confirm && lift && lift.of === holding && can(ids.indexOf(lift.id)) ? lift.id : null;
  if (lift && lifted === null) setLift(null);
  const liftedAt = lifted === null ? -1 : ids.indexOf(lifted);
  const heard = useRef(onLift);
  heard.current = onLift;
  const liftedCard = liftedAt < 0 ? null : cards[liftedAt];
  useEffect(() => {
    heard.current?.(liftedCard, liftedAt);
  }, [liftedCard, liftedAt]);

  const press = (i: number) => {
    if (confirm && !choosing && can(i) && lifted !== ids[i]) setLift({ id: ids[i], of: holding });
    else play(i);
  };

  const play = (i: number) => {
    const c = cards[i];
    if (!onPlay || c == null || !can(i)) return;
    if (lift) setLift(null);
    if (!choosing) {
      setSent({ id: ids[i], seq });
      tell(-1);
    }
    onPlay(c, i);
  };

  // Keyboard: one tab stop, arrows inside.
  let stop = focus === null ? -1 : ids.indexOf(focus);
  if (!can(stop)) stop = cards.findIndex((_, i) => can(i));
  const move = (i: number) => {
    if (i < 0) return;
    setFocus(ids[i]);
    el(i)?.focus();
    tell(i);
  };
  const scan = (from: number, by: number) => {
    for (let i = from; i >= 0 && i < n; i += by) if (can(i)) return i;
    return -1;
  };
  const key = (e: KeyboardEvent) => {
    const i = indexOf(e.target);
    if (i < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && lifted !== null) {
      e.preventDefault();
      setLift(null);
      return;
    }
    let to = -1;
    if (e.key === 'ArrowRight') to = scan(i + 1, 1);
    else if (e.key === 'ArrowLeft') to = scan(i - 1, -1);
    else if (e.key === 'Home') to = scan(0, 1);
    else if (e.key === 'End') to = scan(n - 1, -1);
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && shape && shape.rows > 1) {
      const near = nearest(shape, i, e.key === 'ArrowUp' ? -1 : 1);
      if (near >= 0) {
        const row = shape.at[near].row;
        let gap = Infinity;
        for (let j = 0; j < n; j++) {
          const d = Math.abs(shape.at[j].x - shape.at[i].x);
          if (shape.at[j].row === row && can(j) && d < gap) [to, gap] = [j, d];
        }
      }
    } else return;
    e.preventDefault();
    move(to);
  };
  // Arrow keys reach the hand when nothing else has focus.
  useKeys(
    stop >= 0 && layout !== 'row'
      ? (k, e) => {
          if (k === 'Escape' && lifted !== null) {
            setLift(null);
            return true;
          }
          if (k !== 'ArrowLeft' && k !== 'ArrowRight') return;
          if (e.target !== document.body && e.target !== document.documentElement) return;
          move(stop);
          return true;
        }
      : undefined,
  );

  // Pointer: press to play, slide along the hand to look, drag up to throw.
  const handles = !!onPlay && (!choosing || !!drop);
  const under = (x: number, y: number) => {
    const box = ref.current;
    if (!box) return -1;
    const b = box.getBoundingClientRect();
    for (let i = n - 1; i >= 0; i--) {
      const c = el(i)!;
      const left = b.left + c.offsetLeft;
      const top = b.top + c.offsetTop;
      if (x >= left && x < left + c.offsetWidth && y >= top - 12 && y < top + c.offsetHeight + 12)
        return i;
    }
    return -1;
  };
  const rest = (c: HTMLElement | undefined) => {
    if (!c) return;
    const was = c.style.translate;
    c.style.translate = '';
    c.removeAttribute('data-held');
    if (was) animate(c, [{ translate: was }, { translate: '0 0' }], 160);
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.touch) tell(-1);
    d?.over?.removeAttribute('data-over');
    if (drop && d?.mode === 'lift') drop.onDrag?.(null, d.at);
    return d;
  };
  const target = (i: number, x: number, y: number) => {
    const c = cards[i];
    if (!drop || c == null || !can(i)) return null;
    const root = ref.current?.closest('.z-board') ?? document;
    return dropAt(root, x, y, (t) => drop.accepts?.(c, t, i) ?? true);
  };
  const pointer = {
    onClickCapture(e: MouseEvent) {
      if (!dragged.current || e.detail === 0) return;
      dragged.current = false;
      e.stopPropagation();
    },
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      dragged.current = false;
      if (e.button !== 0 || !onPlay) return;
      const i = indexOf(e.target);
      if (i < 0) return;
      const touch = e.pointerType !== 'mouse';
      if (!can(i)) {
        shake(el(i)!);
        if (cards[i] != null) onRefuse?.(cards[i]!, i);
        if (!touch) return;
      }
      if (!handles) return;
      drag.current = {
        id: e.pointerId,
        from: i,
        at: i,
        x: e.clientX,
        y: e.clientY,
        mode: 'press',
        touch,
      };
      if (touch) tell(i);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (!d) {
        if (onAim && e.pointerType === 'mouse') tell(indexOf(e.target));
        return;
      }
      if (e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (d.mode === 'press') {
        if (Math.hypot(dx, dy) < 12) return;
        d.mode = d.touch && (Math.abs(dx) > Math.abs(dy) || !can(d.from)) ? 'scrub' : 'lift';
        dragged.current = true;
        ref.current?.setPointerCapture?.(e.pointerId);
        if (drop && d.mode === 'lift') drop.onDrag?.(cards[d.at], d.at);
      }
      if (d.mode === 'scrub') {
        const i = under(e.clientX, e.clientY);
        if (i >= 0) {
          d.at = i;
          tell(i);
        }
        if (dy < -28 && can(d.at)) {
          d.mode = 'lift';
          d.x = e.clientX;
          drop?.onDrag?.(cards[d.at], d.at);
        } else return;
      }
      const c = el(d.at);
      if (!c) return;
      if (drop) {
        const over = target(d.at, e.clientX, e.clientY);
        if (over !== d.over) {
          d.over?.removeAttribute('data-over');
          over?.setAttribute('data-over', '');
          d.over = over;
        }
      }
      c.setAttribute('data-held', '');
      c.style.translate = `${e.clientX - d.x}px ${Math.min(12, dy)}px`;
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      const d = end();
      if (!d || d.mode === 'press') return;
      if (d.mode === 'scrub') {
        if (confirm && !choosing) {
          if (can(d.at)) setLift({ id: ids[d.at], of: holding });
        } else if (d.at === d.from) play(d.at);
        return;
      }
      const c = el(d.at);
      if (drop) {
        const to = c && target(d.at, e.clientX, e.clientY);
        if (!c || !to) return rest(c);
        c.removeAttribute('data-held');
        setSent({ id: ids[d.at], seq });
        drop.onDrop(cards[d.at]!, to.dataset.drop!, d.at);
        setTimeout(() => c.isConnected && rest(c), 400);
        return;
      }
      if (c && e.clientY - d.y < -Math.min(56, c.offsetHeight * 0.5) && can(d.at)) {
        c.removeAttribute('data-held');
        play(d.at);
        // Comes home if the move is refused.
        setTimeout(() => c.isConnected && rest(c), 400);
      } else rest(c);
    },
    onPointerCancel() {
      const d = end();
      if (d?.mode === 'lift') rest(el(d.at));
    },
    onPointerLeave() {
      if (drag.current?.mode === 'press') end();
      if (!drag.current && onAim) tell(-1);
    },
  };

  const place = (i: number): CSSProperties | undefined =>
    shape ? { left: shape.at[i].x, top: shape.at[i].y + (height - shape.height) / 2 } : undefined;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx('z-hand', className)}
      data-layout={layout}
      data-small={small || undefined}
      data-placed={shape && (total || holds || rows > 1) ? true : undefined}
      data-drag={handles || undefined}
      data-live={onPlay ? true : undefined}
      data-grown={grown.grow > 1 || undefined}
      style={vars({
        '--z-fan-w': `${stood && shape ? shape.w : w}px`,
        '--z-card-w': size ? `${size}px` : undefined,
        '--z-hand-h': `${base * ratio + 18}px`,
        '--z-n': Math.max(1, total - 1),
        height: shape && (total || holds || rows > 1) ? `${height + 18}px` : undefined,
      })}
      onKeyDown={key}
      onFocus={(e) => {
        const i = indexOf(e.target);
        if (i < 0) return;
        setFocus(ids[i]);
        if (
          onAim &&
          ref.current?.contains(e.relatedTarget as Node) &&
          (e.target as HTMLElement).matches(':focus-visible')
        )
          tell(i);
      }}
      onBlur={() => onAim && tell(-1)}
      {...pointer}
    >
      {cards.map((c, i) => {
        const ok = can(i);
        const flying = sent && sent.id === ids[i] && sent.seq === seq;
        const last = !shape || i === n - 1 || shape.at[i + 1]?.row !== shape.at[i].row;
        return (
          <Face
            key={`${deal ?? ''}${ids[i]}`}
            card={c as PlayingCard | null}
            own={faces}
            small={small}
            onClick={onPlay && c != null ? () => press(i) : undefined}
            disabled={playable ? !ok : undefined}
            selected={
              c == null ? undefined : confirm && !choosing ? lifted === ids[i] : selected?.(c, i)
            }
            mark={c != null ? mark?.(c, i) : undefined}
            style={place(i)}
            more={{
              'data-card': ids[i],
              'data-sent': flying || undefined,
              'data-aim': aim === i && ok ? true : undefined,
              'data-open': last || undefined,
              'data-covered':
                (!last && shape && shape.at[i + 1].x - shape.at[i].x < w * 0.85) || undefined,
              'data-under': (shape && shape.at[i].row < shape.rows - 1) || undefined,
              tabIndex: onPlay && c != null ? (i === stop ? 0 : -1) : undefined,
            }}
          />
        );
      })}
      {Array.from({ length: Math.max(0, slots) }, (_, k) => (
        <Face key={`slot${k}`} slot own={faces} small={small} style={place(n + k)} />
      ))}
      {!total && empty && <span className="z-empty">{empty}</span>}
    </div>
  );
}

const SIDES: Record<number, string[]> = {
  1: ['s'],
  2: ['s', 'n'],
  3: ['s', 'w', 'e'],
  4: ['s', 'w', 'n', 'e'],
};
const FROM: Record<string, [number, number]> = {
  s: [0, 90],
  n: [0, -70],
  w: [-80, 0],
  e: [80, 0],
};

/**
 * Cards played to the middle, each on its player's side. The viewer sits at
 * the bottom. Five to eight seats sit in two rows.
 */
export function Trick({
  plays,
  winner,
  tied,
  leading,
  turn,
  deep = 1,
  past,
  sweep,
  onSkip,
  hands,
  label = 'Trick',
  empty,
  className,
  children,
}: {
  plays: readonly TrickPlay[];
  winner?: Seat | null;
  /** Marks a finished trick nobody won. */
  tied?: boolean;
  /** The seat winning so far. */
  leading?: Seat | null;
  /** The seat to play next, whose place is marked. */
  turn?: Seat | null;
  /** The most cards one seat plays to a trick. Several cards of a seat overlap. */
  deep?: number;
  /** Fades a finished trick left on the table. */
  past?: boolean;
  /** Sweeps the cards toward the winner. */
  sweep?: boolean;
  /** Called when the trick is pressed, to hurry it along. */
  onSkip?: () => void;
  /** The places at the table, from the bottom clockwise, when they aren't the match's seats. */
  hands?: readonly TrickHand[];
  label?: string;
  empty?: ReactNode;
  className?: string;
  /** Something to show between the cards of a two-seat trick. */
  children?: ReactNode;
}) {
  const match = useContext(MatchContext);
  const ref = useRef<HTMLDivElement>(null);
  const count =
    hands?.length ?? match?.seats.length ?? Math.max(4, ...plays.map((p) => p.seat + 1));
  const around = ring(count);
  const sides = SIDES[count] ?? around?.map((p) => p.from);
  const local = match?.seats.filter((s) => s.local) ?? [];
  const me = hands ? 0 : local.length > 1 ? local[0].seat : (match?.me ?? 0);
  const side = (s: Seat) => sides?.[(s - me + count) % count];
  const name = (s: Seat) => (hands ?? match?.seats)?.[s]?.name ?? `Player ${s + 1}`;
  const color = (s: Seat) => hands?.[s]?.color ?? seatColor(s);
  const marked = !!useMarks(!hands && !!sides);
  const spot = (s: Seat): CSSProperties => {
    const at = around?.[(s - me + count) % count];
    const style = vars({ '--z-seat': color(s) });
    return at ? { ...style, gridArea: `${at.row} / ${at.col} / auto / span 2` } : style;
  };
  const over = winner != null || !!tied;
  const ids = plays.map((p) => p.card as string);
  const [first] = useState(() => (over ? ids.join() : ''));

  useCardMotion(ref, ids, '', {
    travels: false,
    gap: 140,
    deal: !first,
    enter: (el, delay) => {
      const id = el.dataset.card!;
      if (travel(id, el, 280)) return;
      const [dx, dy] = FROM[el.parentElement?.dataset.side ?? ''] ?? [0, 40];
      slide(el, dx, dy, 260, delay, true);
    },
  });

  useLayoutEffect(() => {
    const box = ref.current;
    if (!sweep || (winner == null && !tied) || !box) return;
    const all = [...box.querySelectorAll<HTMLElement>('.z-play[data-played]')];
    const to = all.find((p) => p.hasAttribute('data-won'))?.getBoundingClientRect();
    if (!to && !tied) return;
    sound('sweep');
    const [ox, oy] = FROM[(winner != null && side(winner)) || ''] ?? [0, 0];
    const mid = box.getBoundingClientRect();
    const runs = all.map((p) => {
      const r = p.getBoundingClientRect();
      // A tied trick gathers in the middle.
      const dx = to ? to.left - r.left : mid.left + mid.width / 2 - r.left - r.width / 2;
      const dy = to ? to.top - r.top : mid.top + mid.height / 2 - r.top - r.height / 2;
      return animate(
        p,
        [
          { translate: '0 0', opacity: 1 },
          { translate: `${dx}px ${dy}px`, opacity: 1, offset: 0.5 },
          { translate: `${dx + ox}px ${dy + oy}px`, opacity: 0, scale: '0.8' },
        ],
        280,
        0,
        'forwards',
      );
    });
    return () => {
      for (const a of runs) a?.cancel();
    };
  }, [sweep, winner, tied]);

  const open = (s: Seat) => !plays.some((p) => p.seat === s);
  const waits = turn != null && sides && open(turn) && !over ? turn : null;
  const piles = new Map<Seat, TrickPlay[]>();
  for (const p of plays) piles.set(p.seat, [...(piles.get(p.seat) ?? []), p]);
  const most = Math.max(deep, ...[...piles.values()].map((p) => p.length));
  const blank = !plays.length && empty;
  // A trick with something between its cards keeps a place for each seat.
  const places =
    children && sides
      ? sides.map((_, s) => s).filter(open)
      : waits !== null && !blank
        ? [waits]
        : [];
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    // biome-ignore lint/a11y/useKeyWithClickEvents: skipping is optional and the wait is short
    <div
      ref={ref}
      role="group"
      aria-label={label}
      aria-live="polite"
      className={cx('z-trick', className)}
      data-sides={sides ? count : undefined}
      data-past={past || undefined}
      data-between={children ? true : undefined}
      data-skip={onSkip ? true : undefined}
      data-deep={most > 1 || undefined}
      style={most > 1 ? vars({ '--z-fan': Math.min(0.8, (most - 1) * 0.4) }) : undefined}
      onClick={onSkip}
    >
      {blank && <span className="z-empty">{empty}</span>}
      {children && <div className="z-between">{children}</div>}
      {[...piles.values()].map((pile) => {
        const p = pile[0];
        const won = winner === p.seat;
        const leads = !over && leading === p.seat;
        return (
          <div
            key={`${p.seat}${p.card}`}
            className="z-play"
            data-played
            data-side={side(p.seat)}
            data-won={won || undefined}
            data-lost={(over && !won) || undefined}
            data-leading={leads || undefined}
            data-next={(most > 1 && turn === p.seat && !over) || undefined}
            style={
              pile.length > 1
                ? { ...spot(p.seat), ...vars({ '--z-gaps': pile.length - 1 }) }
                : spot(p.seat)
            }
          >
            {pile.map((q, i) => (
              <Face
                key={`${i}${q.card}`}
                card={q.card}
                faceDown={!!q.down || undefined}
                label={`${name(q.seat)}: ${typeof q.down === 'string' ? q.down : q.down ? 'Face-down card' : cardName(q.card)}${i < pile.length - 1 ? '' : won ? ', wins' : leads ? ', winning' : ''}`}
                more={{ 'data-card': q.card, 'data-under': i < pile.length - 1 || undefined }}
                style={i ? vars({ '--z-i': i }) : undefined}
              />
            ))}
            <span className="z-play-name" aria-hidden="true" data-marked={marked || undefined}>
              {marked ? (
                <>
                  <Emblem seat={p.seat} />
                  {won ? '★' : ''}
                </>
              ) : (
                <>
                  {won ? '★ ' : ''}
                  {name(p.seat)}
                </>
              )}
            </span>
          </div>
        );
      })}
      {places.map((s) => (
        <div
          key={`place${s}`}
          className="z-play"
          data-wait={s === waits || undefined}
          data-side={side(s)}
          aria-hidden="true"
          style={spot(s)}
        >
          <Face slot />
          <span className="z-play-name" data-marked={marked || undefined}>
            {marked ? <Emblem seat={s} /> : name(s)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The surface cards are played on. It keeps its height between turns. */
export function CardTable({
  label = 'Table',
  steady,
  className,
  children,
}: {
  label?: string;
  /** Keeps room for a trick at this table, so the hand below stays put between phases. */
  steady?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section
      className={cx('z-table', className)}
      aria-label={label}
      data-steady={steady || undefined}
    >
      {children}
    </section>
  );
}

/** A line of facts above a table, spread to both ends. */
export function TableBar({ className, children }: { className?: string; children?: ReactNode }) {
  return <div className={cx('z-bar', className)}>{children}</div>;
}

/**
 * Cards or tiles laid face up on the table, such as discards or melds. Give
 * groups to set melds apart. New cards slide in from where they were.
 */
export function Spread<T extends string = PlayingCard>({
  cards,
  faces,
  mark,
  size,
  deal,
  label,
  className,
}: {
  cards: readonly (T | null)[] | readonly (readonly (T | null)[])[];
  faces?: CardFaces<T>;
  /** Points cards out, such as the latest discard. Text is added to the card's name. */
  mark?: (card: T, index: number) => boolean | string | undefined;
  /** Card width in pixels. Stylesheets may set `--z-card-w` instead. */
  size?: number;
  /** A new value starts the spread over. */
  deal?: string | number;
  label?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const grouped = cards.length > 0 && Array.isArray(cards[0]);
  const groups = (grouped ? cards : [cards]) as readonly (readonly (T | null)[])[];
  const flat = groups.flat();
  const ids = keysOf(flat);
  useCardMotion(ref, ids, '', {
    round: deal,
    deal: false,
    copies: true,
    gap: 60,
    enter: (el, delay) => {
      animate(
        el,
        [
          { translate: '0 -14px', scale: '1.25', opacity: 0 },
          { translate: '0 0', scale: '1', opacity: 1 },
        ],
        240,
        delay,
      );
    },
  });
  let i = 0;
  const draw = (c: T | null) => {
    const at = i++;
    return (
      <Face
        key={`${deal ?? ''}${ids[at]}`}
        card={c as PlayingCard | null}
        own={faces}
        small
        mark={c != null ? mark?.(c, at) : undefined}
        more={{ 'data-card': ids[at] }}
      />
    );
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx('z-spread', className)}
      data-grouped={grouped || undefined}
      style={vars({ '--z-card-w': size ? `${size}px` : undefined })}
    >
      {grouped
        ? groups.map((g, k) => (
            <span key={k} className="z-spread-group">
              {g.map(draw)}
            </span>
          ))
        : flat.map(draw)}
    </div>
  );
}
