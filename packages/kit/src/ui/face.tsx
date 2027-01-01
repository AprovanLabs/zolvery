import type { CSSProperties, ReactNode } from 'react';
import { cardName, isRed, type PlayingCard, rankLabel, type Suit, suitOf } from '../play/cards';
import { cx, Piece } from './base';
import type { Material } from './sounds';

// Drawn suits look the same on every device and never turn into emoji.
const SHAPES: Record<Suit, string> = {
  H: 'M12 21C5 15.5 2 12.3 2 8.3 2 5.3 4.3 3 7.2 3c2 0 3.8 1.1 4.8 2.8C13 4.1 14.8 3 16.8 3 19.7 3 22 5.3 22 8.3c0 4-3 7.2-10 12.7z',
  D: 'M12 1.5c2.4 3.8 5.2 7.3 8.5 10.5-3.3 3.2-6.1 6.7-8.5 10.5C9.6 18.7 6.8 15.2 3.5 12 6.8 8.8 9.6 5.3 12 1.5z',
  S: 'M12 2c5 5 10 8 10 12.3 0 2.7-2 4.7-4.6 4.7-1.6 0-3-.7-4-1.9.2 2 .9 3.6 2.1 4.9h-7c1.2-1.3 1.9-2.9 2.1-4.9-1 1.2-2.4 1.9-4 1.9C4 19 2 17 2 14.3 2 10 7 7 12 2z',
  C: 'M12 2a5 5 0 0 1 4.3 7.6A5 5 0 1 1 13.3 16c.2 2.6.9 4.5 2.2 6h-7c1.3-1.5 2-3.4 2.2-6A5 5 0 1 1 7.7 9.6 5 5 0 0 1 12 2z',
};

/** A suit drawn in its color, the size of the text around it. */
export function SuitMark({ suit, className }: { suit: Suit; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cx('z-suit', className)}
      data-red={isRed(suit) || undefined}
    >
      <path d={SHAPES[suit]} fill="currentColor" />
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
