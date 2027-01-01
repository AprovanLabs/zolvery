import type { Seat } from '../api';
import { cx, seatColor, vars } from './base';

/** The drawings `Figure` knows. */
export type FigureName =
  | 'disc'
  | 'square'
  | 'triangle'
  | 'diamond'
  | 'ring'
  | 'star'
  | 'heart'
  | 'cross'
  | 'gem'
  | 'coin'
  | 'crown'
  | 'pawn'
  | 'shield'
  | 'sword'
  | 'tower'
  | 'house'
  | 'flag'
  | 'key'
  | 'lock'
  | 'chest'
  | 'bomb'
  | 'bulb'
  | 'bolt'
  | 'flame'
  | 'drop'
  | 'sun'
  | 'moon'
  | 'cloud'
  | 'leaf'
  | 'sprout'
  | 'flower'
  | 'tree'
  | 'fruit'
  | 'mushroom'
  | 'rock'
  | 'mountain'
  | 'wave'
  | 'boat'
  | 'anchor'
  | 'fish'
  | 'crate'
  | 'ghost'
  | 'cat'
  | 'bug'
  | 'face'
  | 'eye'
  | 'check'
  | 'clock'
  | 'arrow'
  | 'question';

// Layers on a 48 by 48 canvas, drawn in order. The first letter picks the paint:
// b body, p paper, l leaf, g gold, w wood, k ink, s line, f faint line.
const FIGURES: Record<FigureName, string[]> = {
  disc: ['bM24 6a18 18 0 1 0 .01 0z', 'fM14 24a10 10 0 1 0 20 0a10 10 0 1 0-20 0'],
  square: ['bM12 7h24a5 5 0 0 1 5 5v24a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5V12a5 5 0 0 1 5-5z'],
  triangle: ['bM24 7l18 32H6z'],
  diamond: ['bM24 5l17 19-17 19L7 24z'],
  ring: ['bM24 6a18 18 0 1 0 .01 0zM24 16a8 8 0 1 1-.01 0z'],
  star: ['bM24 5l5.6 12.2 13.4 1.6-9.9 9.1 2.6 13.1L24 34.5 12.3 41l2.6-13.1L5 18.8l13.4-1.6z'],
  heart: ['bM24 41C12 32 6 25 6 17a9.5 9.5 0 0 1 18-4.2A9.5 9.5 0 0 1 42 17c0 8-6 15-18 24z'],
  cross: ['bM10 15l5-5 9 9 9-9 5 5-9 9 9 9-5 5-9-9-9 9-5-5 9-9z'],
  gem: ['bM14 9h20l9 11-19 21L5 20z', 'sM5 20h38M18 20l6 21 6-21M18 20l6-11 6 11'],
  coin: ['bM24 6a18 18 0 1 0 .01 0z', 'fM24 12a12 12 0 1 0 .01 0z', 'sM24 19v10'],
  crown: ['bM8 36L5 15l11 9 8-14 8 14 11-9-3 21z', 'sM9 30h30'],
  pawn: [
    'bM13 41c0-7 5-9 6-19h10c1 10 6 12 6 19z',
    'bM24 6a8 8 0 1 0 .01 0z',
    'sM16 22h16M14 36h20',
  ],
  shield: ['bM24 5l16 6v11c0 11-7 17-16 21-9-4-16-10-16-21V11z', 'sM24 12v24'],
  sword: ['bM38 6l4 4-20 22-6 2 2-6z', 'sM13 23l12 12M18 30l-9 9', 'kM8 37a3 3 0 1 0 .01 0z'],
  tower: ['bM11 42V8h7v6h4V8h4v6h4V8h7v34z', 'kM20 42v-9a4 4 0 0 1 8 0v9z'],
  house: ['bM11 22L24 10l13 12v19H11z', 'sM5 26L24 8l19 18', 'pM20 41V29h8v12z'],
  flag: ['sM13 6v37', 'bM13 8h24l-6 9 6 9H13z'],
  key: ['bM15 16a8 8 0 1 0 .01 0z', 'sM23 24h19M36 24v7M42 24v5'],
  lock: [
    'sM16 21v-6a8 8 0 0 1 16 0v6',
    'bM11 21h26v20H11z',
    'kM24 27a3 3 0 1 0 .01 0z',
    'sM24 31v4',
  ],
  chest: ['bM7 20a8 8 0 0 1 8-8h18a8 8 0 0 1 8 8v19H7z', 'sM7 24h34', 'gM21 21h6v8h-6z'],
  bomb: [
    'sM31 15c2-6 6-7 9-5',
    'bM21 15a14 14 0 1 0 .01 0z',
    'gM40 4l2 4 4 2-4 2-2 4-2-4-4-2 4-2z',
  ],
  bulb: [
    'bM18 31c0-5-7-8-7-15a13 13 0 0 1 26 0c0 7-7 10-7 15z',
    'pM18 31h12v6a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3z',
    'sM20 44h8M21 31v-9l3 3 3-3v9',
  ],
  bolt: ['bM28 4L10 27h12l-3 17 19-24H26z'],
  flame: [
    'bM25 4c3 9 13 14 13 25a14 14 0 0 1-28 0c0-6 3-9 6-12 0 4 2 6 4 6 0-8 1-13 5-19z',
    'gM24 26c2 4 6 6 6 10a6 6 0 0 1-12 0c0-4 4-6 6-10z',
  ],
  drop: ['bM24 5c7 10 14 17 14 25a14 14 0 0 1-28 0c0-8 7-15 14-25z', 'fM17 31a7 7 0 0 0 6 6'],
  sun: [
    'sM24 4v5M24 39v5M4 24h5M39 24h5M10 10l3.5 3.5M34.5 34.5L38 38M10 38l3.5-3.5M34.5 13.5L38 10',
    'bM24 14a10 10 0 1 0 .01 0z',
  ],
  moon: ['bM30 6a18 18 0 1 0 12 27A16 16 0 0 1 30 6z'],
  cloud: ['bM13 36a9 9 0 0 1-1-18 12 12 0 0 1 23-2 10 10 0 0 1 1 20z'],
  leaf: ['bM9 39C7 20 18 8 40 8c0 22-12 33-31 31z', 'sM6 42L30 18'],
  sprout: [
    'sM24 42V22',
    'bM24 26C14 26 8 20 8 11c10 0 16 6 16 15z',
    'bM24 22c0-9 6-15 16-15 0 9-6 15-16 15z',
  ],
  flower: [
    'sM24 28v16',
    'lM24 40c4-6 9-7 14-6-3 6-8 8-14 6z',
    'bM24 4a7 7 0 0 1 7 6 7 7 0 0 1 4 12 7 7 0 0 1-11 8 7 7 0 0 1-11-8 7 7 0 0 1 4-12 7 7 0 0 1 7-6z',
    'gM24 13a5 5 0 1 0 .01 0z',
  ],
  tree: [
    'wM21 30h6v13h-6z',
    'bM24 4a11 11 0 0 1 10 8 10 10 0 0 1-4 20H18a10 10 0 0 1-4-20A11 11 0 0 1 24 4z',
  ],
  fruit: [
    'sM24 15c0-5 2-8 5-10',
    'lM26 11c3-5 8-6 13-5-2 5-7 7-13 5z',
    'bM24 16c-6-4-16-1-16 10 0 10 7 17 12 17 2 0 3-1 4-1s2 1 4 1c5 0 12-7 12-17 0-11-10-14-16-10z',
  ],
  mushroom: [
    'pM18 26h12l2 13a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3z',
    'bM5 26C5 14 13 6 24 6s19 8 19 20z',
    'pM17 14a3 3 0 1 0 .01 0zM31 16a3 3 0 1 0 .01 0z',
  ],
  rock: ['bM6 38l5-16 11-10 14 6 6 20z', 'fM22 12l2 12 14-6M24 24l-8 8'],
  mountain: ['bM3 40L18 12l8 13 5-7 14 22z', 'pM12.6 22L18 12l5.6 9-3.6 3-3-3-3 3z'],
  wave: ['bM4 22c5-8 10-8 14 0s9 8 13 0c4-7 9-7 13 0v18H4z', 'fM10 32c3-3 6-3 9 0s6 3 9 0 6-3 9 0'],
  boat: ['sM23 5v27', 'bM23 7l14 20H23z', 'pM19 12v15H9z', 'wM6 32h36l-6 10H12z'],
  anchor: [
    'sM24 13v29M16 20h16M8 28c0 9 7 14 16 14s16-5 16-14M5 31l3-4 4 3M43 31l-3-4-4 3',
    'bM24 4a4.5 4.5 0 1 0 .01 0z',
  ],
  fish: [
    'bM4 24c7-11 20-13 29-4l10-7v22l-10-7c-9 9-22 7-29-4z',
    'kM14 20a2.4 2.4 0 1 0 .01 0z',
    'fM22 17c3 4 3 10 0 14',
  ],
  crate: ['bM8 8h32v32H8z', 'sM8 8l32 32M14 14h20v20H14z'],
  ghost: [
    'bM10 42V21a14 14 0 0 1 28 0v21l-7-5-7 5-7-5z',
    'kM19 18a2.6 2.6 0 1 0 .01 0zM29 18a2.6 2.6 0 1 0 .01 0z',
  ],
  cat: [
    'bM9 24V7l10 7a20 20 0 0 1 10 0l10-7v17c0 11-7 17-15 17S9 35 9 24z',
    'kM18 23a2.4 2.4 0 1 0 .01 0zM30 23a2.4 2.4 0 1 0 .01 0z',
    'sM22 31h4l-2 2z',
  ],
  bug: [
    'sM12 22l-6-3M12 29H5M13 36l-6 4M36 22l6-3M36 29h7M35 36l6 4M20 12l-4-6M28 12l4-6',
    'kM24 9a7 7 0 1 0 .01 0z',
    'bM24 16a12 13 0 1 0 .01 0z',
    'sM24 17v24',
    'kM18.5 23a2 2 0 1 0 .01 0zM29.5 23a2 2 0 1 0 .01 0zM19 31a2 2 0 1 0 .01 0zM29 31a2 2 0 1 0 .01 0z',
  ],
  face: [
    'bM24 6a18 18 0 1 0 .01 0z',
    'kM18 17a2.6 2.6 0 1 0 .01 0zM30 17a2.6 2.6 0 1 0 .01 0z',
    'sM16 28c4 6 12 6 16 0',
  ],
  eye: [
    'bM4 24c10-15 30-15 40 0-10 15-30 15-40 0z',
    'pM24 17a7 7 0 1 0 .01 0z',
    'kM24 21a3 3 0 1 0 .01 0z',
  ],
  check: ['sM9 25l10 10L39 13'],
  clock: ['bM24 6a18 18 0 1 0 .01 0z', 'sM24 14v10l7 5'],
  arrow: ['bM6 19h20V9l16 15-16 15V29H6z'],
  question: ['sM16 17a8 8 0 1 1 12 7c-3 2-4 3-4 7', 'kM24 36a2.6 2.6 0 1 0 .01 0z'],
};

