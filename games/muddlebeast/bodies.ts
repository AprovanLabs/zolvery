import {
  type At,
  arc,
  ball,
  blob,
  box,
  cut,
  dot,
  egg,
  fine,
  flat,
  k,
  line,
  patch,
  pen,
  puffs,
  type S,
  slab,
  tube,
  wash,
} from './pen';
import type { Trait } from './traits';

export interface Part {
  id: string;
  name: string;
  cost: number;
  traits: Trait[];
  /** What it does for the creature, finishing "It ...". */
  does: string;
}

/** A body drawn around its middle, facing right. */
export interface Body extends Part {
  art: S[];
  /** Middle of the eyes and how large they are drawn. */
  face: [x: number, y: number, scale: number];
  /** Where the crown of the head is. */
  top: At;
  /** Half the width of the crown, for ears. */
  brow: number;
  /** Upper back, where wings and packs sit. */
  back: At;
  tail: At;
  /** Left and right hips and their height. */
  hips: [x0: number, x1: number, y: number];
  /** Where a snout or beak grows from the front. */
  nose: At;
  /** How far ears sink below the crown, left and right. */
  sink?: At;
  /** The side of the back, where packs and capes hang. */
  flank?: At;
  /** Where the two wings join, and how far each turns clockwise. */
  wings: [left: At, right: At, turn?: At];
  /** For a long body: the index of the shape that is its head. */
  head?: number;
  /** Arms on the left and right, tucked away when something else goes there. */
  arms?: [S[], S[]];
  /** Where a collar goes, when not across the body below the face. */
  neck?: [x: number, y: number, left: number, right: number];
  /** Spines all around, which part to make room for extras. */
  spines?: boolean;
}

const B = (
  id: string,
  name: string,
  cost: number,
  traits: Trait[],
  does: string,
  rest: Omit<Body, keyof Part>,
): Body => ({ id, name, cost, traits, does, ...rest });

