import {
  Children,
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
} from 'react';
import { cardName, type PlayingCard } from '../play/cards';
import { cx, vars } from './base';
import { Face } from './face';
import { keysOf, useCardMotion } from './motion';

interface Shared {
  /** Set while cards are dragged, so the press that ends it is ignored. */
  dragged: { current: boolean };
  /** Piles that handle the start and end of a drag apart from presses. */
  grabs: WeakMap<Element, (index: number | null) => void>;
}
const PilesContext = createContext<Shared | null>(null);

const pilesIn = (box: Element) => [...box.querySelectorAll<HTMLElement>('.z-pile')];

/**
 * Lays piles out side by side and sizes their cards to fit. Arrow keys move
 * between piles, and cards can be dragged from one pile to another.
 */
export function Piles({
  columns,
  label = 'Cards',
  className,
  children,
}: {
  /** Piles per row. Defaults to one row holding them all. */
  columns?: number;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shared = useRef<Shared>({ dragged: { current: false }, grabs: new WeakMap() }).current;
  const drag = useRef<{
    id: number;
    from: HTMLElement;
    card: HTMLElement;
    ghost: HTMLElement | null;
    x: number;
    y: number;
    over: HTMLElement | null;
  } | null>(null);

  const key = (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    const here = (e.target as Element).closest<HTMLElement>('.z-pile');
    if (!d || !here || !ref.current) return;
    const mid = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top];
    };
    const [x, y] = mid(here);
    let best: HTMLElement | null = null;
    let score = Infinity;
    for (const p of pilesIn(ref.current)) {
      if (p === here || !p.matches('button')) continue;
      const [px, py] = mid(p);
      const along = (px - x) * d[0] + (py - y) * d[1];
      const across = Math.abs((px - x) * d[1]) + Math.abs((py - y) * d[0]);
      if (along < 4) continue;
      const s = along + across * 3;
      if (s < score) [best, score] = [p, s];
    }
    e.preventDefault();
    best?.focus();
  };

  const target = (x: number, y: number) => {
    let hit: HTMLElement | null = null;
    let gap = Infinity;
    for (const p of pilesIn(ref.current!)) {
      const r = p.getBoundingClientRect();
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const g = dx + dy;
      if (g < 24 && g < gap) [hit, gap] = [p, g];
    }
    return hit;
  };
  const finish = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.ghost) return d;
    d.ghost.remove();
    d.over?.removeAttribute('data-over');
    for (const c of d.from.querySelectorAll('[data-lifted]')) c.removeAttribute('data-lifted');
    return d;
  };
  const press = (el: HTMLElement) =>
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

  const drop = (from: HTMLElement) => {
    const grab = shared.grabs.get(from);
    if (grab) grab(null);
    else if (from.getAttribute('aria-pressed') === 'true') press(from);
  };

  const count = columns ?? Children.toArray(children).length;
  return (
    <PilesContext.Provider value={shared}>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
      <div
        ref={ref}
        role="group"
        aria-label={label}
        className={cx('z-piles', className)}
        style={vars({ '--z-cols': Math.max(1, count) })}
        onKeyDown={key}
        onPointerDown={(e: PointerEvent) => {
          shared.dragged.current = false;
          const card = (e.target as Element).closest<HTMLElement>('[data-card]');
          const from = card?.closest<HTMLElement>('button.z-pile[data-movable]');
          if (!card || !from || e.button !== 0) return;
          drag.current = {
            id: e.pointerId,
            from,
            card,
            ghost: null,
            x: e.clientX,
            y: e.clientY,
            over: null,
          };
        }}
        onPointerMove={(e: PointerEvent) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.ghost) {
            if (Math.hypot(dx, dy) < 10) return;
            shared.dragged.current = true;
            ref.current!.setPointerCapture?.(e.pointerId);
            const all = [...d.from.querySelectorAll<HTMLElement>('[data-card]')];
            const spread = d.from.dataset.spread === 'down';
            const taken = spread ? all.slice(all.indexOf(d.card)) : all.slice(-1);
            const r = taken[0].getBoundingClientRect();
            const ghost = document.createElement('div');
            ghost.className = 'z-ghost';
            ghost.setAttribute('aria-hidden', 'true');
            ghost.style.cssText = `left:${r.left}px;top:${r.top}px;--z-card-w:${r.width}px`;
            for (const c of taken) {
              const copy = c.cloneNode(true) as HTMLElement;
              copy.style.cssText = `position:absolute;left:0;top:${c.getBoundingClientRect().top - r.top}px`;
              copy.removeAttribute('data-card');
              copy.removeAttribute('data-selected');
              ghost.appendChild(copy);
              c.setAttribute('data-lifted', '');
            }
            document.body.appendChild(ghost);
            d.ghost = ghost;
            const grab = shared.grabs.get(d.from);
            if (grab) grab(Number(d.card.dataset.i));
            else if (d.from.getAttribute('aria-pressed') !== 'true') {
              if (d.from.hasAttribute('data-target')) {
                const held = ref.current!.querySelector<HTMLElement>(
                  '.z-pile[aria-pressed="true"]',
                );
                if (held) press(held);
                setTimeout(() => press(spread ? d.card : d.from));
              } else press(spread ? d.card : d.from);
            }
          }
          d.ghost.style.translate = `${dx}px ${dy}px`;
          const over = target(e.clientX, e.clientY);
          if (over !== d.over) {
            d.over?.removeAttribute('data-over');
            over?.setAttribute('data-over', '');
            d.over = over;
          }
        }}
        onPointerUp={() => {
          const d = finish();
          if (!d?.ghost) return;
          if (d.over && d.over !== d.from && d.over.hasAttribute('data-target')) press(d.over);
          else drop(d.from);
        }}
        onPointerCancel={() => {
          const d = finish();
          if (d?.ghost) drop(d.from);
        }}
      >
        {children}
      </div>
    </PilesContext.Provider>
  );
}

