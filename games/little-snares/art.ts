// The look of every piece, shared by the board and the pictures of entries.
// Each piece is drawn around its own middle in a square 48 wide.
import { type Accent, placeShapes, type Scene, type ScenePaint, type SceneShape } from 'zolvery';
import { CELLS, SIZE } from './snare';

export const ACCENT: Accent = 'clay';
export const CELL = 48;

const ink = (width = 2.6) => ({ line: 'ink' as ScenePaint, width });
const blob = (path: number[], fill: ScenePaint, width = 2.6): SceneShape => ({
  path,
  closed: true,
  smooth: true,
  fill,
  ...ink(width),
});
const poly = (path: number[], fill: ScenePaint, width = 2.6): SceneShape => ({
  path,
  closed: true,
  fill,
  ...ink(width),
});

const WISP: SceneShape[] = [
  blob([3, -19, 7, -9, 13, 2, 10, 12, 0, 16, -10, 12, -13, 3, -8, -7, -2, -11], 'accent'),
  { oval: [-4, 5, 1.9, 2.8], fill: 'ink' },
  { oval: [4, 5, 1.9, 2.8], fill: 'ink' },
];

const IMP: SceneShape[] = [
  poly([-12, -4, -15, -18, -3, -10], 'paper'),
  poly([12, -4, 15, -18, 3, -10], 'paper'),
  blob([0, -13, 12, -8, 15, 4, 11, 14, 0, 16, -11, 14, -15, 4, -12, -8], 'ink'),
  poly([-10, -3, -2, 1, -3, 5, -9, 3], 'paper', 0),
  poly([10, -3, 2, 1, 3, 5, 9, 3], 'paper', 0),
  { path: [-4, 10, 0, 11.5, 4, 10], smooth: true, line: 'paper', width: 2 },
];

const SHY: SceneShape[] = [
  poly([-11, -5, -15, -16, -4, -11], 'paper'),
  poly([11, -5, 15, -16, 4, -11], 'paper'),
  blob([0, -13, 12, -8, 15, 4, 11, 14, 0, 16, -11, 14, -15, 4, -12, -8], 'paper'),
  { path: [-9, 1, -6, 4, -3, 1], smooth: true, ...ink(2.4) },
  { path: [3, 1, 6, 4, 9, 1], smooth: true, ...ink(2.4) },
  { circle: [-9.5, 8, 2.6], fill: 'accent' },
  { circle: [9.5, 8, 2.6], fill: 'accent' },
];

const rope = (path: number[], width = 2.2): SceneShape => ({ path, line: 'deep', width });

// A net stretched between four pegs.
const NET: SceneShape = { rect: [-15, -15, 30, 30, 5], fill: 'tint', line: 'deep', width: 3.4 };
const PEGS: SceneShape[] = [-15, 15].flatMap((x) =>
  [-15, 15].map((y): SceneShape => ({ circle: [x, y, 4.2], fill: 'deep' })),
);
const SNARE: SceneShape[] = [
  NET,
  rope([-15, 0, 0, -15]),
  rope([-15, 15, 15, -15]),
  rope([0, 15, 15, 0]),
  rope([0, -15, 15, 0]),
  rope([-15, -15, 15, 15]),
  rope([-15, 0, 0, 15]),
  ...PEGS,
];

const ROCK: SceneShape[] = [
  blob([-17, 12, -16, -2, -8, -14, 6, -15, 15, -6, 17, 11, 0, 15], 'faint'),
  { path: [-9, -4, -5, -9, 1, -10], smooth: true, line: 'paper', width: 2.6 },
];

const MUD: SceneShape[] = [
  {
    path: [-19, 2, -14, -11, -3, -12, 6, -16, 17, -8, 18, 5, 11, 14, -2, 12, -12, 15],
    closed: true,
    smooth: true,
    fill: 'muted',
  },
  { oval: [-5, 1, 6, 3], line: 'faint', width: 2 },
  { circle: [8, -5, 2.4], fill: 'faint' },
];

