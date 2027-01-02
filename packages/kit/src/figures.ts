// The drawings `Figure` knows, which mini mode draws too.
import type { AnimalName } from './animals';

/** The drawings `Figure` knows. Animal names draw what `Animal` draws. */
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
  | 'question'
  | 'bear'
  | 'fox'
  | 'mouse'
  | 'owl'
  | 'rabbit'
  | 'duck'
  | 'goat'
  | 'dog'
  | 'cow'
  | 'pig'
  | 'sheep'
  | 'hen'
  | 'penguin'
  | 'turtle'
  | 'whale'
  | 'octopus'
  | 'crab'
  | 'bird'
  | 'frog'
  | 'bee'
  | 'monkey'
  | 'butterfly'
  | 'elephant'
  | 'person'
  | 'robot'
  | 'alien'
  | 'carrot'
  | 'egg'
  | 'cake'
  | 'bread'
  | 'cherry'
  | 'cactus'
  | 'island'
  | 'snowflake'
  | 'potion'
  | 'rocket'
  | 'planet'
  | 'car'
  | 'trophy'
  | 'book'
  | 'gift'
  | 'bell'
  | 'door'
  | 'bone'
  | 'balloon'
  | 'target';

/** The figures drawn here. The rest are in `animals.ts`. */
export type LayeredFigure = Exclude<FigureName, AnimalName>;