const GOLD = 'var(--z-gold)';
const LEAF = 'var(--z-leaf)';
const WOOD = 'var(--z-wood)';
const RED = 'var(--z-bad)';
const SKY = 'var(--z-seat-0)';
const PAPER = 'var(--z-paper)';
/** Colors of things that have one of their own. */
const NATURAL: Partial<Record<FigureName, string>> = {
  star: GOLD,
  coin: GOLD,
  crown: GOLD,
  key: GOLD,
  lock: GOLD,
  bulb: GOLD,
  bolt: GOLD,
  sun: GOLD,
  moon: GOLD,
  face: GOLD,
  leaf: LEAF,
  sprout: LEAF,
  tree: LEAF,
  chest: WOOD,
  crate: WOOD,
  heart: RED,
  fruit: RED,
  mushroom: RED,
  bug: RED,
  flame: 'var(--z-seat-1)',
  fish: 'var(--z-seat-1)',
  cat: 'var(--z-seat-1)',
  drop: SKY,
  wave: SKY,
  gem: 'var(--z-seat-5)',
  cloud: PAPER,
  ghost: PAPER,
  eye: PAPER,
  clock: PAPER,
  rock: '#c9cfdc',
  mountain: '#c9cfdc',
  sword: '#c9cfdc',
  bomb: '#6b6b6b',
};