/**
 * A pile of cards, the last on top. `spread="down"` fans them into a column
 * and `spread="right"` into a row.
 * Give `count` for a face-down stock. Piles work with `useMove`.
 */
export function Pile({
  cards = [],
  count,
  spread,
  onPick,
  onQuick,
  onGrab,
  selected,
  target,
  disabled,
  movable,
  note,
  label = 'Pile',
  className,
  children,
}: {
  /** Bottom card first. Null is face down. */
  cards?: readonly (PlayingCard | null)[];
  /** Draws that many face-down cards when `cards` is empty. */
  count?: number;
  /** `down` shows every card in a column, `right` in a row. */
  spread?: 'down' | 'right';
  /** Hears the index of the card pressed, or -1 for an empty pile. */
  onPick?: (index: number) => void;
  /** Hears a double press, such as to send a card home. */
  onQuick?: (index: number) => void;
  /**
   * Hears the index of a card when a drag starts, and null when it is let go
   * outside every target. Mark the targets it may go to. Without this, a drag
   * presses the pile to select it.
   */
  onGrab?: (index: number | null) => void;
  /** True selects the top card. A number selects that card and those on it. */
  selected?: boolean | number;
  /** Marks a pile the selected cards may go to. */
  target?: boolean;
  disabled?: boolean;
  /** Whether cards can be dragged away. Defaults to true unless `disabled`. */
  movable?: boolean;
  /** Short text under the pile, such as a count. */
  note?: ReactNode;
  label?: string;
  className?: string;
  /** Shown in the empty place. */
  children?: ReactNode;
}) {
  const shared = useContext(PilesContext);
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!shared || !el) return;
    if (onGrab) shared.grabs.set(el, onGrab);
    else shared.grabs.delete(el);
  });
  const n = cards.length || count || 0;
  const down = spread === 'down';
  const fanned = !!spread;
  const shown: { c: PlayingCard | null; i: number }[] = cards.length
    ? fanned
      ? cards.map((c, i) => ({ c, i }))
      : [{ c: cards[cards.length - 1], i: cards.length - 1 }]
    : n
      ? [{ c: null, i: n - 1 }]
      : [];
  const ids = keysOf(shown.map(({ c }) => c));
  useCardMotion(ref, ids, '', { deal: false });
  const from = typeof selected === 'number' ? selected : selected ? n - 1 : Infinity;
  const top = cards[cards.length - 1];
  const what = !n
    ? 'empty'
    : fanned
      ? cards.flatMap((c) => (c ? [cardName(c)] : [])).join(', ') || `${n} face down`
      : top
        ? cardName(top)
        : `${n} card${n === 1 ? '' : 's'}`;
  const at = (e: MouseEvent) => {
    const c = (e.target as Element).closest<HTMLElement>('[data-i]');
    return c ? Number(c.dataset.i) : n - 1;
  };
  const props = {
    ref: ref as any,
    className: cx('z-pile', className),
    'aria-label': `${label}: ${what}${target ? ', move here' : ''}`,
    'data-spread': spread,
    'data-target': target || undefined,
    'data-deep': (!fanned && n > 1) || undefined,
    style: vars({ '--z-n': Math.max(0, shown.length - 1) }),
  };
  const body = (
    <>
      <span className="z-stack">
        {shown.length ? (
          shown.map(({ c, i }, k) => (
            <Face
              key={ids[k]}
              card={c}
              selected={i >= from || undefined}
              style={vars({ '--i': k })}
              more={{ 'data-card': ids[k], 'data-i': i, 'data-across': down || undefined }}
            />
          ))
        ) : (
          <Face slot>{children}</Face>
        )}
      </span>
      {note !== undefined && <small className="z-pile-note">{note}</small>}
    </>
  );
  if (!onPick)
    return (
      <span role="img" {...props}>
        {body}
      </span>
    );
  return (
    <button
      type="button"
      {...props}
      aria-pressed={selected === undefined ? undefined : !!selected || selected === 0}
      aria-disabled={disabled || undefined}
      data-movable={((movable ?? !disabled) && n > 0) || undefined}
      onClick={(e) => {
        if (shared?.dragged.current && e.detail > 0) {
          shared.dragged.current = false;
          return;
        }
        if (!disabled) onPick(at(e));
      }}
      onDoubleClick={onQuick && ((e) => onQuick(at(e)))}
    >
      {body}
    </button>
  );
}
