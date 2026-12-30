import { type KeyboardEvent, type ReactNode, useContext } from 'react';
import type { Seat } from '../api';
import {
  cardName,
  isRed,
  type Play,
  type PlayingCard,
  rankLabel,
  type Suit,
  suitOf,
} from '../play/cards';
import { MatchContext } from '../view/context';
import { cx, Piece, seatColor, vars } from './base';

// Drawn suits look the same on every device and never turn into emoji.
const SHAPES: Record<Suit, string> = {
  H: 'M12 21C5 15.5 2 12.3 2 8.3 2 5.3 4.3 3 7.2 3c2 0 3.8 1.1 4.8 2.8C13 4.1 14.8 3 16.8 3 19.7 3 22 5.3 22 8.3c0 4-3 7.2-10 12.7z',
  D: 'M12 2l8 10-8 10-8-10z',
  S: 'M12 2c5 5 10 8 10 12.3 0 2.7-2 4.7-4.6 4.7-1.6 0-3-.7-4-1.9.2 2 .9 3.6 2.1 4.9h-7c1.2-1.3 1.9-2.9 2.1-4.9-1 1.2-2.4 1.9-4 1.9C4 19 2 17 2 14.3 2 10 7 7 12 2z',
  C: 'M12 2a5 5 0 0 1 4.3 7.6A5 5 0 1 1 13.3 16c.2 2.6.9 4.5 2.2 6h-7c1.3-1.5 2-3.4 2.2-6A5 5 0 1 1 7.7 9.6 5 5 0 0 1 12 2z',
};

function SuitMark({ suit }: { suit: Suit }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={SHAPES[suit]} fill="currentColor" />
    </svg>
  );
}

/** A card. Give `card` for a playing card (`null` is face down) or children for your own. */
export function Card({
  card,
  faceDown,
  small,
  label,
  children,
  ...piece
}: Piece & {
  card?: PlayingCard | null;
  faceDown?: boolean;
  small?: boolean;
  label?: string;
  children?: ReactNode;
}) {
  const down = faceDown || card === null;
  const face = down ? null : card;
  return (
    <Piece
      base="z-card"
      label={label ?? (down ? 'Face-down card' : face ? cardName(face) : undefined)}
      data-down={down || undefined}
      data-face={card !== undefined || undefined}
      data-red={(face && isRed(face)) || undefined}
      data-small={small || undefined}
      {...piece}
    >
      {down ? null : face ? (
        <>
          <span className="z-card-corner">
            <b data-ten={face[0] === 'T' || undefined}>{rankLabel(face)}</b>
            <SuitMark suit={suitOf(face)} />
          </span>
          <span className="z-card-pip">
            <SuitMark suit={suitOf(face)} />
          </span>
        </>
      ) : (
        children
      )}
    </Piece>
  );
}

function arrows(e: KeyboardEvent<HTMLElement>) {
  const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!by) return;
  const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const next = list[list.indexOf(e.target as HTMLButtonElement) + by];
  if (next) {
    e.preventDefault();
    next.focus();
  }
}

type Test = (card: PlayingCard, index: number) => boolean;

/** A hand of cards. Without `onPlay` it is read-only. */
export function Hand({
  cards,
  onPlay,
  playable,
  selected,
  layout = 'fan',
  small,
  label = 'Your hand',
  empty,
  className,
}: {
  cards: readonly PlayingCard[];
  onPlay?: (card: PlayingCard, index: number) => void;
  /** Cards that fail this are disabled. */
  playable?: Test;
  selected?: Test;
  /** `fan` overlaps cards on one row. `row` spaces them and wraps. */
  layout?: 'fan' | 'row';
  small?: boolean;
  label?: string;
  empty?: ReactNode;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      role="group"
      aria-label={label}
      className={cx('z-hand', className)}
      data-layout={layout}
      data-small={small || undefined}
      style={vars({ '--z-n': Math.max(1, cards.length - 1) })}
      onKeyDown={arrows}
    >
      {cards.length
        ? cards.map((c, i) => (
            <Card
              key={`${c}${i}`}
              card={c}
              small={small}
              onClick={onPlay && (() => onPlay(c, i))}
              disabled={playable ? !playable(c, i) : undefined}
              selected={selected?.(c, i)}
            />
          ))
        : empty && <span className="z-empty">{empty}</span>}
    </div>
  );
}

const SIDES: Record<number, string[]> = {
  1: ['s'],
  2: ['s', 'n'],
  3: ['s', 'w', 'e'],
  4: ['s', 'w', 'n', 'e'],
};

/** Cards played to the middle, each on its player's side. The viewer sits at the bottom. */
export function Trick({
  plays,
  winner,
  label = 'Trick',
  empty,
  className,
}: {
  plays: readonly Play[];
  winner?: Seat | null;
  label?: string;
  empty?: ReactNode;
  className?: string;
}) {
  const match = useContext(MatchContext);
  const count = match?.seats.length ?? Math.max(4, ...plays.map((p) => p.seat + 1));
  const sides = SIDES[count];
  const me = match?.me ?? 0;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      role="group"
      aria-label={label}
      aria-live="polite"
      className={cx('z-trick', className)}
      data-sides={sides ? count : undefined}
    >
      {!plays.length && empty && <span className="z-empty">{empty}</span>}
      {plays.map((p) => {
        const name = match?.seats[p.seat]?.name ?? `Player ${p.seat + 1}`;
        const won = winner === p.seat;
        return (
          <div
            key={p.seat}
            className="z-play"
            data-side={sides?.[(p.seat - me + count) % count]}
            data-won={won || undefined}
            data-lost={(winner != null && !won) || undefined}
            style={vars({ '--z-seat': seatColor(p.seat) })}
          >
            <Card card={p.card} label={`${name}: ${cardName(p.card)}${won ? ', wins' : ''}`} />
            <span className="z-play-name" aria-hidden="true">
              {won ? '★ ' : ''}
              {name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