const PAINT: Record<string, string> = {
  b: 'var(--z-fill)',
  p: 'var(--z-paper)',
  l: 'var(--z-leaf)',
  g: 'var(--z-gold)',
  w: 'var(--z-wood)',
  k: 'var(--z-ink)',
};

/** A drawing of your own for `Figure`. See its `layers`. */
export type FigureLayers = readonly string[];

/**
 * A drawn piece in the house style, such as `<Figure name="flower" seat={1} />`.
 * It fills a grid cell and is 32px elsewhere. Prefer it to emoji. Give
 * `layers` in place of `name` to draw your own in the same style.
 */
export function Figure({
  name,
  layers: own,
  seat,
  color,
  size,
  turn,
  label,
  className,
}: {
  name?: FigureName;
  /**
   * Your own drawing on a 48 by 48 canvas, as SVG paths drawn in order. The
   * first letter of each picks the paint: `b` body, `p` paper, `k` ink,
   * `s` line, `f` faint line, `l` leaf, `g` gold, `w` wood.
   */
  layers?: FigureLayers;
  /** Fills the body with this seat's color. */
  seat?: Seat;
  /** Any CSS color. Defaults to the thing's usual color or the board's accent. */
  color?: string;
  /** Width in pixels. */
  size?: number;
  /** Rotation in degrees. */
  turn?: number;
  /** What a screen reader says. Leave out when nearby text says it. */
  label?: string;
  className?: string;
}) {
  const layers: readonly string[] = own ?? (name && FIGURES[name]) ?? FIGURES.question;
  const fill = color ?? (seat === undefined ? undefined : seatColor(seat));
  return (
    <svg
      className={cx('z-figure', className)}
      data-name={name}
      viewBox="0 0 48 48"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        ...vars({
          '--z-fill': fill,
          '--z-natural': name && NATURAL[name],
          '--z-fig': size === undefined ? undefined : `${size}px`,
        }),
        rotate: turn ? `${turn}deg` : undefined,
      }}
    >
      {layers.map((layer, i) => (
        <path
          key={own ? i : layer}
          d={layer.slice(1)}
          fill={PAINT[layer[0]] ?? 'none'}
          fillRule={name === 'ring' ? 'evenodd' : undefined}
          data-faint={layer[0] === 'f' || undefined}
        />
      ))}
    </svg>
  );
}
