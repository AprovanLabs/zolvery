// Drawings for Tramplewise: six animals, their homes, and the meadow.
import { Figure, type FigureLayers } from 'zolvery';
import { type Ground, gridOf } from './meadow';

const oval = (x: number, y: number, rx: number, ry = rx) =>
  `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0z`;
const eyes = (y: number, gap = 6.5, r = 1.8) => `k${oval(24 - gap, y, r)}${oval(24 + gap, y, r)}`;

interface Animal {
  name: string;
  color: string;
  /** Ears and other parts that stand out behind the head. */
  ears: FigureLayers;
  face: FigureLayers;
}

export const ANIMALS: readonly Animal[] = [
  {
    name: 'Fox',
    color: 'var(--z-seat-1)',
    ears: ['bM8 24L9 5l13 10zM40 24l-1-19-13 10z'],
    face: [
      'bM6 26c0-9 8-13 18-13s18 4 18 13c0 8-10 16-18 16S6 34 6 26z',
      'pM7.5 30c7-1 12 2 16.5 6 4.5-4 9.5-7 16.5-6-3 6-10 12-16.5 12S10.5 36 7.5 30z',
      eyes(26, 7.5),
      `k${oval(24, 36, 2.4, 1.8)}`,
    ],
  },
  {
    name: 'Rabbit',
    color: 'var(--z-seat-4)',
    ears: ['bM13 22C9 10 11 3 15 3s6 7 6 17zM35 22c4-12 2-19-2-19s-6 7-6 17z'],
    face: [
      `b${oval(24, 31, 16, 12.5)}`,
      eyes(29),
      `k${oval(24, 34, 1.6, 1.1)}`,
      'sM24 35v2.5M21 38.5q3 1.5 3-1 0 2.5 3 1',
    ],
  },
  {
    name: 'Mouse',
    color: 'var(--z-seat-0)',
    ears: [`b${oval(11, 15, 8)}${oval(37, 15, 8)}`],
    face: [
      `b${oval(24, 29, 15, 13.5)}`,
      eyes(27),
      `k${oval(24, 33.5, 2.2, 1.7)}`,
      'fM4 30l8 2M5 37l7-2M44 30l-8 2M43 37l-7-2',
    ],
  },
  {
    name: 'Owl',
    color: 'var(--z-seat-3)',
    ears: ['bM9 22L7 7l14 7zM39 22l2-15-14 7z'],
    face: [
      'bM8 24c0-8 7-12 16-12s16 4 16 12v6c0 8-7 13-16 13S8 38 8 30z',
      `p${oval(17, 25, 6.5)}${oval(31, 25, 6.5)}`,
      eyes(25, 7, 2),
      'gM21 32h6l-3 5z',
    ],
  },
  {
    name: 'Duck',
    color: 'var(--z-gold)',
    ears: ['bM20 16c-1-6 2-10 7-11-1 3 0 5 3 5-1 2-2 4-2 6z'],
    face: [
      `b${oval(24, 28, 16, 15)}`,
      eyes(24, 7),
      'pM15 33c0-4 18-4 18 0s-18 6-18 0z',
      'sM19 33.5h10',
    ],
  },
  {
    name: 'Bear',
    color: 'var(--z-wood)',
    ears: [`b${oval(12, 14, 6.5)}${oval(36, 14, 6.5)}`],
    face: [
      `b${oval(24, 27, 17, 15.5)}`,
      `p${oval(24, 33, 8, 6.5)}`,
      eyes(24, 8),
      `k${oval(24, 31, 2.8, 1.8)}`,
      'sM24 33v3',
    ],
  },
];

const FACES = ANIMALS.map((a) => [...a.ears, ...a.face]);

export const Animal = ({ who, pale }: { who: number; pale?: boolean }) => (
  <Figure
    layers={FACES[who]}
    color={pale ? 'var(--z-paper)' : ANIMALS[who].color}
    className="tw-animal"
  />
);

const HOUSE = ['bM6 45V23L24 7l18 16v22z', 'sM2.5 26L24 6.5 45.5 26'];

/** A cottage in its owner's color, which turns pale once its owner is in. */
export const Home = ({ who, full }: { who: number; full: boolean }) => (
  <Figure layers={HOUSE} color={full ? 'var(--z-paper)' : ANIMALS[who].color} className="tw-home" />
);

const f = (n: number) => Math.round(n * 100) / 100;

