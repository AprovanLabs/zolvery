import type { Part } from './bodies';
import {
  at,
  ball,
  bend,
  blob,
  box,
  cut,
  dot,
  egg,
  fine,
  k,
  line,
  patch,
  pen,
  type S,
  star,
  thin,
} from './pen';
import type { Trait } from './traits';

/** Eyes drawn around the middle of the face. */
export interface Eyes extends Part {
  art: S[];
  mouth: S[];
}

const smile = [thin(-4, 22, 6, 28, 16, 22)];
const grin = [
  fine(blob('ink', ...k(-6, 21), ...k(18, 21), 12, 32, 0, 32)),
  patch(6, 30, 5, 2.5, 'paper'),
];
const oh = [dot(6, 26, 4.5)];
const flatMouth = [fine(bend(-2, 25, 14, 25))];
const cat = [thin(-6, 22, 0, 27, 6, 22, 12, 27, 18, 22)];
const fangs = [
  fine(cut('paper', -2, 24, 4, 24, 1, 32)),
  fine(cut('paper', 10, 24, 16, 24, 13, 32)),
  thin(-6, 22, 7, 26, 20, 22),
];

const both = (one: S[], gap = 17) => [...at(one, -gap, 0), ...at(one, gap, 0)];
const shine = (x: number, y: number, r: number): S[] => [
  dot(x, y, r),
  dot(x + r * 0.35, y - r * 0.35, r * 0.36, 'paper'),
];

const E = (
  id: string,
  name: string,
  cost: number,
  traits: Trait[],
  does: string,
  art: S[],
  mouth: S[] = smile,
): Eyes => ({ id, name, cost, traits, does, art, mouth });

export const EYES: Eyes[] = [
  E('beads', 'Beady', 1, ['sneak'], 'watches without being noticed', both(shine(0, 0, 8.5)), cat),
  E(
    'googly',
    'Googly',
    1,
    ['charm'],
    'looks two ways at once',
    [ball(-17, 0, 14), dot(-12, 5, 7), ball(17, -2, 12), dot(13, -6, 6)],
    grin,
  ),
  E(
    'cyclops',
    'Cyclops',
    1,
    ['see'],
    'keeps one big eye on things',
    [ball(4, -4, 21), ...shine(9, -3, 11)],
    [thin(-2, 26, 6, 30, 14, 26)],
  ),
  E(
    'sleepy',
    'Sleepy',
    1,
    ['cozy'],
    'is always halfway to a nap',
    both([
      fine(blob('paper', ...k(-12, -2), ...k(12, -2), 8, 8, -8, 8)),
      dot(2, 3, 5),
      bend(-13, -3, 13, -3),
    ]),
    [thin(0, 24, 6, 26, 12, 24)],
  ),
  E('specs', 'Specs', 1, ['see'], 'spots the smallest details', [
    bend(-4, -2, 4, -2),
    ...both([ball(0, 0, 13), dot(3, 1, 4.5)]),
  ]),
  E(
    'goggles',
    'Goggles',
    2,
    ['swim', 'quick'],
    'sees clearly at full speed',
    [
      pen(bend(-33, -2, 33, -2), 9),
      ...both([ball(0, 0, 15, 'deep'), ball(0, 0, 9, 'paper', 3), dot(2, 1, 4)]),
    ],
    grin,
  ),
  E(
    'owl',
    'Owl eyes',
    2,
    ['glow', 'see'],
    'sees in the dark',
    both([ball(0, -2, 18, 'tint'), ...shine(2, -2, 11)], 18),
    [fine(cut('deep', 0, 14, 12, 14, 6, 26))],
  ),
  E(
    'trio',
    'Three eyes',
    2,
    ['see'],
    'never misses a thing',
    [
      ball(-20, 4, 10, 'paper', 4),
      dot(-17, 5, 5),
      ball(20, 4, 10, 'paper', 4),
      dot(23, 5, 5),
      ball(0, -14, 10, 'paper', 4),
      dot(3, -13, 5),
    ],
    oh,
  ),
  E(
    'grump',
    'Grumpy',
    1,
    ['tough', 'loud'],
    'scowls trouble away',
    [
      ...both([ball(0, 2, 11, 'paper', 4), dot(3, 4, 5)]),
      pen(bend(-30, -14, -6, -5), 6),
      pen(bend(30, -14, 6, -5), 6),
    ],
    fangs,
  ),
  E(
    'starry',
    'Starry',
    2,
    ['charm', 'glow'],
    'sparkles with delight',
    both([fine(cut('paper', ...star(0, 0, 16, 7.5)))]),
    grin,
  ),
  E(
    'shades',
    'Shades',
    1,
    ['cool', 'sneak'],
    'stays cool in any glare',
    [
      bend(-33, -6, 33, -6),
      cut('ink', -32, -10, -4, -10, -7, 8, -27, 8),
      cut('ink', 4, -10, 32, -10, 27, 8, 7, 8),
      pen(bend(-24, -3, -20, -3), 3, 'paper'),
      pen(bend(12, -3, 16, -3), 3, 'paper'),
    ],
    [thin(-2, 24, 10, 26, 18, 20)],
  ),
  E(
    'frog',
    'Frog eyes',
    1,
    ['swim', 'see'],
    'keeps watch above the waterline',
    both([ball(0, -6, 16, 'deep'), ball(0, -6, 11, 'paper', 3), patch(3, -5, 7, 4.5, 'ink')], 18),
    [thin(-14, 20, 6, 30, 26, 20)],
  ),
  E(
    'monocle',
    'Monocle',
    2,
    ['charm', 'see'],
    'inspects everything closely',
    [
      ...shine(-17, 0, 7),
      thin(-26, -14, -17, -18, -9, -15),
      thin(28, 10, 30, 26, 22, 36),
      ball(17, 0, 15, 'paper', 5),
      dot(20, 1, 5.5),
    ],
    [thin(-2, 25, 8, 26, 14, 23)],
  ),
  E(
    'many',
    'Many eyes',
    1,
    ['see', 'sneak'],
    'keeps watch on every side',
    [...shine(-22, 4, 6), ...shine(-8, -8, 8), ...shine(12, -8, 8), ...shine(25, 5, 6)],
    fangs,
  ),
  E(
    'visor',
    'Visor',
    2,
    ['tough', 'dry'],
    'shields its face from grit',
    [
      box(-36, -13, 72, 26, 13, 'ink'),
      pen(line(-22, 0, 0, 2, 24, 0), 6, 'tint'),
      dot(14, 1, 5, 'paper'),
    ],
    flatMouth,
  ),
  E(
    'lashes',
    'Lashes',
    1,
    ['charm'],
    'flutters its way past anyone',
    both([
      fine(bend(-8, -10, -13, -17)),
      fine(bend(0, -13, 0, -21)),
      fine(bend(8, -10, 13, -17)),
      egg(0, 0, 11, 13, 'paper', 4),
      ...shine(3, 2, 6.5),
    ]),
    cat,
  ),
];
