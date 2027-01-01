import { Figure, type FigureLayers, type FigureName, type Seat } from 'zolvery';
import type { Craft, Kind, Land } from './rules';

const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

/** Round little critters, each known by what it carries. */
const CRITTERS: Record<Kind, FigureLayers> = {
  // A broad critter behind a round shield.
  guard: [
    'bM8 40c-2-14 3-30 15-30s17 16 15 30c-8 3-22 3-30 0z',
    'pM11 19c2-9 7-12 12-12s10 3 12 12z',
    `k${dot(17, 26, 2.6)}${dot(27, 26, 2.6)}`,
    `p${dot(35, 34, 9)}`,
    `k${dot(35, 34, 2.5)}`,
  ],
  // A slim critter swinging a sling overhead.
  slinger: [
    'sM30 26c6-4 9-10 9-16',
    `p${dot(39, 8, 5)}`,
    'bM10 42c0-14 4-26 12-26s12 12 12 26c-7 2-17 2-24 0z',
    'sM22 16c-1-5 2-8 6-8',
    `k${dot(18, 28, 2.4)}${dot(26, 28, 2.4)}`,
  ],
  // A critter astride a long-eared mount.
  rider: [
    'sM13 37v7M31 37v7',
    'pM35 20c0-7 2-11 5-11s2 6 1 12z',
    'pM7 36c-2-8 4-12 12-12h13c2-6 11-6 13 1 1 5-3 7-7 7 0 4-3 7-8 7H12c-3 0-4-1-5-3z',
    `k${dot(39, 25, 1.8)}`,
    'bM10 29c-1-12 4-23 11-23s12 11 11 23c-7 2-15 2-22 0z',
    `k${dot(18, 18, 2.4)}${dot(26, 18, 2.4)}`,
  ],
};

export function Critter({ kind, seat, size }: { kind: Kind; seat: Seat; size?: number }) {
  return <Figure layers={CRITTERS[kind]} seat={seat} size={size} />;
}

const TOWNS: FigureLayers[] = [
  ['pM13 24h22v17H13z', 'bM7 26L24 10l17 16z', 'kM21 41v-8a3 3 0 0 1 6 0v8z'],
  [
    'pM5 28h16v14H5z',
    'bM2 30l11-11 11 11z',
    'pM20 22h21v20H20z',
    'bM16 24L30.5 9 45 24z',
    'kM27.5 42v-9a3 3 0 0 1 6 0v9z',
  ],
  [
    'sM24 12V3',
    'bM24 3h10l-3 3.5 3 3.5H24z',
    'pM4 29h40v14H4z',
    'bM2 30l8-9 8 9zM30 30l8-9 8 9z',
    'pM15 22h18v21H15z',
    'bM12 24l12-13 12 13z',
    'kM21 43v-9a3 3 0 0 1 6 0v9z',
  ],
];

export function Houses({ level, owner, size }: { level: number; owner: Seat; size?: number }) {
  return (
    <Figure
      className="sf-houses"
      layers={TOWNS[Math.min(level, 3) - 1]}
      seat={owner >= 0 ? owner : undefined}
      color={owner >= 0 ? undefined : 'var(--z-used)'}
      size={size}
    />
  );
}

const RAFT: FigureLayers = ['wM4 36h40a3 3 0 0 1 0 7H4a3 3 0 0 1 0-7z', 'fM17 37v5M31 37v5'];
export const Raft = () => <Figure className="sf-raft" layers={RAFT} />;

const CRAFT_ART: Record<Craft, { name?: FigureName; layers?: FigureLayers; color: string }> = {
  mills: {
    layers: [
      'bM16 43l3-20h10l3 20z',
      'pM24 20L11 4l-6 6zM24 20l16-13 4 8zM24 20l13 16 6-6zM24 20L8 33l-4-8z',
      `k${dot(24, 20, 3)}`,
    ],
    color: 'var(--z-wood)',
  },
  padding: { name: 'shield', color: 'var(--z-wood)' },
  trails: {
    layers: ['sM24 6v38', 'bM10 10h24l7 6-7 6H10z', 'bM38 25H14l-7 6 7 6h24z'],
    color: 'var(--z-wood)',
  },
};

export function CraftArt({ id, size }: { id: Craft; size?: number }) {
  return <Figure {...CRAFT_ART[id]} size={size} />;
}

export const Coin = ({ size = 16 }: { size?: number }) => <Figure name="coin" size={size} />;

/** Quiet ground, so that pieces stand out. */
export function Ground({ land, at }: { land: Land; at: number }) {
  if (land === 'm') return null;
  if (land === 'w' && at % 3 === 1) return null;
  return (
    <svg className="sf-ground" data-land={land} viewBox="0 0 48 48" aria-hidden="true">
      {land === 'w' && <path d="M13 22q3.5-4 7 0t7 0M21 30q3.5-4 7 0t7 0" />}
      {land === 'f' && (
        <>
          <path d="M17 35v6M32 30v6" />
          <path d="M32 9l9 21H23z" />
          <path d="M17 13l10 22H7z" />
        </>
      )}
      {land === 'h' && (
        <>
          <path d="M6 37c5-14 11-22 18-22s13 8 18 22z" />
          <path d="M24 22c-3 3-5 7-6 11" fill="none" />
        </>
      )}
    </svg>
  );
}
