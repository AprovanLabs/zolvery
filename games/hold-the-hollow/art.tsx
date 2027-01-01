import { Figure, type FigureLayers, type FigureName, type Seat } from 'zolvery';
import type { Art, KeeperId } from './content';

const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const oval = (x: number, y: number, a: number, b: number) =>
  `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0z`;
const eyes = (y: number, gap = 7) => `k${dot(24 - gap, y, 2.4)}${dot(24 + gap, y, 2.4)}`;

const FACES: Record<KeeperId, FigureLayers> = {
  // Badger: broad head with a pale stripe.
  flint: [
    `k${dot(11, 13, 5)}${dot(37, 13, 5)}`,
    'bM24 8c11 0 18 8 18 18 0 9-9 16-18 16S6 35 6 26c0-10 7-18 18-18z',
    'pM20 8.6c2.6-.8 5.4-.8 8 0L29 34h-10z',
    `k${oval(14, 25, 3.6, 6)}${oval(34, 25, 3.6, 6)}`,
    `p${dot(14.5, 24, 0.6)}${dot(33.5, 24, 0.6)}`,
    `k${oval(24, 35, 4.5, 3)}`,
  ],
  // Beaver: round ears and two front teeth.
  burdock: [
    `b${dot(11, 14, 5)}${dot(37, 14, 5)}`,
    'pM20 34h8v8a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z',
    'sM24 37v6',
    'bM24 9c10 0 17 8 17 17 0 8-7 12-17 12S7 34 7 26c0-9 7-17 17-17z',
    `p${oval(24, 31, 9, 6)}`,
    eyes(22, 8),
    `k${oval(24, 28.5, 4, 2.6)}`,
  ],
  // Hare: long ears.
  sorrel: [
    'bM15 22C10 12 11 3 15 3s7 9 7 18z',
    'bM33 22c5-10 4-19 0-19s-7 9-7 18z',
    'fM15.5 10l2 7M32.5 10l-2 7',
    `b${oval(24, 31, 15, 13)}`,
    eyes(29),
    'kM21.5 34h5L24 37z',
    'sM24 37c-1 3-4 3-5 1M24 37c1 3 4 3 5 1',
  ],
};

export function Face({ id, seat, size }: { id: KeeperId; seat?: Seat; size?: number }) {
  return (
    <Figure
      layers={FACES[id]}
      seat={seat}
      color={seat === undefined ? 'var(--z-paper)' : undefined}
      size={size}
    />
  );
}

const OWN: Partial<Record<Art, FigureLayers>> = {
  burst: [
    'bM24 4l5 10 11-4-4 11 9 5-10 4 3 11-11-5-3 9-4-9-11 5 3-11-9-4 9-5-4-11 11 4z',
    `p${dot(24, 25, 6)}`,
  ],
  wall: [
    'bM6 14h36v24H6z',
    'sM6 22h36M6 30h36M18 14v8M30 14v8M12 22v8M24 22v8M36 22v8M18 30v8M30 30v8',
  ],
  push: ['bM24 5l15 16h-9v10h-12V21H9z', 'sM12 39h24M17 44h14'],
  hold: [`b${dot(24, 24, 18)}`, 'pM17 16h5v16h-5zM26 16h5v16h-5z'],
  leap: ['sM6 40C8 20 20 10 34 14', 'bM30 5l14 11-16 8z', `p${dot(8, 41, 3)}`],
  ember: ['bM24 6l13 12-4 20-9 5-10-5-4-20z', 'pM24 18l6 9-6 9-6-9z'],
};
const KNOWN: Partial<Record<Art, FigureName>> = {
  flame: 'flame',
  shield: 'shield',
  heart: 'heart',
};

const WARM = new Set<Art>(['flame', 'burst', 'ember']);

export function Glyph({ art, size }: { art: Art; size?: number }) {
  return (
    <Figure
      name={KNOWN[art]}
      layers={OWN[art]}
      color={art === 'heart' ? undefined : WARM.has(art) ? 'var(--z-hold)' : 'var(--z-used)'}
      size={size}
    />
  );
}

/** A crystal of frost with room for its strength. */
export function Crystal({ n, held }: { n: number; held?: boolean }) {
  return (
    <span className="hh-frost" data-piece="frost" data-held={held || undefined}>
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M24 2l8 8 10 2 1 12-1 12-10 2-8 8-8-8-10-2-1-12 1-12 10-2z" />
      </svg>
      <b>{n}</b>
    </span>
  );
}

export function Guard({ n }: { n: number }) {
  return (
    <span className="hh-guard">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M24 4l18 6v12c0 11-8 18-18 22C14 40 6 33 6 22V10z" />
      </svg>
      <b>{n}</b>
    </span>
  );
}

export const Ember = ({ size = 18 }: { size?: number }) => (
  <Figure layers={OWN.ember} color="var(--z-hold)" size={size} />
);
