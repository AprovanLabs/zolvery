// The rules of Branch Line, shared by the engine, the computer players, and the view.
import {
  awaitingVotes,
  type Ballot,
  type CellCount,
  castVote,
  forTable,
  type GridShape,
  generate,
  grid,
  hasVoted,
  hiddenRoles,
  type Landform,
  makeLandforms,
  privateVotes,
  type Random,
  readStance,
  readStatement,
  refuse,
  type Settings,
  type Stance,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export type Role = 'builder' | 'rival';
export type Side = 'builders' | 'rival';
export const cast = hiddenRoles<Role, Side>({ sides: { builder: 'builders', rival: 'rival' } });

interface Table {
  size: number;
  /** Ridges of hills, and the length of each with its gap. */
  ridges: number;
  length: CellCount;
  /** How far from the depot stations stand. */
  near: number;
  far: number;
  /** About how much track a game should have. */
  supply: number;
  /** Pieces to spare on an average route. */
  slack: number;
  /** Builders who have checked another station. */
  clues: number;
}

const TABLES: Record<number, Table> = {
  3: { size: 7, ridges: 1, length: 5, near: 4, far: 6, supply: 9, slack: 3, clues: 1 },
  4: { size: 8, ridges: 2, length: 5, near: 4, far: 6, supply: 13, slack: 2.8, clues: 2 },
  5: { size: 9, ridges: 2, length: [5, 6], near: 4, far: 6, supply: 15, slack: 2.8, clues: 2 },
  6: { size: 9, ridges: 2, length: [5, 6], near: 4, far: 7, supply: 18, slack: 2.1, clues: 2 },
};

interface Shape {
  g: GridShape;
  cells: number[];
  near: number[][];
  apart(a: number, b: number): number;
  isCell(x: unknown): x is number;
}
const shapes: Record<number, Shape> = {};
function shapeOf(size: number): Shape {
  if (!shapes[size]) {
    const g = grid(size);
    shapes[size] = {
      g,
      cells: g.cells.slice(),
      near: g.cells.map((i) => g.neighbors(i)),
      apart: (a, b) => Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b)),
      isCell: g.isCell,
    };
  }
  return shapes[size];
}

export const EMPTY = 0;
export const HILL = 1;
export const STOP = 2;
export const TRACK = 3;

export interface Land {
  size: number;
  depot: number;
  stations: number[];
  hills: number[];
  /** The seat that laid track on each cell, or -1. */
  track: number[];
}

export interface Played {
  seat: number;
  cell: number;
  /** The seat whose track was lifted, or -1 when track was laid. */
  from: number;
}

export type Phase = 'claim' | 'talk' | 'build';

export interface State extends Land {
  roles: Role[];
  /** The station each seat is given to mark. The rival's is not needed. */
  given: number[];
  /** One more station each builder has checked, or -1. */
  checked: number[];
  phase: Phase;
  ballots: Ballot<number>[];
  supply: number;
  left: number;
  lifted: boolean[];
  turn: number;
  plays: Played[];
  talk: boolean;
  queue: number[];
  stances: (Stance | null)[];
  winner: Side | null;
}

export interface View extends Land {
  roles: (Role | null)[];
  /** For each station, whether it is needed, as far as this seat knows. */
  needed: (boolean | null)[];
  /** The station this seat was given to mark, or -1. */
  mine: number;
  phase: Phase;
  claims: (number | null)[];
  done: boolean[];
  supply: number;
  left: number;
  lifted: boolean[];
  turn: number;
  plays: Played[];
  talk: boolean;
  stances: (Stance | null)[];
  winner: Side | null;
}

// The line

export interface Net {
  near: number[][];
  depot: number;
  ground: number[];
}

export function netOf(m: Land): Net {
  const ground: number[] = m.track.map((t) => (t >= 0 ? TRACK : EMPTY));
  for (const h of m.hills) ground[h] = HILL;
  ground[m.depot] = STOP;
  for (const c of m.stations) ground[c] = STOP;
  return { near: shapeOf(m.size).near, depot: m.depot, ground };
}

