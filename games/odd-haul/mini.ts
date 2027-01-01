import {
  defineMini,
  type MiniA11y,
  type MiniCell,
  type MiniColor,
  type MiniMove,
  type MiniPiece,
  type Move,
  miniGrid,
  type Steps,
} from 'zolvery';
import { MOST, replay, shifted } from './play';
import * as Y from './yard';

const DIRS = ['up', 'right', 'down', 'left'] as const;
const edit = (keep: number, ...more: number[]): Move => ['step', [[keep, more]]];
const steps = (n: number) => `${n} step${n === 1 ? '' : 's'}`;

/** Each trick's name, a few words for the prompt, and what it does. */
const GUIDE: Record<Y.Trick, [name: string, brief: string, says: string]> = {
  ice: ['Ice', 'Ice makes all slide', 'Everything slides across it until stopped'],
  pit: ['Pit', 'Fill pits with a block', 'Push a block in to fill it and walk over'],
  portal: ['Portals', 'Portals lead to each other', 'Enter one and come out of the other'],
  belt: ['Belt', 'Belts carry along arrows', 'Carries anything along its arrows'],
  fan: ['Fan', 'Fans blow the first block', 'Blows the first block in line away'],
  plate: [
    'Button',
    'Hold the button to open gates',
    'Gates stay open while something holds it down',
  ],
  lever: ['Lever', 'Lever opens or shuts doors', 'Touch it to open or shut the doors'],
  key: ['Key', 'A key opens one lock', 'Pick it up to open one lock'],
  crack: ['Cracks', 'Cracks turn to pits once left', 'Become a pit once anything leaves them'],
  spring: [
    'Spring',
    'Springs launch 2 ahead',
    'Launches anything two squares ahead, even over walls',
  ],
  chute: ['Chute', 'Only blocks pass chutes', 'Only blocks fit through'],
  spinner: ['Spinner', 'Spinners turn clockwise', 'Sends anything off a quarter turn clockwise'],
  roller: ['Roller', 'R rolls until stopped', 'Keeps rolling until something stops it'],
  glue: ['Sticky', 'S sticks and follows you', 'Follows you when you walk away'],
  twins: ['Twins', 'T twins move together', 'Push one and the other moves too'],
  swap: ['Swap', 'X swaps places with you', 'Walk into it to trade places'],
  seesaw: ['Seesaw', 'W seesaws move opposite', 'Push one and the other goes the opposite way'],
  hopper: ['Hopper', 'H hops 2, even over walls', 'Jumps two squares when pushed, even over walls'],
  puppet: ['Copycat', 'C copies your every step', 'Copies every step you take'],
  magnet: ['Magnet', 'M pulls in lined-up blocks', 'Pulls in any block lined up with it'],
  bomb: [
    'Blaster',
    'Shove B at a wall to blast',
    'Shove it into a wall to clear the walls around it',
  ],
  shy: ['Shy', 'Y backs off when lined up', 'Backs off a square when you line up with it'],
  echo: ['Double', 'You steer both walkers', 'You steer two walkers at once'],
  plow: ['Plow', 'Push whole rows at once', 'You can push a whole row of blocks'],
};

const NAMES = [
  'you',
  'block',
  'roller',
  'sticky block',
  'twin',
  'swap block',
  'seesaw',
  'hopper',
  'magnet',
  'blaster',
  'shy block',
  'copycat',
];
const LOOKS: [string, MiniColor][] = [
  ['', 'blue'],
  ['', 'orange'],
  ['R', 'teal'],
  ['S', 'pink'],
  ['T', 'purple'],
  ['X', 'yellow'],
  ['W', 'gray'],
  ['H', 'teal'],
  ['M', 'red'],
  ['B', 'red'],
  ['Y', 'pink'],
  ['C', 'purple'],
];

