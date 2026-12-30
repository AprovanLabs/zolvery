import { Token } from 'zolvery';

export const NAMES = ['', 'Soldier', 'Guard', 'Elephant', 'Horse', 'Cannon', 'Chariot', 'General'];
export const SIDES = ['Red', 'Black'];

/** How each piece moves, in a few words. */
export const HOW = [
  '',
  'One step forward, and sideways across the river.',
  'One step diagonally, inside the palace.',
  'Two steps diagonally. Never crosses the river.',
  'Moves in an L. A piece beside it blocks the way.',
  'Slides straight. Jumps one piece to capture.',
  'Any distance in a straight line.',
  'One step straight, inside the palace.',
];

const HANZI = ['兵仕相傌炮俥帥', '卒士象馬砲車將'];
export const GUIDE = [7, 6, 5, 4, 3, 2, 1];

// Silhouettes on a 100 by 100 disc. `cut` carves details back out.
const ART: { fill: string; cut?: string }[] = [
  { fill: '' },
  // Soldier: a pawn.
  {
    fill: 'M50 23a12.5 12.5 0 1 1 0 25a12.5 12.5 0 0 1 0-25zM37 49h26v7H37zM43 54h14c0 8 4 13 10 17v6H33v-6c6-4 10-9 10-17z',
  },
  // Guard: a shield.
  {
    fill: 'M50 21c9 6 17 8 25 8v18c0 16-10 26-25 33C35 73 25 63 25 47V29c8 0 16-2 25-8z',
    cut: 'M50 32v35M37 45h26',
  },
  // Elephant.
  {
    fill: 'M41 31c5-6 13-6 18 0c9-8 25-5 25 11c0 13-7 22-15 22c-3 0-6-1-8-3l-4 5v7c0 4 4 5 6 2l6 4c-6 9-23 7-23-6v-7l-7-5c-2 2-5 3-8 3c-8 0-15-9-15-22c0-16 16-19 25-11z',
    cut: 'M36 38c-4 6-4 12 0 17M64 38c4 6 4 12 0 17M45 46v1.5M55 46v1.5',
  },
  // Horse.
  {
    fill: 'M34 79c0-12 8-18 12-27c-5 2-9 7-15 8c-6 1-9-4-7-9c3-7 10-15 15-20l1-12l9 6c17 1 27 14 27 32c0 9-2 16-4 22z',
    cut: 'M41 38v1M58 34c7 6 10 15 10 28',
  },
  // Cannon.
  {
    fill: 'M24 48L70 26l7 14L32 66c-9 4-16-13-8-18zM68 24l7-4l11 21l-7 4zM46 51a14 14 0 1 1 0 28a14 14 0 0 1 0-28zM30 62l-10 16h13l6-12z',
    cut: 'M46 61.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 0 1 0-7z',
  },
  // Chariot: a tower, the piece newcomers know for moving straight.
  {
    fill: 'M28 22h11v9h6v-9h10v9h6v-9h11v18l-7 7l2 21l6 5v6H27v-6l6-5l2-21l-7-7z',
    cut: 'M38 45h24M37 68h26',
  },
  // General: a crown.
  {
    fill: 'M29 65L21 34l16 12l13-23l13 23l16-12l-8 31zM29 71h42v8H29z',
  },
];

/** A piece on its disc. `hanzi` shows the traditional character. */
export function Man({ piece, hanzi, size }: { piece: number; hanzi?: boolean; size?: number }) {
  const kind = piece & 7;
  const black = piece > 8;
  const art = ART[kind];
  return (
    <Token
      color={black ? 'dark' : 'light'}
      size={size}
      className={black ? 'x-man x-black' : 'x-man x-red'}
    >
      <svg viewBox={hanzi ? '0 0 100 100' : '7 9 86 86'} aria-hidden="true">
        {hanzi ? (
          <text x="50" y="52">
            {HANZI[black ? 1 : 0][kind - 1]}
          </text>
        ) : (
          <>
            <path d={art.fill} />
            {art.cut && <path className="x-cut" d={art.cut} />}
          </>
        )}
      </svg>
    </Token>
  );
}
