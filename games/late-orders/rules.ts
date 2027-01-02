import {
  awaitingVotes,
  type Ballot,
  castVote,
  generate,
  grid,
  makeLandforms,
  privateVotes,
  type Random,
  type Result,
  refuse,
  symmetry,
  votesBySeat,
} from 'zolvery';

export const SIZE = 7;
export const g = grid(SIZE);
export const ROUNDS = 12;
export const REACH = 2;
export const OPEN = 0;
export const WOODS = 1;
export const HILL = 2;
/** Pieces per side. The first is the commander. */
export const EACH = 4;

export const sideOf = (p: number) => (p < EACH ? 0 : 1);
export const isCommander = (p: number) => p % EACH === 0;
const twin = symmetry(g, 'half-turn');

const FAR = new Uint8Array(g.size * g.size);
for (const a of g.cells)
  for (const b of g.cells)
    FAR[a * g.size + b] = Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

/** Steps between two squares, walking up, down, left, and right. */
export const steps = (a: number, b: number) => FAR[a * 49 + b];

const GAP = new Uint8Array(g.size * g.size);
for (const a of g.cells) for (const b of g.cells) GAP[a * g.size + b] = g.distance(a, b);

/** Squares between `a` and `b` for sight, which counts diagonals as one. */
export const gap = (a: number, b: number) => GAP[a * 49 + b];

const NEAR: number[][] = g.cells.map((i) => g.neighbors(i));
export const near = (i: number) => NEAR[i];

const START = [g.at(6, 3), g.at(6, 1), g.at(5, 3), g.at(6, 5)];
export const HOMES = [...START, ...START.map(twin.twin)];

export interface Ground {
  map: number[];
  /** Left to right. */
  flags: number[];
}

const MIDDLE = g.at(3, 3);
/** Where one side flag may stand. Its twin stands across the middle. */
const FLANKS = [g.at(3, 0), g.at(3, 1), g.at(4, 0), g.at(4, 1)];

const flagsWith = (flank: number) => twin.both([MIDDLE, flank]).sort((a, b) => g.col(a) - g.col(b));

function lay(random: Random): Ground | null {
  const flags = flagsWith(random.pick(FLANKS));
  const made = makeLandforms(random, g, {
    ground: OPEN,
    symmetry: 'half-turn',
    // The home edges, where beaten pieces return, stay open.
    fits: (i) => g.row(i) < SIZE - 1 && !flags.includes(i) && !HOMES.includes(i),
    forms: [
      {
        kind: HILL,
        shape: 'ridge',
        size: 2,
        passable: true,
        fits: (i) => flags.some((f) => gap(f, i) <= 2),
      },
      { kind: WOODS, size: [1, 3], cover: random.int(3, 4), passable: true },
    ],
  });
  return made && { map: made.tiles, flags };
}

function known(): Ground {
  const map = g.fill(OPEN);
  for (const i of twin.both([g.at(4, 2), g.at(4, 3)])) map[i] = HILL;
  for (const i of twin.both([g.at(3, 0), g.at(4, 4), g.at(5, 5)])) map[i] = WOODS;
  return { map, flags: flagsWith(g.at(3, 1)) };
}

/** Ridges, woods, and flags, the same for both sides after half a turn. */
export const makeMap = (random: Random): Ground =>
  generate(random, { tries: 12, make: lay, fallback: known });

/** An order: which of your pieces (0 to 3) goes where. `piece` -1 gives no order. */
export interface Order {
  piece: number;
  to: number;
}
export const HOLD: Order = { piece: -1, to: -1 };

/** The moving parts of a match, shared by the rules and the bot's guesses. */
export interface Field {
  /** The three squares to hold. They never change. */
  flags: number[];
  at: number[];
  /** Where each piece is walking, or -1. */
  goal: number[];
  /** An order still on its way, or -1. */
  late: number[];
  /** Rounds in a row each side has ended holding two flags. */
  streak: number[];
  /** Rounds played. */
  round: number;
}

export interface Clash {
  at: number;
  /** Pieces each side brought. */
  power: number[];
  /** The winner, or -1 for a tie. */
  won: number;
}

export interface Frame {
  at: number[];
  clashes: Clash[];
}

export interface State extends Field {
  map: number[];
  orders: Ballot<Order>[];
  /** For each piece, the square where the other side last saw it, or -1. */
  seen: number[];
  /** The round of that sighting, or of the clash that sent the piece home. */
  when: number[];
  /** A number fixed for the match, so the bot keeps its plan. */
  whim: number[];
  frames: Frame[];
}

export const copyField = (f: Field): Field => ({
  flags: f.flags,
  at: f.at.slice(),
  goal: f.goal.slice(),
  late: f.late.slice(),
  streak: f.streak.slice(),
  round: f.round,
});

