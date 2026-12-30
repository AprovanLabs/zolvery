// The table and the rules of eight-ball and nine-ball. Body 0 is the cue ball
// and body n is ball n.
import {
  arena,
  checkShot,
  type Hole,
  type Point,
  type Random,
  type Replays,
  type Roll,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
  type Spots,
  type Wall,
} from 'zolvery';

export const W = 1000;
export const H = 500;
export const R = 15;
/** The head string, behind which the break is taken. */
export const HEAD = 250;
export const FOOT: Point = [750, 250];
/** Depth of the cushions. */
export const CUSHION = 16;
/** Gap from a corner to where its cushions start, and half the mouth of a side pocket. */
export const CORNER = 40;
export const SIDE = 31;

/** Each cushion as the two ends of its face and the two ends of its back. */
export const CUSHIONS: Point[][] = (() => {
  const out: Point[][] = [];
  const c = CUSHION;
  for (const flip of [false, true]) {
    const y = (v: number) => (flip ? H - v : v);
    out.push([
      [CORNER - 13, y(-c)],
      [CORNER, y(0)],
      [W / 2 - SIDE, y(0)],
      [W / 2 - SIDE + 5, y(-c)],
    ]);
    out.push([
      [W / 2 + SIDE - 5, y(-c)],
      [W / 2 + SIDE, y(0)],
      [W - CORNER, y(0)],
      [W - CORNER + 13, y(-c)],
    ]);
    const x = (v: number) => (flip ? W - v : v);
    out.push([
      [x(-c), CORNER - 13],
      [x(0), CORNER],
      [x(0), H - CORNER],
      [x(-c), H - CORNER + 13],
    ]);
  }
  return out;
})();

export const POCKETS: Hole[] = [
  { at: [-6, -6], r: 33 },
  { at: [W / 2, -20], r: 30 },
  { at: [W + 6, -6], r: 33 },
  { at: [-6, H + 6], r: 33 },
  { at: [W / 2, H + 20], r: 30 },
  { at: [W + 6, H + 6], r: 33 },
];

/** Where to send a ball for each pocket. */
export const MOUTHS: Point[] = [
  [8, 8],
  [W / 2, -4],
  [W - 8, 8],
  [8, H - 8],
  [W / 2, H + 4],
  [W - 8, H - 8],
];

/** Carries a jaw on past its back, so nothing slips out beside a pocket. */
const deeper = (face: Point, back: Point): Point => [
  back[0] + (back[0] - face[0]),
  back[1] + (back[1] - face[1]),
];
const walls: Wall[] = CUSHIONS.flatMap((c) => [
  { from: deeper(c[1], c[0]), to: c[1], bounce: 0.5 },
  { from: c[1], to: c[2] },
  { from: c[2], to: deeper(c[2], c[3]), bounce: 0.5 },
]);

export const TABLE = arena({
  width: W,
  height: H,
  radius: R,
  reach: 4200,
  glide: 7,
  bounce: 0.96,
  cushion: 0.78,
  edges: 'none',
  walls,
  holes: POCKETS,
});

export type Kind = 'eight' | 'nine';
export type Group = 'solids' | 'stripes';

export type Foul = 'scratch' | 'miss' | 'wrong';

export interface Play extends ShotPlay {
  potted: number[];
  foul: Foul | null;
  /** Groups before this shot. */
  groups: (Group | null)[];
  /** Whether the shooter goes again. */
  again: boolean;
  /** The group this shot claimed. */
  took?: Group;
  /** A ball put back on the table. */
  back?: number;
}

export interface State {
  kind: Kind;
  spots: Spots;
  turn: number;
  groups: (Group | null)[];
  /** Whether the cue ball may be placed, and where. */
  hand: 'kitchen' | 'table' | null;
  breaking: boolean;
  /** Consecutive fouls per seat. */
  fouls: number[];
  shots: number;
  winner: number | null;
  why: string;
  over: boolean;
  replays: Replays<Play>;
}

export interface Stroke extends Shot {
  /** Where the cue ball is placed when it is in hand. */
  at?: Point;
}

export const MOST_SHOTS = 160;

export const groupOf = (n: number): Group | null =>
  n >= 1 && n <= 7 ? 'solids' : n >= 9 ? 'stripes' : null;

