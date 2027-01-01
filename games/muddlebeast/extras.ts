import type { Part } from './bodies';
import type { Outline } from './outline';
import {
  type At,
  arc,
  at,
  ball,
  bend,
  blob,
  box,
  cut,
  dot,
  egg,
  fine,
  flat,
  k,
  leaf,
  line,
  pair,
  pen,
  type S,
  star,
  thin,
  tube,
  wash,
} from './pen';
import type { Trait } from './traits';

export type Spot = 'top' | 'back' | 'tail' | 'face';

/**
 * Something extra. Top extras rise from the crown, back extras grow up and
 * left from the shoulders, tails reach left, and face extras reach right.
 */
export interface Extra extends Part {
  spot: Spot;
  art: S[];
  /** One of a pair, set either side of the crown. */
  ears?: boolean;
  /** Drawn over the body. */
  front?: boolean;
  /** For face extras: sits at the mouth instead of the nose. */
  mouth?: boolean;
  /** For back extras: hangs from the side of the back. */
  flank?: boolean;
  /** For back extras: one of a pair of wings, spread either side. */
  wings?: boolean;
  /** For back extras that must stay upright. */
  upright?: boolean;
  /** For face extras that leave the mouth showing. */
  open?: boolean;
  /** How many of the fitted shapes go behind the body. */
  behind?: number;
  /** Draws the extra to suit the body it is on, in place of `art`. */
  fit?: (f: Fit) => S[];
}

/** What an extra that shapes itself knows about where it goes. */
export interface Fit {
  /** The usual place for the extra. */
  at: At;
  /** The body's outline, and that of the part the face is on. */
  body: Outline;
  head: Outline;
  /** The middle of the face and its size. */
  face: [x: number, y: number, scale: number];
  /** Where the ground is, or Infinity in the air. */
  floor: number;
  /** The left, top, and right of anything on the head. */
  clear: [left: number, top: number, right: number];
  /** Whether something is on the head, and whether something hangs on the back. */
  hatted: boolean;
  laden: boolean;
  tailed: boolean;
  neck?: [x: number, y: number, left: number, right: number];
  /** How far the back runs, from the tail end to where the head begins. */
  spine: [from: At, to: At];
}

const X = (
  spot: Spot,
  id: string,
  name: string,
  cost: number,
  traits: Trait[],
  does: string,
  art: S[],
  o: Partial<Extra> = {},
): Extra => ({ spot, id, name, cost, traits, does, art, ...o });

const hat = { front: true };
const neck = { front: true, mouth: true, open: true };

/** One spike rising from (x, y) along `deg`. */
function spike(x: number, y: number, deg: number, half: number, len: number): S {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const p = (u: number, v: number) => [x + c * u - s * v, y + s * u + c * v];
  return cut('paper', ...p(-14, -half), ...p(len, 0), ...p(-14, half));
}