/** Whether an order to piece `p` arrives a round late. */
export const isLate = (at: readonly number[], p: number) =>
  !isCommander(p) && steps(at[p], at[sideOf(p) * EACH]) > REACH;

const STEP = new Int8Array(g.size * g.size * 2);
for (const a of g.cells)
  for (const b of g.cells) {
    const dr = g.row(b) - g.row(a);
    const dc = g.col(b) - g.col(a);
    const v = dr ? a + Math.sign(dr) * SIZE : -1;
    const h = dc ? a + Math.sign(dc) : -1;
    const upright = Math.abs(dr) >= Math.abs(dc);
    STEP[(a * 49 + b) * 2] = upright ? v : h;
    STEP[(a * 49 + b) * 2 + 1] = upright ? h : v;
  }

/** The next square on the way from `a` to `b`, or -1. The longer leg goes first. */
export const nextStep = (a: number, b: number, other = false) =>
  STEP[(a * 49 + b) * 2 + (other ? 1 : 0)];

/** The squares a piece walks through, from `a` to `b`. */
export function route(a: number, b: number): number[] {
  const out = [a];
  while (a !== b) {
    a = nextStep(a, b);
    out.push(a);
  }
  return out;
}

/** Where piece `p` will be when an order given now reaches it. */
export function startOf(f: { at: number[]; goal: number[]; late: number[] }, p: number) {
  if (!isLate(f.at, p)) return f.at[p];
  const going = f.late[p] >= 0 ? f.late[p] : f.goal[p];
  return going >= 0 && going !== f.at[p] ? nextStep(f.at[p], going) : f.at[p];
}

export function holders(flags: readonly number[], at: readonly number[]): number[] {
  const out = [-1, -1, -1];
  for (let p = 0; p < at.length; p++) {
    const i = at[p];
    if (i === flags[0]) out[0] = sideOf(p);
    else if (i === flags[1]) out[1] = sideOf(p);
    else if (i === flags[2]) out[2] = sideOf(p);
  }
  return out;
}

export function tally(held: readonly number[]): number[] {
  const n = [0, 0];
  for (const s of held) if (s >= 0) n[s]++;
  return n;
}

export const onFlag = (flags: readonly number[], i: number) =>
  i === flags[0] || i === flags[1] || i === flags[2];

/** Whether `side` can see into square `i`. */
export function sees(map: readonly number[], at: readonly number[], side: number, i: number) {
  for (let p = side * EACH; p < side * EACH + EACH; p++) {
    const a = at[p];
    if (a < 0) continue;
    if (a === i) return true;
    if (map[i] === WOODS) continue;
    if (gap(a, i) <= (map[a] === HILL ? 2 : 1)) return true;
  }
  return false;
}

function give(f: Field, side: number, o: Order | null) {
  if (!o || o.piece < 0) return;
  const p = side * EACH + o.piece;
  if (isLate(f.at, p)) f.late[p] = o.to;
  else f.goal[p] = o.to;
}

/** The free square on the home edge nearest to `from`. */
function home(at: number[], p: number, from: number): number {
  const side = sideOf(p);
  const c = from % SIZE;
  const toward = c < 3 ? 1 : c > 3 ? -1 : side === 0 ? 1 : -1;
  for (let k = 0; k < 2 * SIZE; k++) {
    const off = (k + 1) >> 1;
    const col = c + (k % 2 ? off : -off) * toward;
    if (col < 0 || col >= SIZE) continue;
    const i = (side === 0 ? SIZE - 1 : 0) * SIZE + col;
    if (!at.includes(i)) return i;
  }
  return from;
}