const GAP = 2 * R + 0.6;

function rack(kind: Kind, random: Random): Spots {
  const rows = kind === 'eight' ? [1, 2, 3, 4, 5] : [1, 2, 3, 2, 1];
  const count = kind === 'eight' ? 15 : 9;
  const spots: Spots = Array(count + 1).fill(null);
  spots[0] = [HEAD, H / 2];
  let order: number[];
  if (kind === 'eight') {
    const solids = random.shuffle([1, 2, 3, 4, 5, 6, 7]);
    const stripes = random.shuffle([9, 10, 11, 12, 13, 14, 15]);
    const corners = random.shuffle([solids.pop()!, stripes.pop()!]);
    const rest = random.shuffle([...solids, ...stripes]);
    order = [];
    for (let i = 0; i < 15; i++)
      order.push(i === 4 ? 8 : i === 10 ? corners[0] : i === 14 ? corners[1] : rest.pop()!);
  } else {
    const rest = random.shuffle([2, 3, 4, 5, 6, 7, 8]);
    order = [];
    for (let i = 0; i < 9; i++) order.push(i === 0 ? 1 : i === 4 ? 9 : rest.pop()!);
  }
  let k = 0;
  // The diamond sits a little deeper, where its wing balls find the pockets.
  const apex = kind === 'eight' ? FOOT[0] : FOOT[0] + 27;
  rows.forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      // A hair of looseness, so no two breaks run alike.
      const jx = (random.next() - 0.5) * 0.4;
      const jy = (random.next() - 0.5) * 0.4;
      spots[order[k++]] = [
        Math.round((apex + row * GAP * 0.8660254 + jx) * 100) / 100,
        Math.round((FOOT[1] + (i - (n - 1) / 2) * GAP + jy) * 100) / 100,
      ];
    }
  });
  return spots;
}

export function start(kind: Kind, random: Random): State {
  return {
    kind,
    spots: rack(kind, random),
    turn: 0,
    groups: [null, null],
    hand: 'kitchen',
    breaking: true,
    fouls: [0, 0],
    shots: 0,
    winner: null,
    why: '',
    over: false,
    replays: replays(),
  };
}

export const left = (spots: readonly (Point | null)[], g: Group) =>
  spots.reduce((n, p, i) => n + (p && groupOf(i) === g ? 1 : 0), 0);

export function lowest(spots: readonly (Point | null)[]) {
  for (let i = 1; i < spots.length; i++) if (spots[i]) return i;
  return -1;
}

/** The balls `seat` may hit first. */
export function targets(
  kind: Kind,
  spots: readonly (Point | null)[],
  group: Group | null,
): number[] {
  if (kind === 'nine') {
    const n = lowest(spots);
    return n < 0 ? [] : [n];
  }
  const out: number[] = [];
  for (let i = 1; i < spots.length; i++)
    if (spots[i] && i !== 8 && (!group || groupOf(i) === group)) out.push(i);
  if (!out.length && spots[8]) out.push(8);
  return out;
}

/** Whether the cue ball may be placed at `p`. */
export function canPlace(s: State, p: Point) {
  if (!s.hand) return false;
  if (p[0] < R || p[1] < R || p[0] > W - R || p[1] > H - R) return false;
  if (s.hand === 'kitchen' && p[0] > HEAD) return false;
  return TABLE.free(s.spots, p, 0);
}

/** The nearest allowed place for the cue ball, for dragging. */
export function clampPlace(s: State, p: Point): Point | null {
  const maxX = s.hand === 'kitchen' ? HEAD : W - R;
  const q: Point = [
    Math.round(Math.max(R, Math.min(maxX, p[0])) * 10) / 10,
    Math.round(Math.max(R, Math.min(H - R, p[1])) * 10) / 10,
  ];
  return canPlace(s, q) ? q : null;
}

/** Checks a stroke and returns the shot and the table it starts from. */
export function readStroke(s: State, args: unknown): { shot: Shot; from: Spots } {
  const shot = checkShot(args);
  const at = (args as Stroke).at;
  const from = s.spots.slice();
  if (at !== undefined) {
    if (!s.hand) refuse('The cue ball stays where it is');
    if (!Array.isArray(at) || at.length !== 2 || !Number.isFinite(at[0]) || !Number.isFinite(at[1]))
      refuse('Place the cue ball on the table');
    const p: Point = [Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10];
    if (!canPlace(s, p))
      refuse(s.hand === 'kitchen' ? 'Place the cue ball behind the line' : 'That spot is taken');
    from[0] = p;
  }
  return { shot, from };
}

