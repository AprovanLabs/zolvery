import { type ReactNode, useRef } from 'react';
import type { Seat } from '../api';
import { cardName, type PlayingCard } from '../play/cards';
import { cx, seatColor, vars } from './base';
import { Face } from './face';
import { keysOf, useCardMotion } from './motion';

export interface CardGroup {
  /** One card, or several that belong together and overlap. */
  cards: readonly PlayingCard[];
  selected?: boolean;
  /** Fades a group that can't be used now. */
  dim?: boolean;
  /** Points a group out, as one just played. */
  mark?: boolean;
  /** A short tag on the group, such as its total. */
  tag?: ReactNode;
  /** Colors the tag for a seat. */
  seat?: Seat;
  label?: string;
}

/**
 * Cards laid out on the table to be picked, one by one or in groups that stay
 * together, as in fishing and rummy games. Without `onPick` it only shows.
 */
export function CardField({
  groups,
  onPick,
  size,
  deal,
  label = 'Table cards',
  empty,
  className,
}: {
  groups: readonly CardGroup[];
  onPick?: (index: number) => void;
  /** Card width in pixels. Crowded fields shrink by themselves. */
  size?: number;
  /** A new value deals every card in again. */
  deal?: string | number;
  label?: string;
  empty?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ids = keysOf(groups.flatMap((g) => g.cards));
  const w = size ?? (groups.length > 10 ? 44 : groups.length > 6 ? 52 : 62);
  useCardMotion(ref, ids, `${w}`, { round: deal, deal: false, copies: true });
  let at = 0;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx('z-cardfield', className)}
      style={vars({ '--z-field-w': `${w}px` })}
    >
      {groups.map((g, i) => {
        const keys = ids.slice(at, at + g.cards.length);
        at += g.cards.length;
        const name = g.label ?? g.cards.map(cardName).join(', ');
        const props = {
          className: 'z-cardgroup',
          'aria-label': name,
          'data-selected': g.selected || undefined,
          'data-dim': g.dim || undefined,
          'data-mark': g.mark || undefined,
          style: vars({ '--z-seat': g.seat === undefined ? undefined : seatColor(g.seat) }),
        };
        const body = (
          <>
            {g.cards.map((c, k) => (
              <Face key={keys[k]} card={c} more={{ 'data-card': keys[k], 'aria-hidden': true }} />
            ))}
            {g.tag != null && <b className="z-cardgroup-tag">{g.tag}</b>}
          </>
        );
        return onPick ? (
          <button
            key={`${deal ?? ''}${keys[0]}`}
            type="button"
            aria-pressed={!!g.selected}
            onClick={() => onPick(i)}
            {...props}
          >
            {body}
          </button>
        ) : (
          <span key={`${deal ?? ''}${keys[0]}`} role="img" {...props}>
            {body}
          </span>
        );
      })}
      {!groups.length && empty && <span className="z-empty">{empty}</span>}
    </div>
  );
}