/** The track on each cell after the first `count` plays. */
export function trackAfter(size: number, plays: readonly Played[], count = plays.length) {
  const track = new Array<number>(size * size).fill(-1);
  for (let i = 0; i < count; i++) track[plays[i].cell] = plays[i].from < 0 ? plays[i].seat : -1;
  return track;
}

/** Whether the station on cell `at` touches track. */
export function reached(n: Net, at: number): boolean {
  const near = n.near[at];
  for (let k = 0; k < near.length; k++) if (n.ground[near[k]] === TRACK) return true;
  return false;
}

export function canLay(n: Net, c: number): boolean {
  if (n.ground[c] !== EMPTY) return false;
  const near = n.near[c];
  for (let k = 0; k < near.length; k++)
    if (n.ground[near[k]] === TRACK || near[k] === n.depot) return true;
  return false;
}

export function spots(n: Net): number[] {
  const out: number[] = [];
  for (let c = 0; c < n.ground.length; c++) if (canLay(n, c)) out.push(c);
  return out;
}

/**
 * The joins drawn on the map, as the cell each piece grew from and, for each
 * reached station, the piece that reached it. The line is always a tree.
 */
export function joinsOf(m: Land, plays: readonly Played[]): Map<number, number> {
  const near = shapeOf(m.size).near;
  const up = new Map<number, number>();
  for (const p of plays) {
    if (p.from >= 0) {
      up.delete(p.cell);
      continue;
    }
    let best = -1;
    for (const j of near[p.cell]) {
      if (j === m.depot) {
        best = j;
        break;
      }
      const before = up.get(j);
      if (before === undefined || m.stations.includes(j)) continue;
      // Prefer to carry straight on.
      if (best < 0 || j - before === p.cell - j) best = j;
    }
    up.set(p.cell, best);
    for (const j of near[p.cell]) if (m.stations.includes(j) && !up.has(j)) up.set(j, p.cell);
  }
  return up;
}

/** Pieces at the dead end of a branch. Lifting one leaves the line whole. */
export function ends(m: Land, plays: readonly Played[]): number[] {
  const up = joinsOf(m, plays);
  const held = new Set(up.values());
  return [...up.keys()].filter((c) => m.track[c] >= 0 && !held.has(c)).sort((a, b) => a - b);
}

// Planning

export const FAR = 40;

export interface Reach {
  dist: number[];
  prev: number[];
}

function spread(n: Net, dist: number[], prev: number[], q: number[]) {
  const { ground, near } = n;
  for (let k = 0; k < q.length; k++) {
    const i = q[k];
    const c = dist[i] + 1;
    const nb = near[i];
    for (let d = 0; d < nb.length; d++) {
      const j = nb[d];
      if (ground[j] === EMPTY && dist[j] > c) {
        dist[j] = c;
        prev[j] = i;
        q.push(j);
      }
    }
  }
}

/** Pieces of track needed to bring the line onto each cell. */
export function reach(n: Net): Reach {
  const { ground, near } = n;
  const dist = new Array<number>(ground.length).fill(FAR);
  const prev = new Array<number>(ground.length).fill(-1);
  const q: number[] = [];
  for (let i = 0; i < ground.length; i++) {
    if (ground[i] !== TRACK && i !== n.depot) continue;
    const nb = near[i];
    for (let d = 0; d < nb.length; d++) {
      const j = nb[d];
      if (ground[j] === EMPTY && dist[j] > 1) {
        dist[j] = 1;
        q.push(j);
      }
    }
  }
  spread(n, dist, prev, q);
  return { dist, prev };
}

/** Track still needed to reach the station on cell `at`. */
export function gap(n: Net, r: Reach, at: number): number {
  let best = FAR;
  const nb = n.near[at];
  for (let d = 0; d < nb.length; d++) {
    const j = nb[d];
    if (n.ground[j] === TRACK) return 0;
    if (r.dist[j] < best) best = r.dist[j];
  }
  return best;
}

