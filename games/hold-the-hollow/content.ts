// Everything in Hold the Hollow that is data: maps, keepers, cards, and waves.
import type { Ability, AbilityEffect } from 'zolvery';
import bank from './maps.txt';

export type Kind =
  'melt' | 'splash' | 'shield' | 'ring' | 'push' | 'hold' | 'leap' | 'gain' | 'share' | 'mend';

export type Art =
  'flame' | 'burst' | 'shield' | 'wall' | 'push' | 'hold' | 'leap' | 'ember' | 'heart';

export interface Spell extends Ability<Kind> {
  cost: number;
  effects: AbilityEffect<Kind>[];
  art: Art;
}

export const CARDS = {
  // Flint
  hammer: { name: 'Hammer', cost: 1, range: 2, art: 'flame', effects: [{ do: 'melt', n: 2 }] },
  flare: {
    name: 'Flare',
    cost: 2,
    range: 2,
    art: 'burst',
    effects: [
      { do: 'melt', n: 1 },
      { do: 'splash', n: 1 },
    ],
  },
  forge: { name: 'Forge', cost: 3, range: 1, art: 'flame', effects: [{ do: 'melt', n: 5 }] },
  // Burdock
  dam: { name: 'Dam', cost: 1, range: 2, art: 'shield', effects: [{ do: 'shield', n: 2 }] },
  slap: {
    name: 'Shove',
    cost: 1,
    range: 2,
    art: 'push',
    effects: [
      { do: 'melt', n: 1 },
      { do: 'push', n: 1 },
    ],
  },
  levee: {
    name: 'Levee',
    cost: 3,
    range: 2,
    art: 'wall',
    effects: [
      { do: 'shield', n: 2 },
      { do: 'ring', n: 1 },
    ],
  },
  // Sorrel
  toss: { name: 'Toss', cost: 1, range: 3, art: 'flame', effects: [{ do: 'melt', n: 2 }] },
  snare: {
    name: 'Snare',
    cost: 1,
    range: 3,
    art: 'hold',
    effects: [
      { do: 'hold', n: 1 },
      { do: 'melt', n: 1 },
    ],
  },
  dash: {
    name: 'Dash',
    cost: 2,
    range: 4,
    art: 'leap',
    effects: [
      { do: 'leap', n: 1 },
      { do: 'splash', n: 2 },
    ],
  },
  // Learned along the way
  torch: { name: 'Torch', cost: 2, range: 1, art: 'flame', effects: [{ do: 'melt', n: 4 }] },
  spark: {
    name: 'Spark',
    cost: 0,
    range: 2,
    art: 'ember',
    effects: [
      { do: 'melt', n: 1 },
      { do: 'gain', n: 1 },
    ],
  },
  bonfire: {
    name: 'Blaze',
    cost: 3,
    range: 2,
    art: 'burst',
    effects: [
      { do: 'melt', n: 2 },
      { do: 'splash', n: 2 },
    ],
  },
  comet: { name: 'Comet', cost: 3, range: 5, art: 'flame', effects: [{ do: 'melt', n: 4 }] },
  hedge: { name: 'Hedge', cost: 2, range: 3, art: 'shield', effects: [{ do: 'shield', n: 4 }] },
  gust: {
    name: 'Gust',
    cost: 2,
    range: 3,
    art: 'push',
    effects: [
      { do: 'melt', n: 2 },
      { do: 'push', n: 1 },
    ],
  },
  hush: {
    name: 'Hush',
    cost: 2,
    range: 3,
    art: 'hold',
    effects: [
      { do: 'hold', n: 1 },
      { do: 'melt', n: 2 },
    ],
  },
  hop: {
    name: 'Hop',
    cost: 2,
    range: 3,
    art: 'leap',
    effects: [
      { do: 'leap', n: 1 },
      { do: 'splash', n: 2 },
    ],
  },
  kettle: {
    name: 'Brew',
    cost: 0,
    art: 'ember',
    effects: [
      { do: 'gain', n: 2 },
      { do: 'share', n: 1 },
    ],
  },
  tea: { name: 'Tea', cost: 0, art: 'ember', effects: [{ do: 'gain', n: 2 }] },
  cocoa: { name: 'Cocoa', cost: 1, art: 'heart', effects: [{ do: 'mend', n: 3 }] },
} satisfies Record<string, Spell>;

export type CardId = keyof typeof CARDS;

export const LEARNABLE: CardId[] = [
  'torch',
  'spark',
  'bonfire',
  'comet',
  'hedge',
  'gust',
  'hush',
  'hop',
  'kettle',
  'cocoa',
];

/** Offered in place of a card that only helps a team. */
export const ALONE: Partial<Record<CardId, CardId>> = { kettle: 'tea' };

export interface KeeperDef {
  name: string;
  role: string;
  /** One line on how they play. */
  about: string;
  walk: number;
  cards: CardId[];
}

export const KEEPERS = {
  flint: {
    name: 'Flint',
    role: 'Badger smith',
    about: 'Melts big frost up close.',
    walk: 2,
    cards: ['hammer', 'flare', 'forge'],
  },
  burdock: {
    name: 'Burdock',
    role: 'Beaver builder',
    about: 'Shields the way and shoves frost back.',
    walk: 2,
    cards: ['dam', 'slap', 'levee'],
  },
  sorrel: {
    name: 'Sorrel',
    role: 'Hare runner',
    about: 'Runs far and reaches across the hollow.',
    walk: 3,
    cards: ['toss', 'snare', 'dash'],
  },
} satisfies Record<string, KeeperDef>;

export type KeeperId = keyof typeof KEEPERS;
export const KEEPER_IDS = Object.keys(KEEPERS) as KeeperId[];

/**
 * Maps for each table size, tested with computer keepers by
 * `pnpm puzzles hold-the-hollow`. Rows are split by `/` and each is centered.
 * `#` is a crag, `C` a cottage, `k` where a keeper starts, and `.` open ground.
 */
export const MAPS: readonly (readonly string[])[] = bank
  .trim()
  .split('\n\n')
  .map((group) => group.split('\n'));

/** Strength of each frost that lands as an hour begins, for every keeper at the table. */
export const WAVES: number[][] = [
  [3, 2],
  [3, 4],
  [4, 4],
  [5, 5],
  [5, 6],
  [6, 7],
  [7, 7],
  [8, 8],
];

/** How the storm and the goal grow with the table. */
export const TABLES: Record<number, { boost: number; goal: number; warmth: number }> = {
  1: { boost: 0, goal: 1, warmth: 0 },
  2: { boost: 1, goal: 2.5, warmth: 1 },
  3: { boost: 2, goal: 3.4, warmth: 2 },
};