export const BODIES: Body[] = [
  B('puff', 'Puffball', 1, ['steady', 'cozy'], 'settles in comfortably', {
    art: [
      ball(0, 0, 62, 'accent'),
      patch(14, 30, 36, 24),
      dot(-34, -22, 7, 'deep'),
      dot(-42, -4, 4, 'deep'),
    ],
    face: [16, -12, 1],
    top: [8, -60],
    brow: 30,
    back: [-40, -40],
    tail: [-58, 16],
    hips: [-28, 28, 52],
    wings: [
      [-44, -26],
      [46, -26],
    ],
    nose: [62, 10],
  }),
  B('loaf', 'Loaf', 1, ['steady', 'sneak'], 'keeps low and steady', {
    art: [
      blob('accent', -84, 30, -80, -14, -40, -42, 30, -46, 72, -26, 86, 14, 70, 40, 0, 44),
      wash('tint', -50, 30, 0, 22, 56, 22, 62, 34, 0, 39),
      pen(line(-50, -30, -44, -14), 6, 'deep'),
      pen(line(-32, -36, -26, -20), 6, 'deep'),
    ],
    face: [40, -12, 0.95],
    top: [26, -44],
    brow: 26,
    sink: [2, 10],
    back: [-44, -40],
    flank: [-70, -14],
    tail: [-82, 8],
    hips: [-52, 50, 36],
    wings: [
      [-56, -28],
      [-18, -42],
      [-6, 4],
    ],
    neck: [44, 27, -10, 80],
    nose: [84, 10],
  }),
  B('bean', 'Beanpole', 1, ['reach', 'see'], 'stands tall over the crowd', {
    art: [
      blob(
        'accent',
        0,
        -84,
        38,
        -66,
        44,
        -10,
        46,
        50,
        24,
        78,
        -24,
        78,
        -46,
        50,
        -40,
        -10,
        -36,
        -66,
      ),
      patch(10, 40, 24, 30),
    ],
    face: [10, -42, 0.9],
    top: [4, -82],
    brow: 22,
    back: [-36, -30],
    flank: [-40, -6],
    tail: [-44, 44],
    hips: [-22, 22, 70],
    wings: [
      [-30, -14],
      [32, -14],
    ],
    nose: [46, -20],
  }),
  B('pear', 'Pear', 1, ['steady', 'carry'], 'is hard to tip over', {
    art: [
      blob(
        'accent',
        6,
        -74,
        34,
        -58,
        40,
        -22,
        66,
        18,
        62,
        56,
        20,
        72,
        -30,
        70,
        -64,
        50,
        -62,
        14,
        -36,
        -22,
        -24,
        -60,
      ),
      patch(12, 38, 38, 26),
    ],
    face: [12, -36, 0.85],
    top: [6, -72],
    brow: 20,
    back: [-40, -22],
    flank: [-54, 10],
    tail: [-62, 34],
    hips: [-32, 32, 64],
    wings: [
      [-40, -10],
      [42, -10],
    ],
    nose: [44, -14],
  }),
  B('brick', 'Brick', 2, ['tough', 'carry'], 'balances loads on its flat top', {
    art: [
      box(-62, -56, 124, 112, 22, 'accent'),
      slab(-30, 18, 76, 28, 12, 'tint'),
      dot(-48, -42, 3.5),
      dot(48, 42, 3.5),
      dot(48, -42, 3.5),
      dot(-48, 42, 3.5),
    ],
    face: [12, -18, 1],
    top: [8, -56],
    brow: 36,
    sink: [2, 2],
    back: [-50, -44],
    tail: [-60, 20],
    hips: [-36, 36, 50],
    wings: [
      [-50, -24],
      [50, -24],
    ],
    nose: [64, 4],
  }),
  B('fluff', 'Fluff', 2, ['warm', 'cozy'], 'stays toasty in thick fur', {
    art: [
      blob('accent', ...puffs(0, 0, 64, 58, 12, 0.13)),
      wash('tint', ...puffs(12, 28, 32, 20, 8, 0.16)),
    ],
    face: [14, -12, 1],
    top: [8, -58],
    brow: 30,
    back: [-44, -38],
    tail: [-60, 14],
    hips: [-28, 28, 50],
    wings: [
      [-46, -26],
      [48, -26],
    ],
    nose: [64, 10],
  }),
  B('drop', 'Droplet', 1, ['swim', 'dry'], 'slips through water', {
    art: [
      blob(
        'accent',
        -14,
        -70,
        6,
        -72,
        32,
        -46,
        58,
        -6,
        58,
        36,
        28,
        62,
        -28,
        62,
        -58,
        36,
        -58,
        -6,
        -34,
        -46,
      ),
      patch(12, 34, 34, 20),
      pen(line(-40, 0, -44, 18), 6, 'tint'),
    ],
    face: [12, -2, 0.95],
    top: [-2, -70],
    brow: 20,
    sink: [16, 16],
    back: [-38, -32],
    flank: [-54, 0],
    tail: [-58, 24],
    hips: [-26, 26, 56],
    wings: [
      [-38, -18],
      [38, -18],
    ],
    nose: [62, 18],
  }),
  B('shell', 'Tortoise', 2, ['tough', 'dry'], 'carries a roof wherever it goes', {
    art: [
      egg(66, 2, 44, 40, 'accent'),
      blob('deep', ...k(-84, 30), -76, -16, -44, -48, -4, -54, 34, -38, 50, -4, ...k(52, 30)),
      cut('accent', -34, -14, -16, -30, 4, -14, -4, 8, -26, 8),
      fine(line(-16, -30, -14, -52)),
      fine(line(-34, -14, -70, -20)),
      fine(line(4, -14, 34, -32)),
      fine(line(-26, 8, -40, 26)),
      fine(line(-4, 8, 10, 26)),
      box(-90, 24, 148, 18, 9, 'tint'),
    ],
    face: [76, -4, 0.74],
    top: [70, -36],
    brow: 18,
    back: [-36, -50],
    flank: [-70, -16],
    tail: [-86, 30],
    hips: [-56, 36, 38],
    wings: [
      [-54, -32],
      [-14, -50],
      [-6, 4],
    ],
    head: 0,
    neck: [78, 30, 50, 102],
    nose: [110, 14],
  }),
  B('rock', 'Boulder', 2, ['tough', 'steady'], 'sits as firm as a mountain', {
    art: [
      cut('accent', -70, 44, -76, -4, -46, -50, 6, -64, 56, -42, 76, 6, 64, 48, 0, 56),
      flat('deep', -71, 10, -44, 30, -10, 40, 30, 40, 70, 18, 62, 46, 0, 53, -68, 42),
      fine({ path: [-46, -50, -34, -30, -42, -18], line: 'ink' }),
      fine({ path: [64, 48, 50, 34], line: 'ink' }),
    ],
    face: [16, -14, 1],
    top: [10, -60],
    brow: 30,
    back: [-46, -44],
    tail: [-72, 20],
    hips: [-36, 36, 48],
    wings: [
      [-52, -26],
      [54, -26],
    ],
    nose: [74, 8],
  }),
  B('worm', 'Wiggler', 1, ['dig', 'sneak'], 'squeezes through tight gaps', {
    art: [
      ball(-74, 22, 22, 'accent'),
      ball(-48, 12, 28, 'accent'),
      ball(-16, 8, 32, 'accent'),
      ball(34, -10, 46, 'accent'),
      patch(42, 14, 26, 15),
      dot(-50, 2, 6, 'deep'),
      dot(-22, -6, 7, 'deep'),
    ],
    face: [42, -18, 0.82],
    top: [36, -54],
    brow: 22,
    back: [-30, -20],
    flank: [-56, -6],
    tail: [-92, 22],
    hips: [-50, 44, 34],
    wings: [
      [-62, -6],
      [-34, -20],
      [-4, 14],
    ],
    head: 3,
    neck: [44, 20, 4, 70],
    nose: [82, 2],
  }),
  B('prickle', 'Prickle', 2, ['tough', 'grab'], 'makes everyone think twice', {
    art: [ball(0, 0, 58, 'accent'), patch(12, 28, 32, 20)],
    spines: true,
    face: [14, -10, 0.95],
    top: [8, -58],
    brow: 28,
    back: [-42, -40],
    tail: [-58, 16],
    hips: [-26, 26, 52],
    wings: [
      [-44, -24],
      [46, -24],
    ],
    nose: [60, 10],
  }),
  B('jelly', 'Jelly', 2, ['swim', 'glow'], 'drifts and shimmers', {
    art: [
      blob(
        'accent',
        ...k(-66, 34),
        -62,
        -14,
        -36,
        -50,
        0,
        -62,
        36,
        -50,
        62,
        -14,
        ...k(66, 34),
        50,
        48,
        33,
        36,
        16,
        48,
        0,
        36,
        -16,
        48,
        -33,
        36,
        -50,
        48,
      ),
      pen(line(...arc(0, 0, 48, 46, 200, 240, 3)), 6, 'tint'),
      dot(-36, 18, 6, 'tint'),
      dot(44, 22, 5, 'tint'),
      dot(-18, 26, 4, 'tint'),
    ],
    face: [12, -8, 1],
    top: [6, -60],
    brow: 28,
    back: [-44, -38],
    tail: [-62, 16],
    hips: [-34, 34, 40],
    wings: [
      [-46, -22],
      [48, -22],
    ],
    nose: [64, 12],
  }),
  B('cactus', 'Cactus', 2, ['cool', 'tough'], 'stores water for dry days', {
    art: [
      box(-44, -78, 88, 150, 44, 'accent'),
      pen(line(-24, -50, -26, 50), 4, 'deep'),
      pen(line(-8, 20, -8, 58), 4, 'deep'),
      pen(line(24, 22, 24, 54), 4, 'deep'),
    ],
    arms: [
      tube('accent', 18, -30, 20, -62, 16, -66, -14),
      tube('accent', 16, 30, 48, 62, 46, 66, 28),
    ],
    face: [10, -36, 0.88],
    top: [4, -76],
    brow: 22,
    back: [-40, -40],
    flank: [-44, -10],
    tail: [-42, 46],
    hips: [-22, 22, 64],
    wings: [
      [-34, -14],
      [34, -14],
    ],
    nose: [42, -16],
  }),
  B('shroom', 'Toadstool', 1, ['dry', 'sneak'], 'brings its own shade', {
    art: [
      blob('tint', -40, -10, 40, -10, 48, 44, 32, 72, -32, 72, -48, 44),
      blob('accent', ...k(-80, -14), -62, -54, -20, -78, 24, -78, 64, -52, ...k(80, -14), 0, -4),
      patch(-40, -40, 12, 10, 'paper'),
      patch(4, -60, 14, 9, 'paper'),
      patch(44, -36, 10, 9, 'paper'),
      dot(-8, -28, 6, 'paper'),
    ],
    face: [8, 18, 0.8],
    top: [4, -78],
    brow: 32,
    sink: [10, 10],
    back: [-50, -40],
    flank: [-50, 20],
    tail: [-44, 50],
    hips: [-22, 22, 68],
    wings: [
      [-58, -30],
      [58, -30],
      [-6, -6],
    ],
    nose: [46, 38],
  }),
];
