import type { ReactNode } from 'react';

export const NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

interface Shape {
  /** Filled shapes, back to front. */
  body: ReactNode;
  /** Details on either color. */
  lines?: string;
  /** Seams that only black pieces need, since white ones show their outlines. */
  seams?: string;
  dot?: [number, number];
}

const SHAPES: Shape[] = [
  { body: null },
  {
    body: (
      <>
        <path d="M42 48C42 61 37 69 31 77H69C63 69 58 61 58 48Z" />
        <rect x="35" y="43" width="30" height="9" rx="4.5" />
        <circle cx="50" cy="30" r="13" />
      </>
    ),
    seams: 'M40 47.5H60',
  },
  {
    body: (
      <path d="M31 77C31 65 41 59 46 48C40 50 35 56 29 57C23 58 19 53 21 48C24 41 31 32 36 26L37 14L47 20C65 20 76 35 76 55C76 64 74 71 72 77Z" />
    ),
    lines: 'M55 29C63 34 67 44 67 60',
    dot: [39, 34],
  },
  {
    body: (
      <>
        <path d="M42 58C42 66 38 72 32 77H68C62 72 58 66 58 58Z" />
        <circle cx="50" cy="14" r="5" />
        <path d="M50 21C60 29 67 37 67 45C67 51 63 55 59 57H41C37 55 33 51 33 45C33 37 40 29 50 21Z" />
        <rect x="36" y="56" width="28" height="9" rx="4.5" />
      </>
    ),
    lines: 'M57 34L49 44',
    seams: 'M41 60.5H59',
  },
  {
    body: (
      <>
        <path d="M37 40L34 77H66L63 40Z" />
        <path d="M28 19H39V28H45V19H55V28H61V19H72V35L64 43H36L28 35Z" />
      </>
    ),
    seams: 'M38 42H62',
  },
  {
    body: (
      <>
        <path d="M35 70L22 31L39 46L50 22L61 46L78 31L65 70Z" />
        <circle cx="21" cy="27" r="5.5" />
        <circle cx="50" cy="17" r="5.5" />
        <circle cx="79" cy="27" r="5.5" />
        <rect x="32" y="68" width="36" height="9" rx="4.5" />
      </>
    ),
    seams: 'M37 70H63',
  },
  {
    body: (
      <>
        <path d="M50 9V30M41 18H59" fill="none" strokeWidth="7" />
        <path d="M50 41C45 30 23 30 23 46C23 56 32 61 35 70H65C68 61 77 56 77 46C77 30 55 30 50 41Z" />
        <rect x="32" y="68" width="36" height="9" rx="4.5" />
      </>
    ),
    lines: 'M50 44V58',
    seams: 'M37 70H63',
  },
];

/** A chess piece. `piece` is a kind from 1 to 6, plus 8 for black. */
export function ChessPiece({ piece }: { piece: number }) {
  const { body, lines, seams, dot } = SHAPES[piece & 7];
  const black = (piece & 8) !== 0;
  return (
    <svg
      className="c-piece"
      viewBox="0 0 100 100"
      data-black={black || undefined}
      aria-hidden="true"
    >
      <g className="c-body">
        {body}
        <rect x="25" y="77" width="50" height="12" rx="5" />
      </g>
      {black && <path className="c-seam" d={`M32 80H68${seams ?? ''}`} />}
      {lines && <path className="c-line" d={lines} />}
      {dot && <circle className="c-dot" cx={dot[0]} cy={dot[1]} r="3.6" />}
    </svg>
  );
}
