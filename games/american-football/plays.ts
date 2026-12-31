// The playbook. Places are yards past the line of scrimmage and yards across the field.

export const WIDE = 36;
export const MID = WIDE / 2;

export type Spot = readonly [number, number];

/** Where the offense lines up: quarterback, running back, three receivers, two linemen. */
export const LINEUP: readonly Spot[] = [
  [-5.5, 18],
  [-5.5, 22],
  [-1.2, 5],
  [-1.2, 31],
  [-1.6, 10.5],
  [-1.2, 15.5],
  [-1.2, 20.5],
];

export type Kind = 'run' | 'short' | 'mid' | 'deep';

export interface Play {
  name: string;
  kind: Kind;
  /** The path of each of players 1 to 4. An empty path blocks. */
  routes: readonly (readonly Spot[])[];
}

const FLAT: Spot[] = [
  [-3, 26],
  [2, 29],
];
const CHECK: Spot[] = [
  [-1, 23],
  [4, 24],
];
const SWING: Spot[] = [
  [-5, 27],
  [-1, 32],
];

export const PLAYS: readonly Play[] = [
  {
    name: 'Dive',
    kind: 'run',
    routes: [
      [
        [-2, 18],
        [3, 18],
        [12, 18],
      ],
      [],
      [],
      [],
    ],
  },
  {
    name: 'Sweep',
    kind: 'run',
    routes: [
      [
        [-4, 24.5],
        [-1, 25.5],
        [4, 25],
        [12, 24],
      ],
      [],
      [],
      [],
    ],
  },
  {
    name: 'Counter',
    kind: 'run',
    routes: [
      [
        [-3, 16],
        [0, 13],
        [5, 12],
        [12, 12],
      ],
      [],
      [],
      [],
    ],
  },
  {
    name: 'Slants',
    kind: 'short',
    routes: [
      FLAT,
      [
        [2, 5],
        [8, 12],
        [11, 18],
      ],
      [
        [2, 31],
        [8, 24],
        [12, 17],
      ],
      [
        [3, 11],
        [4, 3],
      ],
    ],
  },
  {
    name: 'Quick outs',
    kind: 'short',
    routes: [
      CHECK,
      [
        [5, 7],
        [5, 2],
      ],
      [
        [5, 29],
        [5, 34],
      ],
      [
        [6, 11],
        [8, 20],
        [9, 27],
      ],
    ],
  },
  {
    name: 'Mesh',
    kind: 'short',
    routes: [
      SWING,
      [
        [3, 8],
        [5, 18],
        [7, 28],
      ],
      [
        [4, 28],
        [6, 18],
        [8, 8],
      ],
      [
        [8, 11],
        [7, 12],
      ],
    ],
  },
  {
    name: 'Curls',
    kind: 'mid',
    routes: [
      FLAT,
      [
        [12, 5],
        [10, 7],
      ],
      [
        [12, 31],
        [10, 29],
      ],
      [
        [10, 12],
        [9, 15],
      ],
    ],
  },
  {
    name: 'Cross',
    kind: 'mid',
    routes: [
      CHECK,
      [
        [11, 5],
        [12, 16],
        [13, 26],
      ],
      [
        [6, 31],
        [16, 22],
      ],
      [
        [9, 11],
        [13, 3],
      ],
    ],
  },
  {
    name: 'Flood',
    kind: 'mid',
    routes: [
      SWING,
      [
        [10, 5],
        [14, 12],
      ],
      [
        [14, 31],
        [16, 31],
      ],
      [
        [6, 14],
        [10, 24],
        [11, 33],
      ],
    ],
  },
  {
    name: 'Go routes',
    kind: 'deep',
    routes: [
      CHECK,
      [
        [10, 5],
        [24, 5],
      ],
      [
        [10, 31],
        [24, 31],
      ],
      [
        [10, 12],
        [24, 13],
      ],
    ],
  },
  {
    name: 'Posts',
    kind: 'deep',
    routes: [
      FLAT,
      [
        [10, 5],
        [20, 12],
      ],
      [
        [8, 31],
        [16, 25],
      ],
      [
        [10, 11],
        [14, 3],
      ],
    ],
  },
  {
    name: 'Corners',
    kind: 'deep',
    routes: [
      [
        [-4, 28],
        [4, 33],
        [18, 33],
      ],
      [
        [10, 8],
        [15, 2],
      ],
      [
        [8, 28],
        [10, 20],
      ],
      [
        [10, 12],
        [21, 20],
      ],
    ],
  },
];

export const KINDS: readonly Kind[] = ['run', 'short', 'mid', 'deep'];
export const KIND_NAMES: Record<Kind, string> = {
  run: 'Run',
  short: 'Short pass',
  mid: 'Mid pass',
  deep: 'Deep pass',
};

export const playsOf = (kind: Kind) => PLAYS.flatMap((p, i) => (p.kind === kind ? [i] : []));

/** How the defense lines up. */
export const LOOKS = [
  { name: 'Stacked', hint: 'Stops runs, open deep', call: 'Stop the run' },
  { name: 'Blitz', hint: 'Throw quickly', call: 'Blitz' },
  { name: 'Deep', hint: 'Runs and short passes open', call: 'Stop the pass' },
] as const;

/** How well each kind of play suits each look, from -1 to 1. */
export const EDGE: Record<Kind, readonly number[]> = {
  run: [-1, 0.2, 0.8],
  short: [0.1, 0.7, 0.3],
  mid: [0.7, 0, -0.3],
  deep: [0.8, -0.7, -0.8],
};
