// The rules of Crooked Front, shared by the engine, the computer players, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  countVotes,
  type Dir,
  flood,
  forTable,
  hasVoted,
  hexGrid,
  hiddenRoles,
  isSeat,
  privateVotes,
  type Random,
  type Result,
  readStance,
  readStatement,
  refuse,
  type Seat,
  type Settings,
  type Stance,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export type Role = 'warden' | 'raider';
export const cast = hiddenRoles<Role, Role>({
  sides: { warden: 'warden', raider: 'raider' },
  sees: (viewer, other) => (viewer === 'raider' && other === 'raider' ? 'raider' : null),
});

// The island

/** Fields in each row from north to south. The last row is the wardens' shore. */
const ROWS = [3, 4, 5, 4, 5, 4];
const SHORE = ROWS.length - 1;
const spots: Dir[] = [];
ROWS.forEach((width, r) => {
  // Measured in half fields so that every row sits centered.
  const left = 5 - width;
  for (let i = 0; i < width; i++) spots.push([r, (left + 2 * i - r) / 2]);
});
export const isle = hexGrid(spots);
export const NEAR: readonly number[][] = isle.cells.map((c) => isle.neighbors(c));
const board = { size: isle.size, neighbors: (c: number) => NEAR[c] };
export const isShore = (c: number) => isle.row(c) === SHORE;
/** Every field the raiders hold at the start. */
export const WILDS = isle.cells.filter((c) => !isShore(c));
export const HOME = isle.cells.filter(isShore);
/** Hidden forts on the island. */
export const FORTS = 6;
/** Forts and open fields each warden has scouted. */
export const SCOUT = [2, 1];
export interface Table {
  raiders: number;
  /** Assaults in the whole war. */
  turns: number;
  /** Fields the wardens need to reach the final vote. */
  foothold: number;
  /** Fields that win the war for the wardens outright. */
  conquest: number;
}

export const TABLES: Record<number, Table> = {
  4: { raiders: 1, turns: 12, foothold: 8, conquest: 14 },
  5: { raiders: 2, turns: 10, foothold: 6, conquest: 12 },
  6: { raiders: 2, turns: 12, foothold: 8, conquest: 14 },
};
export const tableFor = (seats: number) => forTable(TABLES, seats);

// State

export interface Assault {
  /** Who led it. */
  seat: Seat;
  ally: Seat;
  cell: number;
  won: boolean;
  /** Fields cut off by this capture, which surrendered. */
  cut: number[];
  /** Who betrayed it. Views show only the viewer's own betrayals until the end. */
  betrayed: Seat[];
}

export type Phase = 'lead' | 'join' | 'talk' | 'vote' | 'over';

interface Common {
  seats: number;
  phase: Phase;
  talk: boolean;
  /** 1 for each field the wardens hold. */
  land: number[];
  /** The leader, or whoever speaks. */
  turn: Seat;
  /** The field and ally of the assault under way, or -1. */
  target: number;
  ally: Seat;
  said: (Stance | null)[];
  /** Whether the war went to a final vote. */
  tried: boolean;
  /** Whoever got the most votes. */
  named: Seat[];
  winner: Role | null;
}

export interface State extends Common {
  roles: Role[];
  forts: number[];
  seen: number[][];
  assaults: Assault[];
  /** Whether the leader betrays the assault under way. */
  plot: boolean;
  queue: Seat[];
  ballots: Ballot<Seat>[];
}

export interface View extends Common {
  roles: (Role | null)[];
  /** Whether a fort stands on each field, as far as this seat knows. */
  forts: (boolean | null)[];
  assaults: Assault[];
  votes: (Seat | null)[];
  acted: boolean[];
}

// The map

export function taken(land: readonly number[]) {
  let n = 0;
  for (const c of WILDS) n += land[c];
  return n;
}

export const canAttack = (land: readonly number[], c: number) =>
  land[c] === 0 && NEAR[c].some((j) => land[j] === 1);

export const targets = (land: readonly number[]) => WILDS.filter((c) => canAttack(land, c));