/**
 * About how much more track joins the stations on these cells, nearest first.
 * Fills `route` with the cells of that plan when given.
 */
export function costOf(n: Net, goals: readonly number[], start?: Reach, route?: number[]): number {
  const todo: number[] = [];
  for (let k = 0; k < goals.length; k++) if (!reached(n, goals[k])) todo.push(goals[k]);
  if (!todo.length) return 0;
  todo.sort((a, b) => a - b);
  const r = start ?? reach(n);
  if (todo.length === 1 && !route) return gap(n, r, todo[0]);
  let { dist, prev } = r;
  let total = 0;
  for (;;) {
    let pick = 0;
    let best = FAR;
    let cell = -1;
    for (let k = 0; k < todo.length; k++) {
      const nb = n.near[todo[k]];
      for (let d = 0; d < nb.length; d++)
        if (dist[nb[d]] < best) {
          best = dist[nb[d]];
          cell = nb[d];
          pick = k;
        }
    }
    if (cell < 0) return FAR;
    total += best;
    todo.splice(pick, 1);
    if (!todo.length && !route) return total;
    if (dist === r.dist) {
      dist = dist.slice();
      prev = prev.slice();
    }
    // The planned branch joins the line, and distances shrink around it.
    const q: number[] = [];
    for (let i = cell; i >= 0; ) {
      const up = prev[i];
      dist[i] = 0;
      prev[i] = -1;
      q.push(i);
      if (route) route.push(i);
      i = up;
    }
    if (!todo.length) return total;
    spread(n, dist, prev, q);
  }
}

// Making a map

function scatter(t: Table, count: number, random: Random): Land {
  const s = shapeOf(t.size);
  const lo = Math.floor((t.size - 1) / 2) - (t.size % 2);
  const span = 1 + (t.size % 2);
  const depot = (lo + random.int(0, span)) * t.size + lo + random.int(0, span);
  const stations: number[] = [];
  const cells = random.shuffle(s.cells);
  for (let pass = 0; stations.length < count && pass < 4; pass++) {
    const sep = 4 - Math.min(pass, 2);
    const far = pass < 2 ? t.far : 99;
    const least = pass < 3 ? t.near : 3;
    for (const c of cells) {
      if (stations.length === count) break;
      const d = s.apart(c, depot);
      if (d < least || d > far) continue;
      if (stations.some((o) => s.apart(o, c) < sep)) continue;
      stations.push(c);
    }
  }
  stations.sort((a, b) => a - b);
  return { size: t.size, depot, stations, hills: [], track: s.cells.map(() => -1) };
}

/** A ridge with one gap, laid across the way from the depot to a station. */
function ridgeBefore(t: Table, depot: number, station: number): Landform<number> {
  const { g } = shapeOf(t.size);
  const dr = g.row(station) - g.row(depot);
  const dc = g.col(station) - g.col(depot);
  const across = Math.abs(dr) >= Math.abs(dc);
  const [ahead, aside] = across ? [g.row, g.col] : [g.col, g.row];
  const way = across ? dr : dc;
  const along = (c: number) => (ahead(c) - ahead(depot)) * Math.sign(way);
  // Where the straight way to the station crosses this row or column.
  const off = (c: number) => {
    const k = along(c) / Math.abs(way);
    return Math.abs(aside(c) - (aside(depot) + k * (aside(station) - aside(depot))));
  };
  const between = (c: number) => along(c) >= 1 && along(c) < Math.abs(way);
  return {
    kind: HILL,
    shape: 'ridge',
    size: t.length,
    gaps: 1,
    lay: across ? 'across' : 'down',
    wander: 0.2,
    from: g.cells.filter((c) => between(c) && off(c) <= 3),
    fits: (c) => between(c) && off(c) <= 4,
    optional: true,
  };
}