/** Plays one round in place. Returns the clashes and the pieces sent home. */
export function advance(f: Field, orders: readonly (Order | null)[]) {
  const { at, goal, late } = f;
  const n = at.length;
  for (let p = 0; p < n; p++)
    if (late[p] >= 0) {
      goal[p] = late[p];
      late[p] = -1;
    }
  give(f, 0, orders[0]);
  give(f, 1, orders[1]);

  // Where each piece means to go.
  const to = at.slice();
  for (let p = 0; p < n; p++) {
    if (goal[p] === at[p]) goal[p] = -1;
    if (goal[p] >= 0) to[p] = nextStep(at[p], goal[p]);
  }
  // Friends make way for each other. The piece just ordered goes first.
  for (let side = 0; side < 2; side++) {
    const base = side * EACH;
    const first = orders[side] && orders[side]!.piece >= 0 ? orders[side]!.piece : 0;
    for (let pass = 0; pass < EACH; pass++) {
      let changed = false;
      for (let k = 0; k < EACH; k++) {
        const p = base + ((first + k) % EACH);
        if (to[p] === at[p]) continue;
        for (let j = 0; j < EACH; j++) {
          const q = base + ((first + j) % EACH);
          if (q === p || to[q] !== to[p]) continue;
          if (to[q] !== at[q] && j > k) continue;
          const alt = nextStep(at[p], goal[p], true);
          let free = alt >= 0 && pass === 0;
          for (let r = base; free && r < base + EACH; r++)
            if (r !== p && (to[r] === alt || at[r] === alt)) free = false;
          to[p] = free ? alt : at[p];
          changed = true;
          break;
        }
      }
      if (!changed) break;
    }
  }

  // Group pieces that meet.
  const group = [-1, -1, -1, -1, -1, -1, -1, -1];
  const clashes: Clash[] = [];
  const beaten: number[] = [];
  const end = to.slice();
  const pushed: number[] = [];
  let groups = 0;
  for (let a = 0; a < EACH; a++) {
    for (let b = EACH; b < n; b++) {
      const swap = to[a] === at[b] && to[b] === at[a] && to[a] !== at[a];
      if (to[a] !== to[b] && !swap) continue;
      let id = group[a] >= 0 ? group[a] : group[b];
      if (id < 0) id = groups++;
      const old = group[b];
      group[a] = group[b] = id;
      if (old >= 0 && old !== id) for (let p = 0; p < n; p++) if (group[p] === old) group[p] = id;
    }
  }
  if (groups) {
    // Friends arriving on the same square join in.
    for (let p = 0; p < n; p++)
      if (group[p] < 0)
        for (let q = 0; q < n; q++)
          if (group[q] >= 0 && to[q] === to[p]) {
            group[p] = group[q];
            break;
          }
    for (let id = 0; id < groups; id++) {
      const cells: number[] = [];
      const power = [0, 0];
      let swap = false;
      for (let p = 0; p < EACH; p++)
        if (group[p] === id)
          for (let q = EACH; q < n; q++)
            if (group[q] === id && to[p] !== to[q] && to[p] === at[q]) swap = true;
      for (let p = 0; p < n; p++) {
        if (group[p] !== id) continue;
        power[sideOf(p)]++;
        if (!cells.includes(to[p])) cells.push(to[p]);
      }
      for (let p = 0; p < n; p++) {
        if (group[p] === id) continue;
        for (const c of cells)
          if (steps(to[p], c) === 1) {
            power[sideOf(p)]++;
            break;
          }
      }
      const won = power[0] > power[1] ? 0 : power[1] > power[0] ? 1 : -1;
      // Name the clash after the square a defender held, or the shared one.
      let where = cells[0];
      for (let p = 0; p < n; p++)
        if (group[p] === id && (to[p] === at[p] || (swap && sideOf(p) !== won))) where = at[p];
      clashes.push({ at: where, power, won });
      for (let p = 0; p < n; p++) {
        if (group[p] !== id) continue;
        if (won < 0) {
          if (to[p] !== at[p]) {
            end[p] = at[p];
            goal[p] = -1;
          } else pushed.push(p);
        } else if (sideOf(p) !== won) {
          beaten.push(p);
          end[p] = -1;
          goal[p] = late[p] = -1;
        }
      }
    }
    // A piece that stepped back blocks whoever followed it.
    for (let pass = 0; pass < n; pass++) {
      let moved = false;
      for (let p = 0; p < n; p++) {
        if (end[p] < 0 || end[p] === at[p]) continue;
        for (let q = 0; q < n; q++)
          if (q !== p && end[q] === end[p]) {
            end[p] = at[p];
            moved = true;
            break;
          }
      }
      if (!moved) break;
    }
    for (const p of pushed) {
      const back = at[p] + (sideOf(p) === 0 ? SIZE : -SIZE);
      if (back >= 0 && back < g.size && !end.includes(back)) end[p] = back;
    }
    for (const p of beaten) end[p] = home(end, p, at[p]);
  }
  for (let p = 0; p < n; p++) {
    at[p] = end[p];
    if (goal[p] === at[p]) goal[p] = -1;
  }
  const held = tally(holders(f.flags, at));
  f.streak[0] = held[0] >= 2 ? f.streak[0] + 1 : 0;
  f.streak[1] = held[1] >= 2 ? f.streak[1] + 1 : 0;
  f.round++;
  return { clashes, beaten };
}

/** The winner, 2 for a draw, or -1 while play goes on. */
export function verdict(f: Field): number {
  if (f.streak[0] >= 2) return 0;
  if (f.streak[1] >= 2) return 1;
  if (f.round < ROUNDS) return -1;
  const [a, b] = tally(holders(f.flags, f.at));
  return a > b ? 0 : b > a ? 1 : 2;
}