// Layers on a 48 by 48 canvas, drawn in order. The first letter picks the paint:
// b body, p paper, l leaf, g gold, w wood, k ink, s line, f faint line.
export const FIGURES: Record<LayeredFigure, string[]> = {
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
  dog: [
    'pM13 20c0-8 5-11 11-11s11 3 11 11v10c0 8-5 12-11 12s-11-4-11-12z',
    'bM15 11C8 11 4 20 5 29c1 4 7 3 8-2zM33 11c7 0 11 9 10 18-1 4-7 3-8-2z',
    'kM18.5 21.7a2.3 2.3 0 1 0 .01 0zM29.5 21.7a2.3 2.3 0 1 0 .01 0z',
    'kM24 28.4a3.6 2.6 0 1 0 .01 0z',
    'sM24 33v3M20 37c2 1.5 6 1.5 8 0',
  ],
  cow: [
    'pM14 14c-5-1-7-5-6-9 2 3 5 4 9 4zM34 14c5-1 7-5 6-9-2 3-5 4-9 4z',
    'bM13 16c-5-1-9 1-10 5 4 2 8 2 11 0zM35 16c5-1 9 1 10 5-4 2-8 2-11 0z',
    'pM13 16c0-5 5-7 11-7s11 2 11 7l-1 18H14z',
    'kM26 10c5 0 8 3 8 7-4 2-9-1-8-7z',
    'kM18 20.7a2.3 2.3 0 1 0 .01 0zM30 20.7a2.3 2.3 0 1 0 .01 0z',
    'bM24 27.5a12 7.5 0 1 0 .01 0z',
    'kM19.5 33.4a1.6 1.6 0 1 0 .01 0zM28.5 33.4a1.6 1.6 0 1 0 .01 0z',
  ],
  pig: [
    'bM10 20L8 7l11 5zM38 20l2-13-11 5z',
    'bM24 10.5a17 15.5 0 1 0 .01 0z',
    'kM16 18.7a2.3 2.3 0 1 0 .01 0zM32 18.7a2.3 2.3 0 1 0 .01 0z',
    'pM24 24a8 6 0 1 0 .01 0z',
    'kM21 28.5a1.5 1.5 0 1 0 .01 0zM27 28.5a1.5 1.5 0 1 0 .01 0z',
  ],
  sheep: [
    'kM14 22c-5-1-9 1-10 5 5 2 9 0 11-2zM34 22c5-1 9 1 10 5-5 2-9 0-11-2z',
    'pM14 26c-6-2-6-11 0-12 0-6 7-8 10-5 3-3 10-1 10 5 6 1 6 10 0 12z',
    'bM16 21h16c1 12-2 21-8 21s-9-9-8-21z',
    'pM15 21c-1-5 4-7 6-5 2-3 5-3 6 0 2-2 7 0 6 5-2 3-5 3-6 1-2 2-4 2-6 0-1 2-4 2-6-1z',
    'kM20.5 27.7a1.3 1.3 0 1 0 .01 0zM27.5 27.7a1.3 1.3 0 1 0 .01 0z',
    'sM22.5 35.5h3',
  ],
  hen: [
    'sM20 38v6M27 38v6',
    'bM27 10c-2-5 3-7 5-4 2-3 7-1 5 4z',
    'pM6 14c5 2 8 6 10 10 4 1 8 0 9-4v-4c0-5 3-8 8-8s8 4 8 9c0 4-1 6-1 9 0 8-7 13-16 13C12 39 5 30 6 14z',
    'gM40 14l6 3-6 3z',
    'bM38 21c3 1 3 5 0 6z',
    'kM33 14.2a1.8 1.8 0 1 0 .01 0z',
    'sM16 27c2 5 8 6 13 3',
  ],
  penguin: [
    'bM15 40h7v4h-9zM26 40h7l2 4h-9z',
    'kM13 24L6 33c3 1 6-1 8-3zM35 24l7 9c-3 1-6-1-8-3z',
    'kM12 41c-2-9-1-17 1-23C14 9 18 4 24 4s10 5 11 14c2 6 3 14 1 23z',
    'pM24 14c-3-5-9-2-8 4 0 3 1 5 0 8-2 6-1 13 8 13s10-7 8-13c-1-3 0-5 0-8 1-6-5-9-8-4z',
    'kM20 16.2a1.3 1.3 0 1 0 .01 0zM28 16.2a1.3 1.3 0 1 0 .01 0z',
    'bM20.5 21h7L24 26z',
  ],
  whale: [
    'sM18 13V7M18 9c-1-3-4-4-6-3M18 9c1-3 4-4 6-3',
    'bM4 28c0-9 7-13 15-13 8 0 12 5 14 11 3 1 5-1 6-5l-4-6 6 2 4-5 0 9c-2 11-10 17-24 17C10 38 4 35 4 28z',
    'pM6 33c8 1 16 0 22-3-2 5-5 8-9 8-6 0-10-2-13-5z',
    'kM13 23.8a2.2 2.2 0 1 0 .01 0z',
  ],
  octopus: [
    'bM10 22c0-10 6-16 14-16s14 6 14 16v6c0 5 2 8 6 8 0 5-8 6-11 1 0 4-2 7-5 7-2 0-3-3-4-6-1 3-2 6-4 6-3 0-5-3-5-7-3 5-11 4-11-1 4 0 6-3 6-8z',
    'kM18 19.4a2.6 2.6 0 1 0 .01 0zM30 19.4a2.6 2.6 0 1 0 .01 0z',
    'sM21 28c2 2 4 2 6 0',
  ],
  crab: [
    'sM13 33 6 39M16 37l-3 7M35 33l7 6M32 37l3 7M14 25 10 20M34 25l4-5',
    'bM10 22c-5 0-7-4-7-8 0-4 2-7 5-8l1 7 5-4c2 6 1 13-4 13z',
    'bM38 22c5 0 7-4 7-8 0-4-2-7-5-8l-1 7-5-4c-2 6-1 13 4 13z',
    'bM10 31c0-8 6-13 14-13s14 5 14 13-6 10-14 10-14-2-14-10z',
    'kM17 27a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0zM26.4 27a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0z',
    'sM20.5 33q3.5 3 7 0',
  ],
  bird: [
    'bM16 36l-4 9h8l4-7z',
    'bM12 38c-3-10-1-22 4-28 5-6 15-5 17 3 1 4-1 7-3 9 3 8 0 16-8 17-4 1-8 0-10-1z',
    'gM31 12c7-1 11 4 10 11-3-2-6-2-10-1z',
    'pM24 11.5a4.5 4.5 0 1 0 .01 0z',
    'kM24.5 14.8a1.2 1.2 0 1 0 .01 0z',
    'sM15 25c0 6 3 9 8 9 1-5-2-9-8-9z',
  ],
  frog: [
    'sM8 41c-3 0-4-3-2-5M40 41c3 0 4-3 2-5',
    'bM5 32c0-6 2-10 5-12a6.5 6.5 0 0 1 12-5q2-.5 4 0a6.5 6.5 0 0 1 12 5c3 2 5 6 5 12 0 7-8 10-19 10S5 39 5 32z',
    'pM16 14a4 4 0 1 0 .01 0z',
    'pM32 14a4 4 0 1 0 .01 0z',
    'sM16 18h.01M32 18h.01',
    'sM17 29q7 2 14 0',
    'fM11 28h.01M37 28h.01M24 21h.01',
    'fM16 36q8 3 16 0',
    'sM13 41v3M17 42v2.5M31 42v2.5M35 41v3',
  ],
  bee: [
    'sM20 14l-3-7M28 14l3-7',
    'pM13 22C3 20 2 10 8 10c5 0 9 5 10 8zM35 22c10-2 11-12 5-12-5 0-9 5-10 8z',
    'sM24 42v4',
    'bM24 13.5a13 14.5 0 1 0 .01 0z',
    'sM12.5 33q11.5 4 23 0M16 39q8 2.5 16 0',
    'sM19 23h.01M29 23h.01',
    'sM22 28.5h4',
  ],
  monkey: [
    'bM9 18.5a5.5 5.5 0 1 0 .01 0zM39 18.5a5.5 5.5 0 1 0 .01 0z',
    'bM24 8a16 16 0 1 0 .01 0z',
    'pM24 17c-4-6-12-3-11 5 0 3 2 4 2 6 0 5 4 8 9 8s9-3 9-8c0-2 2-3 2-6 1-8-7-11-11-5z',
    'kM19.5 21.6a1.4 1.4 0 1 0 .01 0zM28.5 21.6a1.4 1.4 0 1 0 .01 0z',
    'sM20 30c2.5 2.5 5.5 2.5 8 0',
  ],
  butterfly: [
    'sM24 16l-5-9M24 16l5-9',
    'bM24 22C18 8 5 7 5 16c0 7 8 9 19 8zM24 22c6-14 19-15 19-6 0 7-8 9-19 8z',
    'bM24 24c-10 0-16 5-14 11 2 6 11 2 14-9zM24 24c10 0 16 5 14 11-2 6-11 2-14-9z',
    'sM24 15v24',
  ],
  elephant: [
    'bM16 14C6 10 3 18 5 26c1 6 7 8 11 5zM32 14c10-4 13 4 11 12-1 6-7 8-11 5z',
    'bM13 22a11 11 0 0 1 22 0c0 6-4 9-7 10v7c0 5-8 5-8 0v-7c-3-1-7-4-7-10z',
    'kM19.5 20.7a1.3 1.3 0 1 0 .01 0zM28.5 20.7a1.3 1.3 0 1 0 .01 0z',
    'sM21 36h4',
  ],
  person: [
    'bM8 45c0-8 7-11 16-11s16 3 16 11z',
    'pM24 11a11 12 0 1 0 .01 0z',
    'kM19.5 23.3a1.7 1.7 0 1 0 .01 0zM28.5 23.3a1.7 1.7 0 1 0 .01 0z',
    'sM21 30c2 1.6 4 1.6 6 0',
    'kM13 22c-1-9 4-13 11-13s12 4 11 13c-3-4-6-6-8-8-3 4-8 6-14 8z',
  ],
  robot: [
    'sM24 6v7M5 24v8M43 24v8',
    'kM24 4a2 2 0 1 0 .01 0z',
    'bM13 13h22a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4V17a4 4 0 0 1 4-4z',
    'pM18 20.5a3.5 3.5 0 1 0 .01 0zM30 20.5a3.5 3.5 0 1 0 .01 0z',
    'pM17 32h14v4H17z',
  ],
  alien: [
    'bM24 6c10 0 16 7 16 15 0 10-10 21-16 21S8 31 8 21c0-8 6-15 16-15z',
    'kM13 21c5 0 9 3 9 8-5 0-9-3-9-8zM35 21c-5 0-9 3-9 8 5 0 9-3 9-8z',
  ],
  carrot: [
    'lM24 15c-6-2-8-6-8-10 4 1 7 4 8 10zM24 15c-2-5-1-9 2-12 2 4 1 8-2 12zM24 15c3-5 7-7 11-6-2 4-6 6-11 6z',
    'bM15 22c0-5 4-7 9-7s9 2 9 7c0 7-6 18-9 22-3-4-9-15-9-22z',
    'sM16 25h5M31 31h-5',
  ],
  egg: ['bM24 6c9 0 15 14 15 22a15 14 0 0 1-30 0c0-8 6-22 15-22z', 'fM16 29a8 8 0 0 0 6 7'],
  cake: [
    'bM8 22h32v19h-32z',
    'pM8 22h32v7c-3 4-5 4-8 0-3 4-5 4-8 0-3 4-5 4-8 0-3 4-5 4-8 0z',
    'pM22 12h4v10h-4z',
    'gM24 4c3 3 3 6 0 6s-3-3 0-6z',
  ],
  bread: ['bM6 36V26c0-8 8-13 18-13s18 5 18 13v10z', 'sM15 19l4 7M23 17l4 7M31 19l4 7'],
  cherry: [
    'sM14 28c2-10 8-18 16-22-1 8 1 16 4 22',
    'lM30 6c5-2 10 0 12 4-5 2-10 0-12-4z',
    'bM14 26a8 8 0 1 0 .01 0zM34 26a8 8 0 1 0 .01 0z',
  ],
  cactus: [
    'bM19 32v-4h-4c-5 0-7-3-7-8v-5a3 3 0 0 1 6 0v6c0 1 1 2 2 2h3V10a5 5 0 0 1 10 0v9h3c1 0 2-1 2-2v-4a3 3 0 0 1 6 0v4c0 5-2 8-7 8h-4v7z',
    'pM14 32h20l-3 12H17z',
    'sM24 12v14',
  ],
  island: [
    'wM23 33c0-8 1-14 4-19l4 1c-3 6-3 12-3 18z',
    'lM28 14c-4-7-12-8-17-3 6-1 11 0 17 3zM28 14c-6-1-12 3-13 10 4-5 8-8 13-10zM28 14c5-6 12-6 16-1-6-2-11-1-16 1zM28 14c6 0 11 4 11 11-3-5-7-8-11-11z',
    'bM6 40c3-7 10-10 18-10s15 3 18 10z',
    'sM4 43c4-2 6-2 10 0s6 2 10 0 6-2 10 0 6 2 10 0',
  ],
  snowflake: [
    'sM24 5v38M7.5 14.5l33 19M7.5 33.5l33-19M19 8l5 5 5-5M19 40l5-5 5 5M8 21l7-2-2-7M40 27l-7 2 2 7M8 27l7 2-2 7M40 21l-7-2 2-7',
    'bM24 19a5 5 0 1 0 .01 0z',
  ],
  potion: [
    'wM20 5h8v6h-8z',
    'pM19 11h10v8c6 3 10 8 10 14 0 6-5 10-15 10S9 39 9 33c0-6 4-11 10-14z',
    'bM11 28c5-3 8 3 13 0s8-3 13 0c1 2 2 3 2 5 0 6-5 10-15 10S9 39 9 33c0-2 1-3 2-5z',
  ],
  rocket: [
    'gM19 35c0 5 3 7 5 10 2-3 5-5 5-10z',
    'bM16 24l-8 9v6l9-5zM32 24l8 9v6l-9-5z',
    'pM24 4c7 6 9 14 8 24l-2 8H18l-2-8c-1-10 1-18 8-24z',
    'bM17.6 14C19 10 21 7 24 4c3 3 5 6 6.4 10z',
    'bM24 17.5a4.5 4.5 0 1 0 .01 0z',
  ],
  planet: [
    'bM24 11a13 13 0 1 0 .01 0z',
    'sM12 20c-6 4-9 8-8 11 2 4 13 3 24-2s17-11 16-15c-1-2-5-3-10-2',
  ],
  car: [
    'bM5 34v-7c0-3 2-4 6-5l5-8h15l6 8c4 1 6 2 6 5v7z',
    'pM15 22l3-5h5v5zM27 22v-5h3l3 5z',
    'kM14 30a5 5 0 1 0 .01 0zM34 30a5 5 0 1 0 .01 0z',
  ],
  trophy: [
    'sM14 11H7c0 8 3 12 9 13M34 11h7c0 8-3 12-9 13',
    'bM21 28h6v8h-6z',
    'bM14 7h20v10a10 11 0 0 1-20 0z',
    'wM15 36h18v6H15z',
  ],
  book: [
    'bM24 13c-5-4-12-4-19-2v27c7-2 14-2 19 2 5-4 12-4 19-2V11c-7-2-14-2-19 2z',
    'sM24 13v27',
    'fM10 18c3-1 6-1 9 0M10 25c3-1 6-1 9 0M29 18c3-1 6-1 9 0M29 25c3-1 6-1 9 0',
  ],
  gift: [
    'sM24 17c-4-9-12-9-12-4 0 3 6 4 12 4zM24 17c4-9 12-9 12-4 0 3-6 4-12 4z',
    'bM10 25h28v17H10z',
    'bM7 17h34v8H7z',
    'gM21 17h6v25h-6z',
  ],
  bell: [
    'kM24 35a4 4 0 1 0 .01 0z',
    'bM8 35c4-4 5-8 5-15a11 11 0 0 1 22 0c0 7 1 11 5 15z',
    'sM24 5v4',
  ],
  door: ['bM12 43V20a12 12 0 0 1 24 0v23z', 'sM8 43h32', 'kM30 27.2a1.8 1.8 0 1 0 .01 0z'],
  bone: ['bM16 20h16a6 6 0 1 1 8 4 6 6 0 1 1-8 4H16a6 6 0 1 1-8-4 6 6 0 1 1 8-4z'],
  balloon: [
    'sM24 36c-3 3 3 5 0 9',
    'bM24 5c8 0 13 6 13 14 0 9-7 16-13 17-6-1-13-8-13-17 0-8 5-14 13-14z',
    'fM17 18c0-3 2-6 5-7',
  ],
  target: ['bM24 6a18 18 0 1 0 .01 0z', 'pM24 13a11 11 0 1 0 .01 0z', 'bM24 20a4 4 0 1 0 .01 0z'],
};