/** Spikes following the back from the tail toward the head. */
function spikes({ body, spine: [from, to], hatted }: Fit): S[] {
  const [l, t, r, b] = body.box;
  const [cx, cy] = [(l + r) / 2, (t + b) / 2 + 6];
  const deg = ([x, y]: At) => {
    const d = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    return d < 0 ? d + 360 : d;
  };
  const edge = (d: number): At => {
    const a = (d * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (let n = 130; n > 0; n -= 3) {
      const [x, y] = [cx + c * n, cy + s * n];
      if (y < t || y > b || x < l || x > r) continue;
      const [x0, x1] = body.across(y);
      if (x >= x0 && x <= x1) return [x, y];
    }
    return [cx, cy];
  };
  const d0 = deg(from);
  const d1 = deg(to) - (hatted ? 16 : 0);
  const pts = Array.from({ length: 17 }, (_, i) => edge(d0 + ((d1 - d0) * i) / 16));
  const run = [0];
  for (let i = 1; i < pts.length; i++)
    run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = run[16];
  const along = (u: number): At => {
    const v = Math.max(0, Math.min(len, u));
    let i = 1;
    while (i < 16 && run[i] < v) i++;
    const f = (v - run[i - 1]) / (run[i] - run[i - 1] || 1);
    return [
      pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f,
      pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f,
    ];
  };
  const n = Math.max(3, Math.min(5, Math.round(len / 32) + 1));
  const out: S[] = [];
  for (let i = 0; i < n; i++) {
    const u = (len * i) / (n - 1);
    const [x, y] = along(u);
    // Lean each spike the way the edge faces there.
    const [ax, ay] = along(u - 14);
    const [bx, by] = along(u + 14);
    const d = deg([x, y]);
    let face = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI - 90;
    while (face < d - 180) face += 360;
    while (face > d + 180) face -= 360;
    const mid = 1 - Math.abs(i - (n - 1) / 2) / n;
    out.push(spike(x, y, (d + face) / 2, Math.min(17, len / (n - 1) / 2.1), 28 + 12 * mid));
  }
  return out;
}

/** A cape whose hem hangs `len` below the shoulders. */
function cape(len: number): S[] {
  const y = (v: number) => -30 + ((v + 30) * len) / 108;
  return [
    blob(
      'deep',
      70,
      y(-30),
      10,
      y(-30),
      -36,
      y(-6),
      -64,
      y(30),
      ...k(-84, y(66)),
      -58,
      y(62),
      -42,
      y(76),
      -22,
      y(64),
      -4,
      y(78),
      40,
      y(56),
    ),
    thin(-10, y(0), -46, y(50)),
  ];
}

/** An anchor on a line, its foot `drop` below where the line starts. */
function anchor(drop: number, low: boolean): S[] {
  const x = -58;
  const foot = drop - 4;
  const top = foot - 52;
  const rope = low
    ? line(10, 0, -22, 12, x + 8, top - 10, x, top)
    : line(10, 0, -24, Math.min(-10, top - 6), x + 6, Math.min(-24, top - 22), x, top);
  return [
    pen(rope, 5),
    pen(bend(x, top + 6, x, foot - 2), 8),
    pen(bend(x - 14, top + 18, x + 14, top + 18), 7),
    pen(line(x - 24, foot - 22, x - 16, foot - 6, x, foot, x + 16, foot - 6, x + 24, foot - 22), 8),
    ball(x, top, 7, 'paper', 4),
  ];
}

/** Where something worn around the neck goes: x, y, and size. */
function collar({ head, neck, face: [fx, fy, fs] }: Fit): [number, number, number] {
  const s = Math.max(fs, 0.85);
  if (neck) return [neck[0], neck[1], s];
  const x = fx + 6 * fs;
  const bottom = head.down(x)[1];
  return [x, Math.min(fy + 42 * s, bottom - 16), s];
}

/** A band worn from one side of the body to the other. */
function worn(f: Fit, band: (l: number, r: number, mid: number) => S[]): S[] {
  const [x, y, s] = collar(f);
  const [l, r] = f.neck ? [f.neck[2], f.neck[3]] : f.head.across(y + 4);
  return at(band((l - x) / s, (r - x) / s, 0), x, y, { scale: s });
}

function bell(l: number, r: number, mid: number): S[] {
  const m = (l + r) / 2;
  return [
    blob('deep', ...k(l, -4), m, 2, ...k(r, -4), ...k(r, 6), m, 12, ...k(l, 6)),
    ball(mid, 20, 11, 'paper'),
    dot(mid, 24, 3.5),
  ];
}

function scarf(l: number, r: number, mid: number): S[] {
  const m = (l + r) / 2;
  return [
    cut('deep', mid - 24, 4, mid - 10, 4, mid - 16, 28, mid - 32, 24),
    blob('deep', l - 2, -6, m, 0, r + 2, -6, r + 3, 8, m, 16, l - 3, 8),
    pen(bend(mid + 4, 5, mid + 4, 10), 4, 'paper'),
    pen(bend(mid + 15, 4, mid + 16, 9), 4, 'paper'),
  ];
}

const bowtie = [...pair([cut('deep', 0, 0, 22, -12, 22, 12)]), ball(0, 0, 6, 'paper', 3.5)];

function snorkel(out: number, up: number): S[] {
  return [
    ...tube('deep', 8, -14, 6, ...k(out - 14, 10), out - 4, 6, ...k(out, -8), out, up),
    box(out - 7, up - 14, 14, 16, 3, 'paper', 3.5),
  ];
}

function pincer(arm: 'accent' | 'deep', x: number, y: number, from = x - 30): S[] {
  return [
    ...tube(arm, 8, from, y + 8, (from + x) / 2 + 4, y + 12, x + 8, y + 2),
    ...at(
      [blob('deep', ...k(4, 4), 10, -18, ...k(40, -24), ...k(26, -6), ...k(44, 4), 24, 16)],
      x,
      y,
    ),
  ];
}

const windKey = [
  pen(bend(20, 0, -30, 0), 8),
  egg(-44, -16, 14, 16, 'paper'),
  egg(-44, 16, 14, 16, 'paper'),
  dot(-46, -16, 5),
  dot(-46, 16, 5),
];

function balloon(x: number, y: number): S[] {
  return [
    thin(10, 10, x * 0.6, y * 0.3, x, y + 34),
    cut('deep', x, y + 28, x - 7, y + 38, x + 7, y + 38),
    egg(x, y, 27, 31, 'deep'),
    pen(line(...arc(x, y, 17, 20, 190, 240, 3)), 5, 'paper'),
  ];
}

export const EXTRAS: Extra[] = [
  // Top
  X(
    'top',
    'tophat',
    'Top hat',
    2,
    ['charm', 'carry'],
    'dresses up for the grandest occasion',
    [
      cut('ink', -20, 0, -23, -50, 23, -50, 20, 0),
      flat('deep', -19, -16, 19, -16, 18.5, -6, -18.5, -6),
      box(-36, -6, 72, 11, 5, 'ink'),
    ],
    hat,
  ),
  X(
    'top',
    'beanie',
    'Bobble hat',
    1,
    ['warm', 'cozy'],
    'keeps its head warm',
    [
      ball(0, -44, 11, 'paper'),
      blob('deep', ...k(-32, 4), -28, -24, 0, -40, 28, -24, ...k(32, 4)),
      box(-36, -8, 72, 18, 8, 'paper'),
      fine(bend(-14, -2, -14, 4)),
      fine(bend(0, -2, 0, 4)),
      fine(bend(14, -2, 14, 4)),
    ],
    hat,
  ),
  X(
    'top',
    'antlers',
    'Antlers',
    2,
    ['grab', 'carry'],
    'catches and carries things on its antlers',
    [
      pen(line(0, 12, 8, -16, 22, -40, 20, -62), 7),
      pen(line(10, -20, 34, -24, 42, -38), 6),
      pen(line(20, -38, 6, -48, 4, -60), 6),
    ],
    { ears: true },
  ),
  X(
    'top',
    'bunny',
    'Bunny ears',
    1,
    ['sniff', 'see'],
    'senses trouble from far away',
    [blob('accent', ...leaf(-4, 16, 84, 17, -78)), wash('tint', ...leaf(0, 2, 58, 7, -78))],
    { ears: true },
  ),
  X(
    'top',
    'cat',
    'Pointy ears',
    1,
    ['sneak', 'sniff'],
    'picks up the faintest trail',
    [cut('accent', -18, 14, 10, -34, 20, 16), flat('deep', -6, 8, 8, -18, 12, 10)],
    { ears: true },
  ),
  X(
    'top',
    'horns',
    'Horns',
    1,
    ['tough', 'dig'],
    'butts its way through',
    [blob('paper', -12, 14, 14, 14, 26, -14, ...k(18, -40), 8, -14)],
    { ears: true },
  ),
  X(
    'top',
    'propeller',
    'Propeller',
    3,
    ['fly', 'cool'],
    'whirrs straight up',
    [
      pen(bend(0, -20, 0, -44), 5),
      blob('deep', ...k(-28, 6), -22, -16, 0, -26, 22, -16, ...k(28, 6)),
      blob('paper', ...leaf(0, -46, 52, 11, 186)),
      blob('paper', ...leaf(0, -46, 52, 11, -6)),
      ball(0, -46, 6, 'ink'),
      thin(-62, -58, -66, -50, -62, -42),
      thin(62, -58, 66, -50, 62, -42),
    ],
    hat,
  ),
  X('top', 'sprout', 'Sprout', 1, ['cool', 'sneak'], 'thrives in leafy shade', [
    pen(line(0, 8, -2, -14, 2, -30), 5),
    blob('deep', ...leaf(2, -28, 38, 13, -30)),
    blob('deep', ...leaf(0, -22, 30, 11, 205)),
  ]),
  X(
    'top',
    'crown',
    'Crown',
    2,
    ['charm'],
    'expects to be obeyed',
    [
      cut('paper', -26, 6, -30, -32, -13, -16, 0, -38, 13, -16, 30, -32, 26, 6),
      dot(0, -6, 5, 'deep'),
      dot(-16, -5, 3.5, 'deep'),
      dot(16, -5, 3.5, 'deep'),
    ],
    hat,
  ),
  X('top', 'umbrella', 'Umbrella', 2, ['dry', 'cool'], 'stays dry under its own roof', [
    pen(bend(0, 10, 0, -60), 5),
    cut('deep', ...arc(0, -44, 70, 44, 180, 360, 12), 47, -52, 23, -44, 0, -52, -23, -44, -47, -52),
    fine(line(0, -88, -18, -70, -23, -46)),
    fine(line(0, -88, 18, -70, 23, -46)),
  ]),
  X(
    'top',
    'antennae',
    'Antennae',
    1,
    ['sniff', 'glow'],
    'feels what is coming',
    [line(-4, 10, 0, -18, 14, -36), ball(16, -40, 9, 'paper')],
    { ears: true },
  ),
  X('top', 'lure', 'Lantern', 2, ['glow', 'see'], 'lights its own way', [
    pen(line(-6, 10, -4, -36, 30, -56, 58, -40), 5),
    pen(bend(58, -2, 58, 6), 3.5),
    pen(bend(80, -24, 88, -24), 3.5),
    pen(bend(74, -8, 80, -2), 3.5),
    pen(bend(74, -40, 80, -46), 3.5),
    ball(58, -24, 14, 'paper'),
    dot(58, -24, 6, 'accent'),
  ]),
  X(
    'top',
    'sunhat',
    'Sun hat',
    1,
    ['cool', 'dry'],
    'keeps the glare off',
    [
      egg(0, 0, 58, 11, 'paper'),
      blob('paper', ...k(-28, 0), -22, -26, 0, -34, 22, -26, ...k(28, 0)),
      cut('deep', -27, -12, 27, -12, 28, -1, -28, -1),
    ],
    hat,
  ),

  X('top', 'crest', 'Plume', 1, ['loud', 'charm'], 'makes sure it gets noticed', [
    blob('deep', ...leaf(-4, 10, 56, 12, 230)),
    blob('paper', ...leaf(0, 10, 64, 13, 265)),
    blob('deep', ...leaf(4, 10, 52, 12, 300)),
  ]),
  X(
    'top',
    'helmet',
    'Hard hat',
    1,
    ['tough', 'dig'],
    'is ready for falling rocks',
    [
      blob('paper', ...k(-30, 4), -26, -22, 0, -36, 26, -22, ...k(30, 4)),
      box(-8, -38, 16, 36, 6, 'deep', 3.5),
      box(-40, -2, 86, 11, 5, 'paper'),
    ],
    hat,
  ),

  // Back
  X(
    'back',
    'wings',
    'Wings',
    3,
    ['fly', 'reach'],
    'flaps off into the sky',
    [
      blob(
        'paper',
        24,
        28,
        14,
        -24,
        -24,
        -62,
        ...k(-78, -78),
        -76,
        -56,
        -62,
        -46,
        ...k(-80, -40),
        -66,
        -24,
        -48,
        -22,
        ...k(-60, -8),
        -40,
        2,
        -22,
        4,
        -8,
        22,
      ),
      thin(-52, -46, -14, -18),
      thin(-40, -22, -10, -2),
    ],
    { wings: true },
  ),
  X(
    'back',
    'batwings',
    'Bat wings',
    2,
    ['fly', 'sneak'],
    'flits about after dusk',
    [
      cut(
        'deep',
        20,
        20,
        -6,
        -40,
        -50,
        -70,
        -92,
        -40,
        -70,
        -36,
        -64,
        -12,
        -44,
        -16,
        -34,
        8,
        -14,
        6,
      ),
      fine(bend(-6, -40, -64, -12)),
      fine(bend(-6, -40, -34, 8)),
    ],
    { wings: true },
  ),
  X(
    'back',
    'buzz',
    'Buzz wings',
    2,
    ['fly', 'loud'],
    'hums from place to place',
    [blob('tint', ...leaf(10, 16, 104, 22, 232)), blob('paper', ...leaf(10, 18, 96, 19, 198))],
    { wings: true },
  ),
  X(
    'back',
    'spikes',
    'Spikes',
    1,
    ['tough'],
    'wears armor down its back',
    [-24, 0, 24].map((d) =>
      spike(Math.sin(d / 40) * 40, 30 - Math.cos(d / 40) * 40, 270 + d * 1.6, 15, 30),
    ),
    { fit: spikes },
  ),
  X('back', 'sail', 'Sail fin', 2, ['swim', 'quick'], 'catches wind and current', [
    blob('deep', 56, 20, 10, -40, ...k(-40, -76), -32, -30, -30, 24, 10, 44),
    thin(10, 0, -24, -50),
    thin(-12, 10, -28, -24),
  ]),
  X(
    'back',
    'pack',
    'Backpack',
    2,
    ['carry'],
    'packs for every occasion',
    [
      box(-46, -40, 56, 76, 16, 'deep'),
      box(-52, -50, 64, 20, 10, 'paper'),
      box(-52, 0, 26, 26, 7, 'tint'),
    ],
    { flank: true },
  ),
  X('back', 'balloon', 'Balloon', 2, ['fly', 'carry'], 'floats gently upward', balloon(-22, -84), {
    upright: true,
    fit: ({ at: [x, y], clear: [l, t] }) => {
      const bx = Math.min(-22, l - x - 32);
      const by = bx < -40 ? Math.max(-84, Math.min(-66, t - y + 20)) : -84;
      return at(balloon(Math.max(bx, -80), by), x, y);
    },
  }),
  X(
    'back',
    'rocket',
    'Jetpack',
    3,
    ['fly', 'quick'],
    'blasts off in a hurry',
    [
      ...at(
        [
          blob('tint', -11, 30, 11, 30, 10, 46, ...k(0, 62), -10, 46),
          blob('muted', ...k(-16, 32), -16, -16, 0, -44, 16, -16, ...k(16, 32)),
          cut('deep', -16, 8, -28, 34, -16, 30),
          ball(0, -6, 7, 'paper', 3.5),
        ],
        -18,
        0,
        { turn: -15, scale: 1.15 },
      ),
    ],
    { flank: true },
  ),
  X('back', 'cape', 'Cape', 2, ['charm', 'warm'], 'makes a grand entrance', cape(96), {
    flank: true,
    fit: ({ at: [x, y], floor, tailed }) =>
      at(cape(Math.max(56, Math.min(tailed ? 70 : 100, floor - y + 22))), x, y),
  }),

  X(
    'back',
    'basket',
    'Fruit basket',
    2,
    ['carry', 'charm'],
    'brings snacks for everyone',
    [
      ball(-24, -22, 12, 'deep'),
      ball(-4, -28, 12, 'paper'),
      ball(-14, -40, 11, 'accent'),
      cut('muted', -46, -20, 18, -20, 10, 24, -38, 24),
      pen(bend(-40, -6, 14, -6), 3, 'paper'),
      pen(bend(-38, 8, 12, 8), 3, 'paper'),
    ],
    { upright: true },
  ),

  X(
    'back',
    'shellpack',
    'Snail shell',
    2,
    ['cozy', 'dry'],
    'carries its own little house',
    [
      ball(-14, 6, 44, 'deep'),
      pen(line(14, 30, -30, 34, -42, 0, -16, -22, 8, -6, 0, 14, -16, 10, -14, -2), 4, 'tint'),
    ],
    { flank: true },
  ),
  X(
    'back',
    'wind',
    'Clock key',
    1,
    ['quick', 'steady'],
    'keeps going and going',
    at(windKey, 0, 14, { turn: 20 }),
    {
      flank: true,
      // Wound up high when a tail is in the way.
      fit: ({ at: [x, y], tailed }) =>
        tailed
          ? at(windKey, x + 14, y - 18, { turn: 50, scale: 0.9 })
          : at(windKey, x, y + 14, { turn: 20 }),
    },
  ),

  // Tail
  X('tail', 'curl', 'Curly tail', 1, ['grab', 'reach'], 'hangs on by its tail', [
    ...tube('accent', 10, 14, 0, -24, 4, -50, -16, -48, -44, -28, -48, -24, -32),
  ]),
  X('tail', 'fishtail', 'Fish tail', 2, ['swim', 'quick'], 'swishes through the deep', [
    blob('deep', 16, -12, -24, -8, ...k(-66, -40), -54, 0, ...k(-66, 40), -24, 8, 16, 12),
    thin(-28, 0, -46, 0),
  ]),
  X('tail', 'brush', 'Bushy tail', 2, ['warm', 'cozy'], 'stays snug with its fluffy tail', [
    blob('accent', 14, 10, -30, 20, -66, -6, -70, -50, ...k(-52, -70), -40, -36, -10, -14, 14, -10),
    wash('paper', -66, -40, -64, -54, -53, -64, -48, -46, -56, -36),
  ]),
  X('tail', 'fan', 'Fan tail', 3, ['charm', 'cool'], 'shows off a splendid fan', [
    ...[175, 203, 231, 259].flatMap((d) => {
      const r = (d * Math.PI) / 180;
      return [
        blob('deep', ...leaf(10, 0, 100, 20, d)),
        dot(10 + Math.cos(r) * 72, Math.sin(r) * 72, 8, 'paper'),
      ];
    }),
  ]),
  X('tail', 'club', 'Club tail', 2, ['tough', 'dig'], 'knocks obstacles aside', [
    ...tube('accent', 12, 14, 0, -20, 8, -46, 0),
    cut('muted', ...star(-56, -2, 26, 17, 7)),
  ]),
  X('tail', 'paddle', 'Paddle tail', 1, ['swim', 'loud'], 'slaps the water for attention', [
    blob('muted', 14, -8, -30, -14, -64, -4, -66, 14, -30, 18, 14, 10),
    pen(bend(-50, -6, -36, 12), 3, 'soft'),
    pen(bend(-32, -8, -18, 10), 3, 'soft'),
  ]),
  X('tail', 'bolt', 'Zigzag tail', 2, ['glow', 'quick'], 'crackles with energy', [
    cut(
      'paper',
      14,
      -6,
      -20,
      -14,
      -14,
      -30,
      -44,
      -40,
      -36,
      -54,
      -76,
      -66,
      -60,
      -36,
      -66,
      -26,
      -38,
      -18,
      -44,
      -2,
      14,
      10,
    ),
  ]),
  X('tail', 'rudder', 'Kite tail', 1, ['fly', 'steady'], 'holds steady on the breeze', [
    line(10, 0, -24, 8, -50, -8, -80, -4),
    fine(cut('deep', -30, 6, -42, -6, -42, 18, -30, 6, -18, -6, -18, 18)),
    fine(cut('deep', -72, -5, -84, -17, -84, 7, -72, -5, -60, -17, -60, 7)),
  ]),

  X(
    'tail',
    'anchor',
    'Anchor tail',
    2,
    ['steady', 'grab'],
    'drops anchor in any gale',
    anchor(28, false),
    {
      fit: ({ at: [x, y], floor, laden }) => {
        const drop = floor - y;
        if (drop > 200) return at(anchor(laden ? 50 : 30, true), x, y);
        return at(anchor(drop, laden), x, y);
      },
    },
  ),

  X('tail', 'lamp', 'Glow tail', 1, ['glow', 'charm'], 'glows like a night light', [
    ...tube('accent', 9, 14, 0, -20, 6, -40, -8),
    ball(-50, -14, 17, 'paper'),
    dot(-50, -14, 8, 'accent'),
    pen(bend(-50, -40, -50, -48), 3.5),
    pen(bend(-76, -14, -84, -14), 3.5),
    pen(bend(-69, -33, -75, -39), 3.5),
  ]),

  // Face
  X(
    'face',
    'bell',
    'Bell collar',
    1,
    ['loud', 'charm'],
    'jingles wherever it goes',
    bell(-34, 38, 4),
    {
      ...neck,
      fit: (f) => worn(f, bell),
    },
  ),
  X(
    'face',
    'snout',
    'Snout',
    1,
    ['sniff', 'dig'],
    'roots out buried treasure',
    [box(-8, -14, 34, 28, 12, 'accent'), egg(24, 0, 10, 15, 'tint'), dot(22, -5, 3), dot(22, 5, 3)],
    { front: true },
  ),
  X(
    'face',
    'trunk',
    'Trunk',
    2,
    ['grab', 'sniff'],
    'reaches for things with its trunk',
    [
      ...tube('accent', 15, -8, 0, 16, 4, 30, 26, 46, 30, 54, 16),
      dot(-10, 0, 11, 'accent'),
      thin(18, 0, 10, 10),
      thin(28, 12, 18, 18),
    ],
    { front: true },
  ),
  X(
    'face',
    'beak',
    'Beak',
    1,
    ['dig', 'grab'],
    'pecks open the toughest seeds',
    [blob('deep', -8, -14, 22, -11, ...k(46, 6), 18, 14, -8, 13), thin(-5, 2, 34, 5)],
    { front: true },
  ),
  X(
    'face',
    'tache',
    'Mustache',
    1,
    ['charm'],
    'twirls a magnificent mustache',
    [
      ...at(
        pair([blob('ink', ...k(0, -2), 14, -8, 26, 2, ...k(38, -8), 30, 10, 12, 10, ...k(0, 4))]),
        6,
        27,
        { scale: 0.9 },
      ),
    ],
    { front: true, mouth: true },
  ),
  X(
    'face',
    'snorkel',
    'Snorkel',
    2,
    ['swim', 'sneak'],
    'breathes while hidden below',
    snorkel(22, -62),
    {
      front: true,
      fit: ({ at: [x, y], face: [, , s], body, head, clear }) => {
        const k = Math.max(s, 0.85);
        let edge = Math.max(clear[2], x);
        for (let h = y; h > body.box[1]; h -= 8) edge = Math.max(edge, body.across(h)[1]);
        const out = Math.max(22, (edge - x) / k + 14);
        const up = Math.min(-62, (Math.max(clear[1] + 16, head.box[1] - 6) - y) / k);
        return at(snorkel(out, Math.max(up, -110)), x, y, { scale: k });
      },
    },
  ),
  X(
    'face',
    'horn',
    'Trumpet',
    2,
    ['loud'],
    'announces itself loudly',
    [
      cut('paper', -6, -6, 24, -6, 50, -26, 50, 26, 24, 6, -6, 6),
      egg(50, 0, 7, 26, 'deep'),
      pen(bend(66, -14, 76, -20), 3.5),
      pen(bend(68, 0, 80, 0), 3.5),
      pen(bend(66, 14, 76, 20), 3.5),
    ],
    { front: true },
  ),
  X('face', 'bowtie', 'Bow tie', 1, ['charm'], 'is ready for any party', bowtie, {
    ...neck,
    fit: (f) => {
      const [x, y, s] = collar(f);
      return at(bowtie, x, y + 4, { scale: s });
    },
  }),
  X(
    'face',
    'claws',
    'Pincers',
    2,
    ['grab', 'dig'],
    'grips tight with its pincers',
    [...pincer('deep', 22, -18), ...pincer('accent', 0, 18)],
    {
      front: true,
      open: true,
      behind: 3,
      fit: ({ at: [x, y], face: [, , s], body, floor }) => {
        const k = Math.max(s, 0.85);
        const low = Math.min(y + 10, floor - 26 * k);
        const edge = (d: number) => (body.across(low + d * k)[1] - x) / k;
        return at(
          [
            ...pincer('deep', Math.max(0, edge(-10)) + 26, -14, -20),
            ...pincer('accent', edge(16) + 4, 14, edge(16) - 16),
          ],
          x,
          low,
          { scale: k },
        );
      },
    },
  ),
  X(
    'face',
    'scarf',
    'Scarf',
    1,
    ['warm', 'cozy'],
    'bundles up against the chill',
    scarf(-38, 40, 4),
    {
      ...neck,
      fit: (f) => worn(f, scarf),
    },
  ),
  X(
    'face',
    'whiskers',
    'Whiskers',
    1,
    ['sniff', 'sneak'],
    'feels its way in the dark',
    [
      ...at(
        [
          fine(bend(22, 20, 46, 14)),
          fine(bend(22, 26, 46, 30)),
          fine(bend(-10, 20, -34, 14)),
          fine(bend(-10, 26, -34, 30)),
          fine(cut('ink', 1, 15, 11, 15, 6, 20)),
        ],
        0,
        0,
      ),
    ],
    { front: true, mouth: true, open: true },
  ),
];