export function outcome(s: State): Result | null {
  const v = verdict(s);
  if (v < 0) return null;
  if (v === 2) return { winners: [], label: 'Flags level after 12 rounds' };
  const [a, b] = tally(holders(s.flags, s.at));
  return {
    winners: [v],
    label:
      s.streak[v] >= 2
        ? 'Held two flags for two rounds'
        : `More flags after 12 rounds, ${Math.max(a, b)} to ${Math.min(a, b)}`,
  };
}

export function start(random: Random): State {
  const at = HOMES.slice();
  const none = () => at.map(() => -1);
  return {
    ...makeMap(random),
    at,
    goal: none(),
    late: none(),
    streak: [0, 0],
    round: 0,
    orders: [],
    seen: none(),
    when: none(),
    whim: [random.int(0, 9999), random.int(0, 9999)],
    frames: [{ at: at.slice(), clashes: [] }],
  };
}

export const waiting = (s: State) => awaitingVotes(s.orders, [0, 1]);

/** Whether the other side sees piece `p`. Whoever holds a flag is known to both. */
export const visible = (s: State, p: number) =>
  onFlag(s.flags, s.at[p]) || sees(s.map, s.at, 1 - sideOf(p), s.at[p]);

export function order(s: State, seat: number, o: Order) {
  if (!o || typeof o !== 'object') refuse('Choose a piece and a square');
  const { piece, to } = o;
  if (piece === -1) castVote(s.orders, seat, HOLD);
  else {
    if (!Number.isInteger(piece) || piece < 0 || piece >= EACH) refuse('Choose one of your pieces');
    if (!g.isCell(to)) refuse('Choose a square on the map');
    castVote(s.orders, seat, { piece, to });
  }
  if (s.orders.length < 2) return;
  const { clashes, beaten } = advance(s, votesBySeat(s.orders, 2));
  s.orders = [];
  for (const p of beaten) {
    s.seen[p] = -1;
    s.when[p] = s.round;
  }
  for (let p = 0; p < s.at.length; p++)
    if (visible(s, p)) {
      s.seen[p] = s.at[p];
      s.when[p] = s.round;
    }
  s.frames.push({ at: s.at.slice(), clashes });
}

/**
 * Walks one side's pieces ahead, leaving the other side out. Returns each
 * piece's route, the rounds it takes, and where any blocked piece was going.
 */
export function forecast(v: View, o: Order | null) {
  const own = (p: number) => sideOf(p) === v.me;
  const f: Field = {
    flags: v.flags,
    // The other side waits off the map.
    at: v.at.map((i, p) => (own(p) ? i : -1 - p)),
    goal: v.goal.map((i, p) => (own(p) ? i : -1)),
    late: v.late.map((i, p) => (own(p) ? i : -1)),
    streak: [0, 0],
    round: 0,
  };
  const routes = f.at.map((i) => [i]);
  const rounds = f.at.map(() => 0);
  for (let t = 0; t <= ROUNDS + 1; t++) {
    const first = t ? null : o;
    advance(f, v.me === 0 ? [first, null] : [null, first]);
    for (let p = v.me * EACH; p < v.me * EACH + EACH; p++) {
      const r = routes[p];
      if (r[r.length - 1] !== f.at[p]) {
        r.push(f.at[p]);
        rounds[p] = t + 1;
      }
    }
    if (f.goal.every((i) => i < 0) && f.late.every((i) => i < 0)) break;
  }
  return { routes, rounds, stuck: f.goal };
}

/** What one side knows. Arrays keep all eight pieces; unknown enemy squares are -1. */
export interface View {
  me: number;
  map: number[];
  flags: number[];
  round: number;
  at: number[];
  goal: number[];
  late: number[];
  seen: number[];
  when: number[];
  held: number[];
  streak: number[];
  order: Order | null;
  clashes: Clash[];
  whim: number;
  frames: Frame[] | null;
}

export function look(s: State, seat: number | null): View {
  const over = verdict(s) >= 0;
  const mine = (p: number) => over || (seat !== null && sideOf(p) === seat);
  const known = (p: number) => mine(p) || (seat !== null && visible(s, p));
  const only = (list: number[], ok: (p: number) => boolean) => list.map((v, p) => (ok(p) ? v : -1));
  const theirs = (p: number) => seat !== null && sideOf(p) !== seat;
  return {
    me: seat ?? -1,
    map: s.map,
    flags: s.flags,
    round: s.round,
    at: only(s.at, known),
    goal: only(s.goal, mine),
    late: only(s.late, mine),
    seen: only(s.seen, theirs),
    when: only(s.when, theirs),
    held: holders(s.flags, s.at),
    streak: s.streak,
    order: privateVotes(s.orders, seat)[0]?.vote ?? null,
    clashes: seat !== null || over ? s.frames[s.frames.length - 1].clashes : [],
    whim: seat === null ? 0 : s.whim[seat],
    frames: over ? s.frames : null,
  };
}