export interface Verdict {
  potted: number[];
  foul: Foul | null;
  again: boolean;
  group: Group | null;
  /** 1 wins, -1 loses, 0 plays on. */
  end: number;
  respot: number;
}

/** Judges what a shot did. */
export function judge(s: State, roll: Roll): Verdict {
  const potted = roll.drops.filter((d) => d.body > 0).map((d) => d.body);
  const scratched = roll.drops.some((d) => d.body === 0);
  let group = s.groups[s.turn];
  const legal = targets(s.kind, s.spots, group);
  const foul: Foul | null = scratched
    ? 'scratch'
    : roll.first < 0
      ? 'miss'
      : legal.includes(roll.first)
        ? null
        : 'wrong';
  const v: Verdict = { potted, foul, again: false, group, end: 0, respot: 0 };
  if (s.kind === 'nine') {
    if (potted.includes(9)) {
      if (foul) v.respot = 9;
      else v.end = 1;
    }
    if (foul && s.fouls[s.turn] >= 2) v.end = -1;
    v.again = !foul && potted.length > 0;
    return v;
  }
  if (potted.includes(8)) {
    if (s.breaking) v.respot = 8;
    else v.end = !foul && legal[0] === 8 && group ? 1 : -1;
  }
  const others = potted.filter((n) => n !== 8);
  if (foul) return v;
  if (s.breaking) {
    v.again = potted.length > 0;
    return v;
  }
  if (!group && others.length) group = v.group = groupOf(others[0]);
  v.again = others.some((n) => groupOf(n) === group);
  return v;
}

const other = (g: Group): Group => (g === 'solids' ? 'stripes' : 'solids');

/** A free spot on the long string, behind the foot spot if it is taken. */
function respot(spots: Spots, n: number) {
  for (let x = FOOT[0]; x <= W - R; x += 2)
    if (TABLE.free(spots, [x, FOOT[1]], n)) {
      spots[n] = [x, FOOT[1]];
      return;
    }
  for (let x = FOOT[0]; x >= R; x -= 2)
    if (TABLE.free(spots, [x, FOOT[1]], n)) {
      spots[n] = [x, FOOT[1]];
      return;
    }
  spots[n] = TABLE.place(spots, FOOT, n);
}

export function shoot(s: State, args: unknown) {
  const { shot, from } = readStroke(s, args);
  const roll = TABLE.roll(from, 0, shot);
  const v = judge(s, roll);
  const seat = s.turn;
  const play: Play = {
    seat,
    from,
    shot,
    potted: v.potted,
    foul: v.foul,
    groups: s.groups.slice(),
    again: v.again,
  };
  if (v.group && !s.groups[seat]) play.took = v.group;
  if (v.respot) play.back = v.respot;
  remember(s.replays, play);
  s.spots = roll.spots;
  s.shots++;
  s.breaking = false;
  s.hand = null;
  if (v.group) {
    s.groups[seat] = v.group;
    s.groups[1 - seat] = other(v.group);
  }
  if (v.respot) respot(s.spots, v.respot);
  s.fouls[seat] = v.foul ? s.fouls[seat] + 1 : 0;
  if (v.end) {
    s.over = true;
    s.winner = v.end > 0 ? seat : 1 - seat;
    s.why =
      v.end > 0
        ? `Sank the ${s.kind === 'eight' ? 8 : 9}`
        : s.kind === 'nine'
          ? 'Three fouls in a row'
          : v.foul
            ? 'Fouled on the 8'
            : 'Sank the 8 too early';
    return;
  }
  if (s.shots >= MOST_SHOTS) {
    s.over = true;
    s.why = `No winner after ${MOST_SHOTS} shots`;
    return;
  }
  if (!s.spots[0]) s.spots[0] = TABLE.place(s.spots, [HEAD, H / 2], 0);
  if (v.foul) s.hand = 'table';
  if (!v.again) s.turn = 1 - seat;
}
