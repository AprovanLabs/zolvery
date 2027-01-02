import type { CSSProperties, ReactNode } from 'react';
import { cardName, isRed, type PlayingCard, rankLabel, type Suit, suitOf } from '../play/cards';
import { SUIT_SHAPES } from '../play/suits';
import { cx, Piece } from './base';
import type { Material } from './sounds';

/** A suit drawn in its color, the size of the text around it. */
export function SuitMark({ suit, className }: { suit: Suit; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cx('z-suit', className)}
      data-red={isRed(suit) || undefined}
    >
      <path d={SUIT_SHAPES[suit]} fill="currentColor" />
    </svg>
  );
}

// Crowns for the court cards.
const CROWNS: Record<string, string> = {
  K: 'M3 17 2 6l5.5 5L12 3l4.5 8L22 6l-1 11zM3 19h18v3H3z',
  Q: 'M4 17 2.5 8.5 8 12l4-7 4 7 5.5-3.5L20 17zM4 19h16v3H4zM12 1.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  J: 'M4 3h16v8c0 6-4 9-8 11-4-2-8-5-8-11zm4 4v4h8V7z',
};

export type CardProps = Piece & {
  card?: PlayingCard | null;
  faceDown?: boolean;
  small?: boolean;
  label?: string;
  /** Draws the empty place where a card would go. */
  slot?: boolean;
  /** Points a card out, as one just received. Text is added to its name. */
  mark?: boolean | string;
  children?: ReactNode;
};

/** How a game's own cards or tiles look in a `<Hand>` or `<Spread>`. */
export interface CardFaces<T extends string = any> {
  /** What is drawn on one. */
  draw: (card: T) => ReactNode;
  /** What a screen reader says. */
  name: (card: T) => string;
  /** What a screen reader says for a face-down one. */
  back?: string;
  className?: string;
  /** Height divided by width on a rack. Defaults to 1.4. */
  ratio?: number;
  /** The narrowest a rack makes them before it starts another row, in pixels. */
  least?: number;
  /** What they sound like. Defaults to paper. */
  material?: Material;
}

export function Face({
  card,
  faceDown,
  small,
  label,
  slot,
  mark,
  children,
  more,
  style,
  own,
  ...piece
}: CardProps & {
  more?: Record<string, unknown>;
  style?: CSSProperties;
  /** Draws a game's own cards. */
  own?: CardFaces;
}) {
  const extra = { ...more, style };
  if (own) piece.className = cx(own.className ?? '', piece.className) || undefined;
  if (slot) {
    return (
      <Piece
        base="z-card"
        label={label}
        data-face
        data-small={small || undefined}
        {...piece}
        more={{ ...extra, 'data-slot': true, 'aria-hidden': label ? undefined : true }}
      >
        {children}
      </Piece>
    );
  }
  const down = faceDown || card === null;
  if (own) {
    const said = label ?? (down || !card ? (own.back ?? 'Face-down card') : own.name(card));
    return (
      <Piece
        base="z-card"
        label={typeof mark === 'string' ? `${said}, ${mark}` : said}
        data-down={down || undefined}
        data-face
        data-small={small || undefined}
        {...piece}
        more={{
          ...extra,
          'data-custom': true,
          'data-material': own.material,
          'data-mark': mark ? true : undefined,
        }}
      >
        {down || !card ? null : own.draw(card)}
      </Piece>
    );
  }
  const face = down ? null : card;
  const name = label ?? (down ? 'Face-down card' : face ? cardName(face) : undefined);
  const crown = face && CROWNS[face[0]];
  return (
    <Piece
      base="z-card"
      label={name && typeof mark === 'string' ? `${name}, ${mark}` : name}
      data-down={down || undefined}
      data-face={card !== undefined || undefined}
      data-red={(face && isRed(face)) || undefined}
      data-small={small || undefined}
      {...piece}
      more={{ ...extra, 'data-mark': mark ? true : undefined }}
    >
      {down ? null : face ? (
        <>
          <span className="z-card-corner">
            <b data-ten={face[0] === 'T' || undefined}>{rankLabel(face)}</b>
            <SuitMark suit={suitOf(face)} />
          </span>
          <span className="z-card-pip" data-court={crown ? face[0] : undefined}>
            {crown && (
              <svg viewBox="0 0 24 24" aria-hidden="true" className="z-crown">
                <path d={crown} fill="currentColor" fillRule="evenodd" />
              </svg>
            )}
            <SuitMark suit={suitOf(face)} />
          </span>
        </>
      ) : (
        children
      )}
    </Piece>
  );
}