/** The fixed colors figures are painted with, as in `ui/tokens.css`. */
export const FIGURE_PAINTS = {
  ink: '#161616',
  paper: '#ffffff',
  leaf: '#8fd694',
  gold: '#ffd84d',
  wood: '#d9a877',
  bad: '#ff7b72',
  'seat-0': '#7aa2ff',
  'seat-1': '#ff9a62',
  'seat-4': '#ff9ec4',
  'seat-5': '#6fd3e0',
  stone: '#c9cfdc',
  soot: '#6b6b6b',
} as const;
export type FigurePaint = keyof typeof FIGURE_PAINTS;

/** Colors of things that have one of their own. */
export const NATURAL: Partial<Record<LayeredFigure, FigurePaint>> = {
  star: 'gold',
  coin: 'gold',
  crown: 'gold',
  key: 'gold',
  lock: 'gold',
  bulb: 'gold',
  bolt: 'gold',
  sun: 'gold',
  moon: 'gold',
  face: 'gold',
  leaf: 'leaf',
  sprout: 'leaf',
  tree: 'leaf',
  chest: 'wood',
  crate: 'wood',
  heart: 'bad',
  fruit: 'bad',
  mushroom: 'bad',
  bug: 'bad',
  flame: 'seat-1',
  fish: 'seat-1',
  cat: 'seat-1',
  drop: 'seat-0',
  wave: 'seat-0',
  gem: 'seat-5',
  cloud: 'paper',
  ghost: 'paper',
  eye: 'paper',
  clock: 'paper',
  rock: 'stone',
  mountain: 'stone',
  sword: 'stone',
  bomb: 'soot',
  dog: 'wood',
  cow: 'soot',
  pig: 'bad',
  sheep: 'stone',
  hen: 'bad',
  penguin: 'soot',
  whale: 'seat-0',
  octopus: 'bad',
  crab: 'bad',
  bird: 'seat-0',
  frog: 'leaf',
  bee: 'gold',
  monkey: 'wood',
  elephant: 'stone',
  robot: 'stone',
  alien: 'leaf',
  carrot: 'seat-1',
  egg: 'paper',
  cake: 'seat-1',
  bread: 'wood',
  cherry: 'bad',
  cactus: 'leaf',
  island: 'gold',
  snowflake: 'seat-5',
  trophy: 'gold',
  bell: 'gold',
  door: 'wood',
  bone: 'paper',
  target: 'bad',
};

/** The paint of each kind of layer. `b`, the body, takes the color it is given. */
export const LAYER_PAINTS: Record<string, FigurePaint> = {
  p: 'paper',
  l: 'leaf',
  g: 'gold',
  w: 'wood',
  k: 'ink',
};

export const isFigure = (name: string): name is LayeredFigure => Object.hasOwn(FIGURES, name);

/** One figure as an SVG document, whose body is `currentColor`. */
export function figureSvg(name: LayeredFigure): string {
  const paths = FIGURES[name].map((layer) => {
    const k = layer[0];
    const fill = k === 'b' ? 'currentColor' : (FIGURE_PAINTS[LAYER_PAINTS[k]] ?? 'none');
    const more =
      (name === 'ring' ? ' fill-rule="evenodd"' : '') +
      (k === 'f' ? ' stroke-width="2.2" opacity="0.45"' : '');
    return `<path d="${layer.slice(1)}" fill="${fill}"${more}/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" stroke="${FIGURE_PAINTS.ink}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`;
}