/** Raider fields left with no raider neighbor once `c` is taken. */
export const cutOff = (land: readonly number[], c: number) =>
  NEAR[c].filter((j) => !land[j] && NEAR[j].every((k) => k === c || land[k] === 1));

/** How often each field has driven back an assault. */
export function repulsed(assaults: readonly Assault[]) {
  const out = isle.fill(0);
  for (const a of assaults) if (!a.won) out[a.cell]++;
  return out;
}

/** Whether an assault ever took `c`, which proves it holds no fort. */
export const stormed = (assaults: readonly Assault[], c: number) =>
  assaults.some((a) => a.won && a.cell === c);

function layForts(random: Random): number[] {
  for (let tries = 0; ; tries++) {
    const forts = isle.fill(0);
    const free = ROWS.slice(0, SHORE).map((_, r) =>
      random.shuffle(WILDS.filter((c) => isle.row(c) === r)),
    );
    // One fort in each row, then the rest in the rows nearer the shore.
    const order = [0, 1, 2, 3, 4, ...random.shuffle([2, 3, 4, 1])];
    for (let k = 0; k < FORTS; k++) forts[free[order[k % order.length]].pop()!] = 1;
    // Forts must not wall off much of the island.
    const open = flood(board, HOME, (c) => !forts[c]);
    if (open.length >= WILDS.length - FORTS - 1 || tries > 20) return forts;
  }
}

export function setup(n: number, settings: Settings, random: Random): State {
  const t = tableFor(n);
  const roles = cast.deal(n, Array<Role>(t.raiders).fill('raider'), 'warden', random);
  const forts = layForts(random);
  // Scouts cover the southern rows, each warden seeing different fields while they last.
  const near = WILDS.filter((c) => isle.row(c) >= SHORE - 3);
  const kinds = [near.filter((c) => forts[c]), near.filter((c) => !forts[c])];
  const bags = kinds.map((k) => random.shuffle(k));
  const seen = roles.map((role) => {
    if (role === 'raider') return WILDS.slice();
    const out: number[] = [];
    SCOUT.forEach((many, k) => {
      for (let i = 0; i < many; i++) {
        let bag = bags[k].filter((c) => !out.includes(c));
        if (!bag.length) bag = random.shuffle(kinds[k].filter((c) => !out.includes(c)));
        const c = bag.pop();
        bags[k] = bag;
        if (c !== undefined) out.push(c);
      }
    });
    return out;
  });
  return {
    seats: n,
    phase: 'lead',
    talk: settings.talk !== 'aloud',
    land: isle.fill((c) => (isShore(c) ? 1 : 0)),
    turn: random.int(0, n - 1),
    target: -1,
    ally: -1,
    said: Array(n).fill(null),
    tried: false,
    named: [],
    winner: null,
    roles,
    forts,
    seen,
    assaults: [],
    plot: false,
    queue: [],
    ballots: [],
  };
}

export function turn(s: State): Seat[] {
  if (s.phase === 'lead') return [s.turn];
  if (s.phase === 'join') return [s.ally];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  if (s.phase === 'vote') return awaitingVotes(s.ballots, seatOrder(s.seats));
  return [];
}

// Assaults

export interface Launch {
  cell: number;
  ally: Seat;
  betray?: boolean;
}

function readBetray(s: State, seat: Seat, betray: unknown) {
  if (typeof betray !== 'boolean') refuse('Choose to fight or betray');
  if (betray && s.roles[seat] !== 'raider') refuse('Wardens always fight');
  return betray;
}

export function launch(s: State, seat: Seat, given: unknown) {
  if (s.phase !== 'lead') refuse('No assault can start now');
  const { cell, ally, betray } = (given && typeof given === 'object' ? given : {}) as Launch;
  if (!isle.isCell(cell) || !canAttack(s.land, cell)) refuse('Choose a raider field on the border');
  if (!isSeat(ally, s.seats) || ally === seat) refuse('Choose another player to join you');
  s.plot = readBetray(s, seat, betray ?? false);
  s.target = cell;
  s.ally = ally;
  s.phase = 'join';
}