function floorName(f: number, open: boolean): string {
  if (f >= Y.BELT && f < Y.BELT + 4) return `belt going ${DIRS[f - Y.BELT]}`;
  if (f >= Y.FAN && f < Y.FAN + 4) return `fan blowing ${DIRS[f - Y.FAN]}`;
  return (
    {
      [Y.WALL]: 'wall',
      [Y.TARGET]: 'target',
      [Y.ICE]: 'ice',
      [Y.PIT]: 'pit',
      [Y.PORTAL]: 'portal',
      [Y.PLATE]: 'button',
      [Y.GATE]: open ? 'open gate' : 'closed gate',
      [Y.LEVER]: 'lever',
      [Y.DOOR]: open ? 'open door' : 'closed door',
      [Y.KEY]: 'key',
      [Y.LOCK]: 'lock',
      [Y.CRACK]: 'cracked floor',
      [Y.SPRING]: 'spring',
      [Y.CHUTE]: 'chute',
      [Y.SPINNER]: 'spinner',
      [Y.FILLED]: 'filled pit',
    }[f] ?? ''
  );
}

const art = (name: string, tone: MiniPiece['tone'] = 'dark'): MiniPiece => ({ art: name, tone });

function ground(f: number, open: boolean): MiniCell {
  if (f >= Y.BELT && f < Y.BELT + 4) return { tint: 'quiet', piece: { mark: DIRS[f - Y.BELT] } };
  if (f >= Y.FAN && f < Y.FAN + 4) return { tint: 'teal', piece: { mark: DIRS[f - Y.FAN] } };
  switch (f) {
    case Y.WALL:
      return { tint: 'gray' };
    case Y.TARGET:
      return { tint: 'good', piece: { mark: 'ring' } };
    case Y.ICE:
      return { tint: 0 };
    case Y.PIT:
      return { tint: 'quiet', piece: { art: 'pit', tone: 'dark' } };
    case Y.FILLED:
      return { tint: 'quiet' };
    case Y.PORTAL:
      return { tint: 'purple', piece: { shape: 'ring' } };
    case Y.PLATE:
      return { tint: open ? 'good' : 'bad', piece: { mark: 'dot' } };
    case Y.GATE:
      return open ? { tint: 'good' } : { tint: 'bad', piece: art('gate') };
    case Y.LEVER:
      return { tint: 'hold', piece: art(open ? 'leverOn' : 'lever') };
    case Y.DOOR:
      return open ? { tint: 'accent' } : { tint: 'brown', piece: { mark: 'cross' } };
    case Y.KEY:
      return { piece: art('key') };
    case Y.LOCK:
      return { tint: 'hold', piece: { mark: 'lock' } };
    case Y.CRACK:
      return { tint: 'accent', piece: art('crack') };
    case Y.SPRING:
      return { tint: 'accent', piece: art('spring') };
    case Y.CHUTE:
      return { tint: 'brown', piece: art('chute', 'light') };
    case Y.SPINNER:
      return { tint: 'accent', piece: art('spinner') };
  }
  return {};
}

const line = (d: string, stroke = 10) => ({ d, stroke });

