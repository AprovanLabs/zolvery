import type { PieceLayer } from 'zolvery';
import { ART, NAMES } from './art';

export { NAMES };

function shape({ d, rect, circle, stroke }: PieceLayer, key: number, className?: string) {
  const line = stroke ? { fill: 'none', strokeWidth: stroke } : {};
  if (rect) {
    const [x, y, width, height, rx] = rect;
    return <rect key={key} {...{ x, y, width, height, rx, className, ...line }} />;
  }
  if (circle) {
    const [cx, cy, r] = circle;
    return <circle key={key} {...{ cx, cy, r, className, ...line }} />;
  }
  return <path key={key} d={d} className={className} {...line} />;
}

/** A chess piece. `piece` is a kind from 1 to 6, plus 8 for black. */
export function ChessPiece({ piece }: { piece: number }) {
  const art = ART[NAMES[piece & 7]];
  const black = (piece & 8) !== 0;
  return (
    <svg
      className="c-piece"
      viewBox="0 0 100 100"
      data-black={black || undefined}
      aria-hidden="true"
    >
      <g className="c-body">{art.map((l, i) => (l.paint ? null : shape(l, i)))}</g>
      {art.map((l, i) =>
        !l.paint || (l.paint === 'seam' && !black)
          ? null
          : shape(l, i, l.stroke ? 'c-line' : 'c-dot'),
      )}
    </svg>
  );
}
