// Drawings for Tramplewise: six animals, their homes, and the meadow.
import { type AnimalName, Animal as Face, Figure } from 'zolvery';
import { type Ground, gridOf } from './meadow';

// `art/` holds a copy of each animal for the mini view.
export const ANIMALS: { name: string; kind: AnimalName; color: string }[] = [
  { name: 'Fox', kind: 'fox', color: 'var(--z-seat-1)' },
  { name: 'Rabbit', kind: 'rabbit', color: 'var(--z-seat-4)' },
  { name: 'Mouse', kind: 'mouse', color: 'var(--z-seat-0)' },
  { name: 'Owl', kind: 'owl', color: 'var(--z-seat-3)' },
  { name: 'Duck', kind: 'duck', color: 'var(--z-gold)' },
  { name: 'Bear', kind: 'bear', color: 'var(--z-wood)' },
];

/** One of the six, pale on its empty home and happy once inside. */
export const Animal = ({ who, pale, home }: { who: number; pale?: boolean; home?: boolean }) => (
  <Face
    name={ANIMALS[who].kind}
    mood={home ? 'happy' : 'calm'}
    color={pale ? 'var(--z-paper)' : ANIMALS[who].color}
    className="tw-animal"
  />
);

/** A cottage in its owner's color, which turns pale once its owner is in. */
export const Home = ({ who, full }: { who: number; full: boolean }) => (
  <Figure art="home" color={full ? 'var(--z-paper)' : ANIMALS[who].color} className="tw-home" />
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