interface Plan {
  land: Land;
  costs: number[];
  supply: number;
  score: number;
}

/** The track to offer on a map, and how evenly its stations are spread. */
function plan(t: Table, land: Land, passes: readonly number[] = []): Plan | null {
  const n = netOf(land);
  const r = reach(n);
  const cells = land.stations;
  const route: number[] = [];
  const all = costOf(n, cells, r, route);
  if (all >= FAR) return null;
  const costs = cells.map((_, i) =>
    costOf(
      n,
      cells.filter((_, j) => j !== i),
      r,
    ),
  );
  let sum = 0;
  for (const c of costs) sum += c;
  const most = Math.max(...costs);
  const least = Math.min(...costs);
  const supply = Math.min(all - 1, Math.round(sum / cells.length + t.slack));
  // Prefer maps where the line runs through the gaps, each with two hills or more beside it.
  const used = passes.filter((c) => route.includes(c)).length;
  const lone = land.hills.filter((h) => !n.near[h].some((j) => n.ground[j] === HILL)).length;
  const score =
    -4 * Math.max(0, most + 1 - supply) -
    2 * Math.max(0, supply - least - (t.slack + 1)) -
    0.5 * Math.abs(supply - t.supply) -
    1.5 * (t.ridges - used) -
    lone;
  return { land, costs, supply, score };
}

function raise(t: Table, land: Land, random: Random): Plan | null {
  const s = shapeOf(t.size);
  // Tries a ridge before each station and keeps the first few that fit.
  const made = makeLandforms(random, s.g, {
    ground: EMPTY,
    forms: random.shuffle(land.stations).map((c) => ridgeBefore(t, land.depot, c)),
    fits: (c) => s.apart(c, land.depot) >= 2 && !land.stations.includes(c),
  });
  const ridges = made?.forms.slice(0, t.ridges) ?? [];
  if (!ridges.length) return null;
  const hills = ridges.flatMap((f) => f.cells);
  const passes = ridges.flatMap((f) => f.gaps);
  return plan(t, { ...land, hills: hills.sort((a, b) => a - b) }, passes);
}

/**
 * Chooses the map and the track on offer before
 * deciding which one is false, so the shape of the map gives little away.
 */
function makeMap(t: Table, seats: number, random: Random): Plan {
  return generate<Plan>(random, {
    tries: 8,
    enough: -1,
    make: (r) => raise(t, scatter(t, seats, r), r),
    score: (p) => p.score,
    fallback: () => {
      let p = plan(t, scatter(t, seats, random));
      while (!p) p = plan(t, scatter(t, seats, random));
      return p;
    },
  });
}

export function setup(seats: number, settings: Settings, random: Random): State {
  const t = forTable(TABLES, seats);
  const { land, costs, supply: offered } = makeMap(t, seats, random);
  const group = land.stations.map((_, i) => i);
  const roles = cast.deal(seats, ['rival'], 'builder', random);
  // Any marked station may be the false one, as long as the rest can be reached.
  let fair = group.filter((_, i) => costs[i] < offered);
  if (!fair.length) fair = [group[costs.indexOf(Math.min(...costs))]];
  const decoy = random.pick(fair);
  const supply = Math.max(offered, costs[decoy]);
  const goals = group.filter((k) => k !== decoy);
  let k = 0;
  const given = roles.map((r) => (r === 'rival' ? decoy : goals[k++]));

  // Some builders have checked one other station, and no two the same.
  const checked = roles.map(() => -1);
  const pool = random.shuffle(group);
  for (const b of random.shuffle(cast.members(roles, 'builders')).slice(0, t.clues)) {
    const at = pool.findIndex((x) => x !== given[b]);
    checked[b] = pool.splice(at, 1)[0];
  }
  return {
    ...land,
    roles,
    given,
    checked,
    phase: 'claim',
    ballots: [],
    supply,
    left: supply,
    lifted: roles.map(() => false),
    turn: random.int(0, seats - 1),
    plays: [],
    talk: settings.talk !== 'aloud',
    queue: [],
    stances: roles.map(() => null),
    winner: null,
  };
}

