import { Figure, type FigureLayers, type FigureName, type Seat } from 'zolvery';
import type { Craft, Gift, Kind, Land } from './rules';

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
  // A hulking critter with horns and a club.
  bruiser: [
    'wM36 30l5-22c1-4 7-3 6 2l-6 21z',
    'pM12 16C6 14 5 8 7 4c2 4 6 6 10 6zM34 16c6-2 7-8 5-12-2 4-6 6-10 6z',
    'bM5 42c-2-18 5-32 18-32s20 14 18 32c-10 3-26 3-36 0z',
    `k${dot(17, 24, 2.8)}${dot(29, 24, 2.8)}`,
    'sM12 18l8 3M34 18l-8 3M18 33q5-3 10 0',
    `b${dot(38, 31, 5)}`,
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

const BOAT: FigureLayers = [
  'sM24 4v34',
  'bM26 5c8 4 13 11 14 20H26z',
  'wM3 34h42c-2 7-7 11-13 11H16C10 45 5 41 3 34z',
  'fM8 39h32',
];
export const Boat = ({ seat }: { seat: Seat }) => (
  <Figure className="sf-boat" layers={BOAT} seat={seat} />
);

const CACHE: FigureLayers = [
  'wM8 22c0-8 6-12 16-12s16 4 16 12v18H8z',
  'sM8 23h32M16 12v28M32 12v28',
  'gM20 19h8v10h-8z',
  'gM40 3l1.8 4.2L46 9l-4.2 1.8L40 15l-1.8-4.2L34 9l4.2-1.8z',
];
export const Stash = ({ size }: { size?: number }) => (
  <Figure className="sf-stash" layers={CACHE} size={size} />
);

const WALLS: FigureLayers = [
  'wM3 30h8v5h8v-5h10v5h8v-5h8v16H3z',
  'fM3 40h42M14 35v5M34 35v5M24 40v6',
];
export const Walls = () => <Figure className="sf-walls" layers={WALLS} />;

type Art = { name?: FigureName; layers?: FigureLayers; color?: string };
const WOOD = 'var(--z-wood)';
const CRAFT_ART: Record<Craft | Exclude<Gift, 'bruiser'>, Art> = {
  riding: { layers: CRITTERS.rider, color: WOOD },
  slings: { layers: CRITTERS.slinger, color: WOOD },
  sails: { name: 'boat', color: WOOD },
  trade: {
    layers: [
      'sM24 6v42M14 42h20M8 13h32',
      'fM10 13l-6 15M10 13l6 15M38 13l-6 15M38 13l6 15',
      'gM3 28h14c0 8-14 8-14 0zM31 28h14c0 8-14 8-14 0z',
    ],
  },
  padding: { name: 'shield', color: WOOD },
  trails: {
    layers: ['sM24 6v38', 'bM10 10h24l7 6-7 6H10z', 'bM38 25H14l-7 6 7 6h24z'],
    color: WOOD,
  },
  market: {
    layers: [
      'sM10 20v22M38 20v22',
      'wM7 30h34v12H7z',
      `g${dot(17, 27, 4)}${dot(26, 27, 4)}`,
      'bM10 8h28l6 12c-3 4-7 4-10 0-3 4-7 4-10 0-3 4-7 4-10 0-3 4-7 4-10 0z',
      'fM19 9l-5 11M29 9l5 11',
    ],
    color: WOOD,
  },
  lookout: { name: 'eye' },
  walls: { name: 'tower', color: WOOD },
  // A golden critter on a plinth.
  statue: {
    layers: [
      'gM13 31c-1-13 3-25 11-25s12 12 11 25z',
      `k${dot(20, 18, 2.3)}${dot(28, 18, 2.3)}`,
      'pM10 31h28v6H10z',
      'wM6 37h36v7H6z',
      'gM41 3l1.5 3.5L46 8l-3.5 1.5L41 13l-1.5-3.5L36 8l3.5-1.5z',
    ],
  },
};

export function CraftArt({ id, size }: { id: Craft | Exclude<Gift, 'bruiser'>; size?: number }) {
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

/** A puff of cloud over unexplored ground. */
export function Mist({ at }: { at: number }) {
  const k = (at * 7 + (at >> 3)) % 5;
  if (k > 2) return null;
  return (
    <svg className="sf-mist" data-k={k} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M12 32a7 7 0 0 1 0-14 10 10 0 0 1 19-2 8 8 0 0 1 5 16z" />
    </svg>
  );
}