const POND: SceneShape[] = [
  { rect: [-20, -20, 40, 40, 12], fill: 'soft', line: 'faint', width: 2 },
  {
    path: [-12, -5, -8, -8, -4, -5, 0, -2, 4, -5, 8, -8, 12, -5],
    smooth: true,
    line: 'muted',
    width: 2.4,
  },
  {
    path: [-12, 6, -8, 3, -4, 6, 0, 9, 4, 6, 8, 3, 12, 6],
    smooth: true,
    line: 'muted',
    width: 2.4,
  },
];

const BURROW: SceneShape[] = [
  { oval: [0, 3, 18, 13], fill: 'faint', ...ink() },
  { oval: [0, 2, 12, 8], fill: 'ink' },
  { path: [-6, 2, 0, -1, 6, 2], smooth: true, line: 'muted', width: 2 },
];

const BERRY: SceneShape[] = [
  { path: [0, -4, 2, -13, 7, -16], smooth: true, ...ink(2.4) },
  blob([3, -11, 10, -15, 15, -10, 8, -7], 'paper', 2.2),
  { circle: [-6, 6, 7.5], fill: 'deep', ...ink(2.4) },
  { circle: [6, 6, 7.5], fill: 'deep', ...ink(2.4) },
  { circle: [0, -2, 7.5], fill: 'deep', ...ink(2.4) },
  { circle: [-2.5, -4.5, 2], fill: 'paper' },
];

const ARCH: SceneShape[] = [
  poly(
    [
      -18, 17, -18, -4, -13, -13, -5, -18, 5, -18, 13, -13, 18, -4, 18, 17, 9, 17, 9, -2, 5, -8, -5,
      -8, -9, -2, -9, 17,
    ],
    'soft',
  ),
  { path: [0, -18, 0, -8], ...ink(2) },
  { path: [-18, 6, -9, 6], ...ink(2) },
  { path: [9, 6, 18, 6], ...ink(2) },
];

export const ART: Record<string, SceneShape[]> = {
  W: WISP,
  I: IMP,
  S: SHY,
  o: SNARE,
  '#': ROCK,
  m: MUD,
  '~': POND,
  u: BURROW,
  b: BERRY,
  a: ARCH,
};

/** A slimmer copy of some shapes, so two characters fit side by side. */
const slim = (shapes: SceneShape[], by: number, dx: number, dy: number): SceneShape[] => {
  const r = (v: number) => Math.round(v * 10) / 10;
  return placeShapes(shapes, { x: dx, y: dy }).map((h) => {
    if ('path' in h) return { ...h, path: h.path.map((v, i) => (i % 2 ? v : r(v * by))) };
    if ('circle' in h) return { ...h, circle: [r(h.circle[0] * by), h.circle[1], h.circle[2]] };
    if ('oval' in h) return { ...h, oval: [r(h.oval[0] * by), h.oval[1], h.oval[2], h.oval[3]] };
    return h;
  });
};

/** Characters centered in their square, for moving about the board. */
export const BODY: Record<string, SceneShape[]> = {
  W: slim(WISP, 0.86, 0, 1.5),
  I: slim(IMP, 0.86, 0, 1),
  S: slim(SHY, 0.86, 0, 0),
  b: slim(BERRY, 0.86, -0.7, 1.2),
};

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const wave = (y: number): SceneShape => ({
  path: [-14, y, -9.3, y - 2.4, -4.7, y, 0, y + 2.4, 4.7, y, 9.3, y - 2.4, 14, y],
  smooth: true,
  line: 'muted',
  width: 2,
});