export default defineMini<Y.Yard & Steps<number>>({
  accent: 'clay',
  settings: { level: 'easy' },
  lines: 2,
  watch: false,
  art: {
    pit: [{ circle: [50, 50, 44] }],
    gate: [line('M24 12V88M50 12V88M76 12V88', 11)],
    lever: [line('M50 78L28 28', 12), { rect: [24, 70, 52, 18, 6] }, { circle: [28, 26, 13] }],
    leverOn: [line('M50 78L72 28', 12), { rect: [24, 70, 52, 18, 6] }, { circle: [72, 26, 13] }],
    key: [{ circle: [30, 68, 18] }, line('M42 56L82 18M66 34L80 48M78 22L90 34', 11)],
    crack: [line('M18 16L40 42L32 58L58 68L64 86M40 42L62 36L80 18M58 68L82 60', 8)],
    spring: [line('M24 18H76M24 82H76M30 18L70 34L30 50L70 66L30 82', 9)],
    chute: [{ rect: [22, 22, 56, 56, 8] }],
    spinner: [line('M26 56C26 20 76 20 74 52C72 68 62 76 50 76M62 62L48 76L62 90', 11)],
  },
  things: {
    ...Object.fromEntries(
      Object.entries(GUIDE).map(([k, [name, , says]]) => [
        k,
        { label: name.toLowerCase(), about: [says.toLowerCase()] },
      ]),
    ),
    target: { label: 'target', about: ['any block can cover it'], aliases: ['goal', 'spot'] },
    block: { label: 'block', aliases: ['crate', 'box'] },
    hint: { about: ['takes the next steps for you'], aliases: ['help'], icon: 'choose' },
    reset: { about: ['puts everything back'], aliases: ['reset'], icon: 'undo' },
  },
  view(s, { myTurn, result, watching }) {
    const r = Y.room(s);
    const all = replay(s, s.steps);
    const n = all.length - 1;
    const p = all[n];
    const over = !!result || Y.won(r, p);
    const live = myTurn && !over && !watching;
    const got = Y.covered(r, p);
    const gates = Y.gatesOpen(r, p);
    const where = (c: number) => `row ${Math.floor(c / r.cols) + 1}, column ${(c % r.cols) + 1}`;

    const tricks = new Set<Y.Trick>(r.tricks);
    for (const f of r.floor) if (Y.FLOOR_TRICK[f]) tricks.add(Y.FLOOR_TRICK[f]);
    for (const k of r.kinds) if (Y.PIECE_TRICK[k]) tricks.add(Y.PIECE_TRICK[k]);
    if (r.walkers > 1) tricks.add('echo');
    const guide = [...tricks];

    const wind = new Set<number>();
    for (const f of r.fans) {
      const d = r.floor[f] - Y.FAN;
      for (let c = r.next[f * 4 + d]; c >= 0; c = r.next[c * 4 + d]) {
        const x = p.floor[c];
        if (x === Y.WALL || x === Y.LOCK || (x >= Y.FAN && x < Y.FAN + 4)) break;
        if ((x === Y.GATE && !gates) || (x === Y.DOOR && !p.lever)) break;
        wind.add(c);
        if (p.at.includes(c)) break;
      }
    }

    const cell = (c: number): MiniCell | null => {
      const f = p.floor[c];
      const i = p.at.indexOf(c);
      const open =
        f === Y.GATE || f === Y.PLATE ? gates : f === Y.DOOR || f === Y.LEVER ? !!p.lever : false;
      const g = ground(f, open);
      const name = floorName(f, open);
      const windy = wind.has(c) && 'in the wind of a fan';
      if (i < 0) {
        if (!name)
          return windy ? { tint: 'quiet', a11y: { label: 'floor', about: [windy] } } : null;
        const thing = f === Y.TARGET ? 'target' : Y.FLOOR_TRICK[f];
        const a11y: MiniA11y = {
          label: name,
          thing,
          about: [windy, !thing && f === Y.FILLED && 'a block filled it'],
        };
        return g.piece ? { ...g, piece: { ...g.piece, a11y } } : { ...g, a11y };
      }
      const k = r.kinds[i];
      const home = f === Y.TARGET && i >= r.walkers;
      const [label, tone] = LOOKS[k];
      const piece: MiniPiece =
        k === Y.WALKER
          ? { seat: 0, shape: 'disc' }
          : {
              shape: k === Y.ROLLER ? 'disc' : 'square',
              tone: home ? 'green' : tone,
              label: label || undefined,
            };
      return {
        tint: g.tint,
        won: over && home,
        piece: {
          ...piece,
          a11y: {
            label: name ? `${NAMES[k]} on ${name}` : NAMES[k],
            thing: Y.PIECE_TRICK[k] ?? (k === Y.BLOCK ? 'block' : undefined),
            about: [home ? 'covers a target' : g.tint !== undefined && `stands on ${name}`, windy],
          },
        },
      };
    };

    const moves: MiniMove[] = [];
    if (live) {
      const taken = new Set<number>();
      const room = MOST - n;
      for (let d = 0; d < 4 && room > 0; d++) {
        const t = Y.trace(p);
        const q = Y.step(r, p, d, t);
        if (!q) continue;
        let to = -1;
        for (let w = 0; w < r.walkers && to < 0; w++) {
          const c = r.next[p.at[w] * 4 + d];
          if (c >= 0 && !taken.has(c)) to = c;
        }
        if (to < 0) to = q.at.find((c, w) => w < r.walkers && !taken.has(c)) ?? -1;
        if (to < 0) continue;
        taken.add(to);
        const way = DIRS[d];
        const hit = p.at.indexOf(to);
        const pushed =
          hit >= r.walkers ? hit : q.at.findIndex((c, i) => i >= r.walkers && c !== p.at[i]);
        const now = Y.covered(r, q);
        const used = [...new Set(t.used.map(([u]) => u))].filter((u) => u !== 'echo');
        const moved = q.at.flatMap((c, i) =>
          i >= r.walkers && c !== p.at[i]
            ? [
                c < 0
                  ? `the ${NAMES[r.kinds[i]]} is gone`
                  : `${NAMES[r.kinds[i]]} goes to ${where(c)}`,
              ]
            : [],
        );
        const verb = pushed >= r.walkers && (t.pushed || hit === pushed);
        moves.push({
          to,
          move: edit(n, d),
          a11y: {
            label: verb ? `Push ${NAMES[r.kinds[pushed]]} ${way}` : `Walk ${way}`,
            icon: way,
            aliases: [way, `go ${way}`, `move ${way}`],
            about: [
              now === r.targets.length
                ? 'covers the last target'
                : now !== got && `${now} of ${r.targets.length} targets covered`,
              used.length > 0 && `uses ${used.map((u) => GUIDE[u][0].toLowerCase()).join(', ')}`,
              ...moved.slice(0, 2),
              q.at[0] !== to && `you end at ${where(q.at[0])}`,
            ]
              .filter(Boolean)
              .slice(0, 5),
          },
        });
      }
      // One tap walks anywhere that disturbs nothing.
      if (r.walkers === 1) {
        const seen = new Map<number, number[]>([[p.at[0], []]]);
        const queue = [p];
        for (let i = 0; i < queue.length; i++) {
          const at = queue[i];
          const sofar = seen.get(at.at[0])!;
          if (sofar.length >= Math.min(room, 40)) continue;
          for (let d = 0; d < 4; d++) {
            const q = Y.step(r, at, d);
            if (!q || seen.has(q.at[0]) || shifted(r, at, q)) continue;
            const way = [...sofar, d];
            seen.set(q.at[0], way);
            queue.push(q);
            if (taken.has(q.at[0])) continue;
            taken.add(q.at[0]);
            moves.push({
              to: q.at[0],
              move: edit(n, ...way),
              unmarked: true,
              a11y: {
                label: `Walk to ${where(q.at[0])}`,
                icon: 'move',
                value: way.length,
                about: [steps(way.length)],
              },
            });
          }
        }
      }
      if (n) {
        moves.push({ to: 'choices:undo', move: edit(n - 1), a11y: 'Undo the last step' });
        moves.push({
          to: 'choices:reset',
          move: edit(0),
          a11y: { label: 'Start over', thing: 'reset' },
        });
      }
      moves.push({
        to: 'choices:hint',
        move: ['hint'],
        a11y: { label: 'Get a hint', thing: 'hint' },
      });
    }

    const short = Y.alive(r, p) < r.targets.length;
    const brief = guide.map((t) => GUIDE[t][1]).join('. ');
    const prompt = over
      ? `Every target covered in ${steps(n)}`
      : short
        ? 'Too few blocks left. Undo or start over'
        : n >= MOST
          ? 'Too many steps. Undo or start over'
          : `${p.keys ? 'You have the key. ' : ''}${brief || 'Push blocks onto the targets'}`.slice(
              0,
              140,
            );

    return {
      score: `${got}/${r.targets.length}`,
      prompt,
      a11y: {
        label: `${got} of ${r.targets.length} targets covered after ${steps(n)}. You stand at ${where(p.at[0])}`,
        about: [
          short && 'too few blocks left',
          p.keys > 0 && 'you have the key',
          ...guide.map((t) => `${GUIDE[t][0]}: ${GUIDE[t][2].toLowerCase()}`),
        ]
          .filter(Boolean)
          .slice(0, 5),
      },
      parts: [
        { a11y: 'Yard', ...miniGrid(r.rows, r.cols, cell, { look: 'framed', marks: true }) },
        ...(live
          ? [
              {
                a11y: 'Controls',
                choices: {
                  look: 'chips' as const,
                  cols: 3,
                  items: [
                    { id: 'undo', label: 'Undo' },
                    { id: 'reset', label: 'Restart' },
                    { id: 'hint', label: 'Hint' },
                  ],
                },
              },
            ]
          : []),
      ],
      moves,
    };
  },
});
