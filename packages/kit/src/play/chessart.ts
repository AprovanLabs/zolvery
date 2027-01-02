// The drawings of the chess pieces, copied from games/chess/art.ts.
import type { PieceArt, PieceLayer } from '../widget';
import type { ChessKind } from './chess';

const path = (d: string): PieceLayer => ({ d });
const rect = (x: number, y: number, w: number, h: number, r: number): PieceLayer => ({
  rect: [x, y, w, h, r],
});
const circle = (x: number, y: number, r: number): PieceLayer => ({ circle: [x, y, r] });

/** `body` runs back to front. `seams` show only on black pieces, since white ones show their outlines. */
const piece = (
  body: PieceLayer[],
  { lines, seams = '', dot }: { lines?: string; seams?: string; dot?: [number, number] },
): PieceArt => [
  ...body,
  rect(25, 77, 50, 12, 5),
  { d: `M32 80H68${seams}`, paint: 'seam', stroke: 3.5 },
  ...(lines ? [{ d: lines, paint: 'detail', stroke: 4.5 } as const] : []),
  ...(dot ? [{ circle: [dot[0], dot[1], 3.6], paint: 'detail' } as PieceLayer] : []),
];

/**
 * The drawing of each chess piece, for the `art` of a mini view or widget.
 * Name a piece by its kind and give it the tone `light` or `dark`.
 */
export const CHESS_ART: Record<ChessKind, PieceArt> = {
  pawn: piece(
    [
      path('M42 48C42 61 37 69 31 77H69C63 69 58 61 58 48Z'),
      rect(35, 43, 30, 9, 4.5),
      circle(50, 30, 13),
    ],
    { seams: 'M40 47.5H60' },
  ),
  knight: piece(
    [
      path(
        'M31 77C31 65 41 59 46 48C40 50 35 56 29 57C23 58 19 53 21 48C24 41 31 32 36 26L37 14L47 20C65 20 76 35 76 55C76 64 74 71 72 77Z',
      ),
    ],
    { lines: 'M55 29C63 34 67 44 67 60', dot: [39, 34] },
  ),
  bishop: piece(
    [
      path('M42 58C42 66 38 72 32 77H68C62 72 58 66 58 58Z'),
      circle(50, 14, 5),
      path('M50 21C60 29 67 37 67 45C67 51 63 55 59 57H41C37 55 33 51 33 45C33 37 40 29 50 21Z'),
      rect(36, 56, 28, 9, 4.5),
    ],
    { lines: 'M57 34L49 44', seams: 'M41 60.5H59' },
  ),
  rook: piece(
    [path('M37 40L34 77H66L63 40Z'), path('M28 19H39V28H45V19H55V28H61V19H72V35L64 43H36L28 35Z')],
    { seams: 'M38 42H62' },
  ),
  queen: piece(
    [
      path('M35 70L22 31L39 46L50 22L61 46L78 31L65 70Z'),
      circle(21, 27, 5.5),
      circle(50, 17, 5.5),
      circle(79, 27, 5.5),
      rect(32, 68, 36, 9, 4.5),
    ],
    { seams: 'M37 70H63' },
  ),
  king: piece(
    [
      { d: 'M50 9V30M41 18H59', stroke: 7 },
      path('M50 41C45 30 23 30 23 46C23 56 32 61 35 70H65C68 61 77 56 77 46C77 30 55 30 50 41Z'),
      rect(32, 68, 36, 9, 4.5),
    ],
    { lines: 'M50 44V58', seams: 'M37 70H63' },
  ),
};