export function turn(s: State): number[] {
  if (s.winner) return [];
  if (s.phase === 'claim') return awaitingVotes(s.ballots, seatOrder(s.roles.length));
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  return [s.turn];
}

export function claim(s: State, seat: number, k: unknown) {
  if (s.phase !== 'claim') refuse('The stations are already marked');
  if (!Number.isInteger(k) || (k as number) < 0 || (k as number) >= s.stations.length)
    refuse('Pick a station');
  if (k !== s.given[seat]) refuse('Mark the station you were given');
  castVote(s.ballots, seat, k as number);
  if (turn(s).length) return;
  s.ballots = [];
  s.phase = s.talk ? 'talk' : 'build';
  if (s.talk) s.queue = seatOrder(s.roles.length, s.turn);
}

const isNeeded = (s: State, k: number) => {
  const i = s.given.indexOf(k);
  return i >= 0 && s.roles[i] === 'builder';
};

function next(s: State) {
  const n = netOf(s);
  if (s.given.every((k, i) => s.roles[i] === 'rival' || reached(n, s.stations[k]))) {
    s.winner = 'builders';
    return;
  }
  if (s.left <= 0 || !spots(n).length) {
    s.winner = 'rival';
    return;
  }
  s.turn = (s.turn + 1) % s.roles.length;
}

function square(s: State, cell: unknown): number {
  if (s.phase !== 'build') refuse('It is not time to build');
  if (!shapeOf(s.size).isCell(cell)) refuse('Pick a square');
  return cell;
}

export function lay(s: State, seat: number, at: unknown) {
  const cell = square(s, at);
  if (!canLay(netOf(s), cell)) refuse('Lay track on an empty square beside the line');
  s.track[cell] = seat;
  s.left--;
  s.plays.push({ seat, cell, from: -1 });
  next(s);
}

export function lift(s: State, seat: number, at: unknown) {
  const cell = square(s, at);
  if (s.lifted[seat]) refuse('You have already lifted track');
  if (!ends(s, s.plays).includes(cell)) refuse('Lift track at the dead end of a branch');
  s.plays.push({ seat, cell, from: s.track[cell] });
  s.track[cell] = -1;
  s.lifted[seat] = true;
  s.left++;
  next(s);
}

export interface Statement {
  stance?: Stance | null;
}

export function speak(s: State, seat: number, said: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const stance = readStance(readStatement(said).stance, s.roles.length);
  if (stance?.target === seat) refuse('Choose another player');
  s.stances[seat] = stance;
  s.queue.shift();
  if (!s.queue.length) s.phase = 'build';
}

export function view(s: State, me: number | null): View {
  const over = !!s.winner;
  const rival = me !== null && s.roles[me] === 'rival';
  const claiming = s.phase === 'claim';
  return {
    size: s.size,
    depot: s.depot,
    stations: s.stations,
    hills: s.hills,
    track: s.track,
    roles: cast.see(s.roles, me, over),
    needed: s.stations.map((_, k) =>
      over || rival || (me !== null && (s.given[me] === k || s.checked[me] === k))
        ? isNeeded(s, k)
        : null,
    ),
    mine: me === null ? -1 : s.given[me],
    phase: s.phase,
    claims: claiming ? votesBySeat(privateVotes(s.ballots, me), s.roles.length) : s.given,
    done: s.roles.map((_, i) =>
      claiming ? hasVoted(s.ballots, i) : s.phase === 'talk' && !s.queue.includes(i),
    ),
    supply: s.supply,
    left: s.left,
    lifted: s.lifted,
    turn: s.phase === 'talk' ? s.queue[0] : s.turn,
    plays: s.plays,
    talk: s.talk,
    stances: s.stances,
    winner: s.winner,
  };
}