const box = (x: number, y: number, w: number, h: number, r = 0) =>
  r
    ? `M${f(x + r)} ${f(y)}h${f(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${f(h - 2 * r)}a${r} ${r} 0 0 1 -${r} ${r}h-${f(w - 2 * r)}a${r} ${r} 0 0 1 -${r} -${r}v-${f(h - 2 * r)}a${r} ${r} 0 0 1 ${r} -${r}z`
    : `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h-${f(w)}z`;

/** Water as one shape: rounded squares, filled in where they meet. */
function water(m: Ground) {
  const g = gridOf(m);
  const wet = (r: number, c: number) => {
    const i = g.at(r, c);
    return i >= 0 && m.land[i] === '~';
  };
  const e = 0.06;
  let d = '';
  for (const i of g.cells) {
    if (m.land[i] !== '~') continue;
    const [x, y] = [g.col(i), g.row(i)];
    d += box(x + e, y + e, 1 - 2 * e, 1 - 2 * e, 0.32);
    if (wet(y, x + 1)) d += box(x + 0.5, y + e, 1, 1 - 2 * e);
    if (wet(y + 1, x)) d += box(x + e, y + 0.5, 1 - 2 * e, 1);
    if (wet(y, x + 1) && wet(y + 1, x) && wet(y + 1, x + 1)) d += box(x + 0.5, y + 0.5, 1, 1);
  }
  return d;
}

/** A steady scatter of small offsets, so the grass looks grown. */
const jitter = (i: number, k: number) => (((i * 7919 + k * 104729) % 97) / 97 - 0.5) * 0.16;

const ROCKS = [
  [
    [0.14, 0.78],
    [0.2, 0.44],
    [0.44, 0.2],
    [0.74, 0.3],
    [0.88, 0.76],
  ],
  [
    [0.12, 0.76],
    [0.24, 0.36],
    [0.56, 0.2],
    [0.8, 0.44],
    [0.86, 0.78],
  ],
  [
    [0.14, 0.8],
    [0.18, 0.5],
    [0.4, 0.24],
    [0.7, 0.26],
    [0.86, 0.56],
    [0.84, 0.8],
  ],
];
const CRACK = [
  [0.46, 0.36],
  [0.5, 0.54],
  [0.68, 0.62],
];
const line = (pts: number[][], x: number, y: number) =>
  `M${pts.map(([a, b]) => `${f(x + a)} ${f(y + b)}`).join('L')}`;

/** The meadow beneath the animals. */
export function Land({
  m,
  worn,
  ahead,
}: {
  m: Ground;
  worn: Uint8Array;
  /** Fresh squares the chosen animal would flatten. */
  ahead: ReadonlySet<number>;
}) {
  const g = gridOf(m);
  const pond = water(m);
  let tufts = '';
  let ripples = '';
  let rocks = '';
  let cracks = '';
  let marks = '';
  for (const i of g.cells) {
    const x = g.col(i);
    const y = g.row(i);
    const kind = m.land[i];
    if (kind === '~') {
      if ((i + g.row(i)) % 2 === 0) ripples += `M${f(x + 0.26)} ${f(y + 0.52)}q.12-.12.24 0t.24 0`;
    } else if (kind === '#') {
      rocks += `${line(ROCKS[i % 3], x, y)}z`;
      cracks += line(CRACK, x, y);
    } else if (!worn[i]) {
      if (ahead.has(i)) marks += box(x + 0.06, y + 0.06, 0.88, 0.88, 0.24);
      const cx = x + 0.5 + jitter(i, 1);
      const cy = y + 0.64 + jitter(i, 2);
      tufts += `M${f(cx)} ${f(cy)}v-.3M${f(cx - 0.1)} ${f(cy)}l-.09-.2M${f(cx + 0.1)} ${f(cy)}l.09-.2`;
    }
  }
  return (
    <g className="tw-land">
      <path d={marks} className="tw-ahead" />
      <path d={tufts} className="tw-tufts" />
      {pond && <path d={pond} className="tw-pond" />}
      <path d={ripples} className="tw-ripples" />
      <path d={rocks} className="tw-rocks" />
      <path d={cracks} className="tw-cracks" />
      {m.starts.map((i) => (
        <circle key={i} cx={g.col(i) + 0.5} cy={g.row(i) + 0.5} r={0.31} className="tw-spot" />
      ))}
    </g>
  );
}
