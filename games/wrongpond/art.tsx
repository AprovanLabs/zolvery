import { Figure, type FigureLayers } from 'zolvery';
import type { Kind } from './valley';

const STONE = '#c9cfdc';
const WATER = '#7aa2ff';
const TIMBER = 'var(--z-gold)';

const ART: Record<Kind, { color: string; layers: FigureLayers }> = {
  pond: {
    color: WATER,
    layers: [
      'bM5 24c-2-9 9-14 17-12 7 2 10-3 16 2 8 6 7 17-1 21-7 4-13 1-19 2C10 38 6 31 5 24z',
      'sM15 24q3-3 6 0t6 0t6 0',
    ],
  },
  barn: {
    color: TIMBER,
    layers: [
      'bM7 42V21l7-10 10-5 10 5 7 10v21z',
      'pM16 42V27h16v15z',
      'sM16 27l16 15M32 27 16 42',
      'pM21 15h6v6h-6z',
    ],
  },
  windmill: {
    color: 'var(--z-paper)',
    layers: [
      'bM15 44l5-24h8l5 24z',
      'kM21.5 44v-6a2.5 2.5 0 0 1 5 0v6z',
      'bM25.1 19.9L38.5 33.4L32.1 39.7L22.9 30.5zM25.1 22.1L11.6 35.5L5.3 29.1L14.5 19.9zM22.9 22.1L9.5 8.6L15.9 2.3L25.1 11.5zM22.9 19.9L36.4 6.5L42.7 12.9L33.5 22.1z',
      'kM24 18a3 3 0 1 0 .01 0z',
    ],
  },
  tower: {
    color: STONE,
    layers: ['bM13 43V7h6v5h3V7h4v5h3V7h6v36z', 'kM20 43v-8a4 4 0 0 1 8 0v8z', 'kM22 19h4v7h-4z'],
  },
  tree: {
    color: 'var(--z-leaf)',
    layers: ['pM21 34h6v9h-6z', 'bM24 4l11 14h-5l10 12h-6l7 7H7l7-7H8l10-12h-5z'],
  },
  tent: {
    color: 'var(--z-gold)',
    layers: ['sM24 10V4l7 2-7 2', 'bM4 41 24 10l20 31z', 'kM17 41l7-15 7 15z'],
  },
  well: {
    color: STONE,
    layers: [
      'sM13 16v14M35 16v14M24 16v7',
      'pM21 23h6v5h-6z',
      'bM7 17 24 5l17 12z',
      'bM10 30h28v12H10z',
      'fM10 36h28M19 30v6M29 36v6',
    ],
  },
  mountain: {
    color: STONE,
    layers: ['bM3 41 18 9l9 16 5-8 13 24z', 'pM12 22l6-13 6.5 11.5-3.5 3.5-3-3-3 3z'],
  },
  lighthouse: {
    color: TIMBER,
    layers: [
      'sM12 13H5M36 13h7M13 7 8 4M35 7l5-3',
      'pM16 43l3-25h10l3 25z',
      'bM18.2 25h11.6l.7 6H17.5zM16.8 37h14.4l.8 6H16z',
      'gM19 18v-8h10v8z',
      'kM17 10l7-6 7 6z',
    ],
  },
  haystack: {
    color: 'var(--z-gold)',
    layers: [
      'sM24 12V3',
      'bM4 41c3-4 4-14 9-22 4-6 8-9 11-10 3 1 7 4 11 10 5 8 6 18 9 22z',
      'sM12 24c8 3 16 3 24 0',
      'fM16 41l2-9M24 41v-9M32 41l-2-9',
    ],
  },
};

export function Mark({ kind, size }: { kind: Kind; size?: number }) {
  return <Figure layers={ART[kind].layers} color={ART[kind].color} size={size} />;
}