function finish(s: State, winner: Role) {
  s.winner = winner;
  s.phase = 'over';
}

export function join(s: State, seat: Seat, betray: unknown) {
  if (s.phase !== 'join') refuse('No assault is waiting');
  const betrayed: Seat[] = [];
  if (s.plot) betrayed.push(s.turn);
  if (readBetray(s, seat, betray)) betrayed.push(seat);
  const cell = s.target;
  const won = !betrayed.length && !s.forts[cell];
  const cut = won ? cutOff(s.land, cell) : [];
  if (won) for (const c of [cell, ...cut]) s.land[c] = 1;
  s.assaults.push({ seat: s.turn, ally: seat, cell, won, cut, betrayed });
  s.target = -1;
  s.ally = -1;
  s.plot = false;
  s.turn = (s.turn + 1) % s.seats;

  const t = tableFor(s.seats);
  const got = taken(s.land);
  const left = t.turns - s.assaults.length;
  if (got >= t.conquest) return finish(s, 'warden');
  // Assaults seldom take more than two fields each.
  const most = got + Math.min(WILDS.length - got, left * 2);
  if (most < t.foothold) return finish(s, 'raider');
  if (left) {
    s.phase = 'lead';
    return;
  }
  s.tried = true;
  if (s.talk) {
    s.phase = 'talk';
    s.queue = seatOrder(s.seats, s.turn);
  } else s.phase = 'vote';
}

// The trial

export function speak(s: State, seat: Seat, given: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const stance = readStance(readStatement(given).stance, s.seats);
  if (stance?.target === seat) refuse('Choose another player');
  s.said[seat] = stance;
  s.queue.shift();
  if (s.queue.length) s.turn = s.queue[0];
  else s.phase = 'vote';
}

export function vote(s: State, seat: Seat, target: unknown) {
  if (s.phase !== 'vote') refuse('There is no vote now');
  if (!isSeat(target, s.seats)) refuse('Vote for a player');
  if (target === seat) refuse('Vote for someone else');
  castVote(s.ballots, seat, target);
  if (s.ballots.length < s.seats) return;
  const votes = s.ballots.map((b) => b.vote);
  const top = Math.max(...votes.map((i) => countVotes(votes, i)));
  const most = seatOrder(s.seats).filter((i) => countVotes(votes, i) === top);
  // A tie between two unmasks both. A wider tie unmasks nobody.
  s.named = most.length <= 2 ? most : [];
  const caught = s.named.some((i) => s.roles[i] === 'raider');
  finish(s, caught ? 'warden' : 'raider');
}

export function end(s: State): Result | null {
  if (!s.winner) return null;
  const n = taken(s.land);
  const held = `${n} ${n === 1 ? 'field' : 'fields'}`;
  const label =
    s.winner === 'warden'
      ? s.tried
        ? 'The wardens caught a raider'
        : `The wardens conquered ${held}`
      : s.tried
        ? 'The raiders escaped the vote'
        : `The raiders held the wardens to ${held}`;
  return cast.win(s.roles, s.winner, label);
}

export function view(s: State, seat: Seat | null): View {
  const { roles, forts, seen, assaults, plot, queue, ballots, ...rest } = s;
  const over = s.phase === 'over';
  const known = isle.fill<boolean | null>(null);
  for (const c of over ? WILDS : seat === null ? [] : seen[seat]) known[c] = forts[c] === 1;
  return {
    ...rest,
    roles: cast.see(roles, seat, over),
    forts: known,
    assaults: over
      ? assaults
      : assaults.map((a) => ({ ...a, betrayed: a.betrayed.filter((i) => i === seat) })),
    votes: votesBySeat(over ? ballots : privateVotes(ballots, seat), s.seats),
    acted: roles.map((_, i) =>
      s.phase === 'talk' ? !queue.includes(i) : s.phase === 'vote' && hasVoted(ballots, i),
    ),
  };
}