/** Ground drawn around whoever stands on it, with its marks kept to the edges. */
export const UNDER: Record<string, SceneShape[]> = {
  o: [
    { rect: [-20, -20, 40, 40, 5], fill: 'tint' },
    ...[-26, -13, 0, 13, 26].flatMap((v) =>
      [1, -1].map((m): SceneShape => {
        const [lo, hi] = [Math.max(-20, v - 20), Math.min(20, v + 20)];
        return { path: [m * lo, lo - v, m * hi, hi - v], line: 'accent', width: 1.6 };
      }),
    ),
    { rect: [-20, -20, 40, 40, 5], line: 'deep', width: 3 },
    ...CORNERS.map(([x, y]): SceneShape => ({ circle: [x * 19.5, y * 19.5, 3.8], fill: 'deep' })),
  ],
  m: [
    {
      path: [
        -22, 4, -20, -12, -10, -19, 2, -17, 12, -21, 21, -11, 22, 4, 18, 17, 6, 20, -5, 18, -16, 19,
      ],
      closed: true,
      smooth: true,
      fill: 'faint',
    },
    { oval: [-14, 13, 3.6, 1.8], line: 'muted', width: 1.6 },
    { circle: [15, -13, 2.2], fill: 'muted' },
    { circle: [-15, -11, 1.6], fill: 'muted' },
  ],
  '~': [
    { rect: [-22, -22, 44, 44, 12], fill: 'soft', line: 'faint', width: 2 },
    wave(-17),
    wave(18),
  ],
  u: [
    { oval: [0, 1, 22.5, 20.5], fill: 'faint', ...ink(2.2) },
    { oval: [0, 0, 18, 16.5], fill: 'soft', line: 'muted', width: 1.6 },
  ],
  a: [
    {
      path: [
        -23, 22, -23, -6, -17, -17, -7, -23, 7, -23, 17, -17, 23, -6, 23, 22, 19.5, 22, 19.5, -5,
        14.5, -14, 6, -19, -6, -19, -14.5, -14, -19.5, -5, -19.5, 22,
      ],
      closed: true,
      fill: 'soft',
      ...ink(1.8),
    },
    { path: [0, -23, 0, -19], ...ink(1.6) },
    { path: [-23, 8, -19.5, 8], ...ink(1.6) },
    { path: [19.5, 8, 23, 8], ...ink(1.6) },
  ],
};

/** Fewer shapes for each piece, to keep the picture of an entry small. */
const SMALL: Record<string, SceneShape[]> = {
  W: WISP,
  I: [
    poly([-13, -2, -15, -18, 0, -9, 15, -18, 13, -2], 'paper'),
    IMP[2],
    { circle: [-5.5, 2, 3.4], fill: 'paper' },
    { circle: [5.5, 2, 3.4], fill: 'paper' },
  ],
  S: [poly([-13, -2, -16, -17, 0, -9, 16, -17, 13, -2], 'paper'), SHY[2], SHY[3], SHY[4]],
  o: [NET, rope([-15, -15, 15, 15], 3), rope([-15, 15, 15, -15], 3)],
  '#': [{ rect: [-16, -14, 32, 28, 11], fill: 'faint', ...ink() }],
  m: [{ oval: [0, 1, 18, 13], fill: 'muted' }],
  '~': [
    POND[0],
    { path: [-11, 0, -5, -4, 0, 0, 5, 4, 11, 0], smooth: true, line: 'muted', width: 2.6 },
  ],
  u: [BURROW[0], BURROW[1]],
  b: [
    { circle: [-6, 4, 8], fill: 'deep', ...ink(2.4) },
    { circle: [6, 4, 8], fill: 'deep', ...ink(2.4) },
  ],
  a: [{ path: [-13, 15, -13, -2, 0, -13, 13, -2, 13, 15], smooth: true, line: 'muted', width: 7 }],
};

/** A picture of a board for the entry. */
export function sceneOf(board: string, label: string): Scene {
  const side = CELL * SIZE;
  const shapes: SceneShape[] = [{ rect: [0, 0, side, side], fill: 'paper' }];
  for (let i = 1; i < SIZE; i++) {
    shapes.push({ path: [i * CELL, 0, i * CELL, side], line: 'soft', width: 2 });
    shapes.push({ path: [0, i * CELL, side, i * CELL], line: 'soft', width: 2 });
  }
  for (let i = 0; i < CELLS; i++) {
    const part = SMALL[board[i]];
    if (!part) continue;
    const x = (i % SIZE) * CELL + CELL / 2;
    const y = Math.floor(i / SIZE) * CELL + CELL / 2;
    shapes.push(...placeShapes(part, { x, y }));
  }
  return { width: side, height: side, accent: ACCENT, label, shapes };
}

/** A picture of the pieces a week adds. */
export function kitScene(extras: readonly string[], label: string): Scene {
  const parts = ['W', 'I', 'o', ...extras];
  const shapes: SceneShape[] = [];
  parts.forEach((ch, i) => {
    shapes.push(...placeShapes(ART[ch], { x: 36 + i * 62, y: 40, scale: 1.1 }));
  });
  return { width: 10 + parts.length * 62, height: 80, accent: ACCENT, label, shapes };
}
