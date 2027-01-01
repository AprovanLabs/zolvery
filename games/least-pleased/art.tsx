// Drawings for Least Pleased on a 48 by 48 canvas.
import { Figure } from 'zolvery';

/** The seat color each of the three animals wears. */
export const SEATS = [0, 1, 2];

export type Mood = 'glad' | 'calm' | 'low';

const dot = (x: number, y: number, r = 1.6) =>
  `kM${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0z`;
const oval = (c: string, x: number, y: number, rx: number, ry = rx) =>
  `${c}M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0z`;

const eyes = (y: number, gap: number, mood: Mood) =>
  mood === 'glad'
    ? [`sM${24 - gap - 3} ${y + 1}q3-4.5 6 0M${24 + gap - 3} ${y + 1}q3-4.5 6 0`]
    : [dot(24 - gap, y), dot(24 + gap, y)];

const mouth = (y: number, mood: Mood, w = 4) =>
  mood === 'glad'
    ? `sM${24 - w} ${y - 1}q${w} 5 ${w * 2} 0`
    : mood === 'low'
      ? `sM${24 - w} ${y + 2}q${w} -4.5 ${w * 2} 0`
      : `sM${24 - w + 1} ${y}q${w - 1} 2 ${w * 2 - 2} 0`;

const brows = (y: number, gap: number, mood: Mood) =>
  mood === 'low' ? [`sM${24 - gap - 3} ${y + 1}l5-2.5M${24 + gap + 3} ${y + 1}l-5-2.5`] : [];

const FACES: ((m: Mood) => string[])[] = [
  // Duck
  (m) => [
    'sM24 10c-1-4 1-7 4-7M24 10c-2-3-5-4-7-3',
    oval('b', 24, 26, 17, 16),
    ...eyes(22, 7.5, m),
    ...brows(16, 7.5, m),
    m === 'low'
      ? 'gM14 33c0-5 5-6 10-6s10 1 10 6c-4-1-6 1-10 1s-6-2-10-1z'
      : m === 'glad'
        ? 'gM14 29c3 1 6-2 10-2s7 3 10 2c0 6-5 9-10 9s-10-3-10-9z'
        : 'gM14 31c0-3 5-4 10-4s10 1 10 4-5 5-10 5-10-2-10-5z',
    m === 'low' ? 'sM17 31.5q7-3 14 0' : m === 'glad' ? 'sM17 31q7 4 14 0' : 'sM17 31.5h14',
  ],
  // Turtle
  (m) => [
    'wM4 38C4 20 12 10 24 10s20 10 20 28z',
    'fM24 10v6M12 17l4 5M36 17l-4 5',
    oval('b', 24, 30, 15, 13),
    ...eyes(27, 6.5, m),
    ...brows(22, 6.5, m),
    mouth(35, m, 5),
  ],
  // Bear
  (m) => [
    oval('b', 11, 13, 7),
    oval('b', 37, 13, 7),
    oval('b', 24, 27, 18, 16),
    oval('p', 24, 33, 9, 7.5),
    ...eyes(23, 8, m),
    ...brows(17.5, 8, m),
    'kM21 29h6l-3 3z',
    mouth(35.5, m, 3.5),
  ],
  // Fox
  (m) => [
    'bM7 6l12 9h10l12-9 2 22c-3 8-12 14-19 15C17 42 8 36 5 28z',
    'pM5.5 28.5C13 27 20 30 24 36c4-6 11-9 18.5-7.5C39 36 31 42 24 43 17 42 9 36 5.5 28.5z',
    ...eyes(24, 8, m),
    ...brows(18.5, 8, m),
    dot(24, 34, 1.8),
    mouth(38.5, m, 3),
  ],
  // Goat
  (m) => [
    'wM17 14C16 8 12 4 7 4c3 3 4 7 4 12zM31 14c1-6 5-10 10-10-3 3-4 7-4 12z',
    'bM13 18L2 22c3 4 8 4 12 2zM35 18l11 4c-3 4-8 4-12 2z',
    'pM20 38l4 8 4-8z',
    'bM12 22c0-7 5-10 12-10s12 3 12 10c0 8-4 19-12 19S12 30 12 22z',
    ...eyes(23, 6, m),
    ...brows(18, 6, m),
    'kM22.5 29.5h3L24 31z',
    mouth(35, m, 3.5),
  ],
  // Rabbit
  (m) => [
    'bM14 22C10 12 11 3 15 3s7 8 7 17zM34 22c4-10 3-19-1-19s-7 8-7 17z',
    'fM16 9c0 3 1 6 2 8M32 9c0 3-1 6-2 8',
    oval('b', 24, 31, 16, 13),
    ...eyes(28, 7, m),
    ...brows(23.5, 7, m),
    'kM22.3 32.5h3.4L24 34z',
    mouth(38, m, 3.5),
  ],
];

const LAND: string[][] = [
  // Pond
  [
    'bM24 12c11 0 21 5 21 13S35 38 24 38 3 33 3 25s10-13 21-13z',
    'sM11 23c2-2.5 4-2.5 6 0s4 2.5 6 0M24 30c2-2.5 4-2.5 6 0s4 2.5 6 0',
  ],
  // Woods
  ['sM14 33v7M32 33v7', 'bM14 12L5 33h18z', 'bM32 7L21 33h22z'],
  // Hill
  ['bM3 38c5-17 12-25 20-25s13 9 16 14c1-1 2-1 3 0 2 2 3 6 4 11z', 'sM14 28c2-4 4-7 8-8'],
];

export function Face({ animal, who, mood = 'calm' }: { animal: number; who: number; mood?: Mood }) {
  return <Figure layers={FACES[animal](mood)} seat={SEATS[who]} />;
}

export function Land({ land }: { land: number }) {
  return <Figure layers={LAND[land]} color="var(--z-paper)" />;
}
