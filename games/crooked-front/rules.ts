// The rules of Crooked Front, shared by the engine, the computer players, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  countVotes,
  flood,
  forTable,
  generate,
  hasVoted,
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
import { FIELDS, type Isle, isleOf, SHORE, WILDS } from './island';

export type Role = 'warden' | 'raider';
export const cast = hiddenRoles<Role, Role>({
  sides: { warden: 'warden', raider: 'raider' },
  sees: (viewer, other) => (viewer === 'raider' && other === 'raider' ? 'raider' : null),
});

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
  /** The outline of the island, read with `isleOf`. */
  coast: string;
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

/** Fields the wardens have taken beyond their shore. */
export function taken(land: readonly number[]) {
  let n = -SHORE;
  for (const held of land) n += held;
  return n;
}

/** How often each field has driven back an assault. */
export function repulsed(assaults: readonly Assault[]) {
  const out = Array<number>(FIELDS).fill(0);
  for (const a of assaults) if (!a.won) out[a.cell]++;
  return out;
}

/** Whether an assault ever took `c`, which proves it holds no fort. */
export const stormed = (assaults: readonly Assault[], c: number) =>
  assaults.some((a) => a.won && a.cell === c);

/** Where each band of fields begins, counting from the far north. */
const BANDS = [0, 3, 7, 12, 16, WILDS];

/** The raiders' fields from the farthest inland to the nearest the shore. */
const inland = (isle: Isle) =>
  isle.wilds.slice().sort((a, b) => isle.far[b] - isle.far[a] || a - b);

/** Fields scouts can reach, in the three bands nearest the shore. */
const scouted = (isle: Isle) => inland(isle).slice(BANDS[2]);

function layForts(isle: Isle, random: Random): number[] {
  const { hex, wilds, home, neck } = isle;
  const order = inland(isle);
  const bands = BANDS.slice(1).map((end, k) => order.slice(BANDS[k], end));
  const near = scouted(isle);
  const lay = (r: Random) => {
    const forts = hex.fill(0);
    // A fort never blocks the only way onto a peninsula.
    const free = bands.map((band) => r.shuffle(band.filter((c) => neck[c] < 2)));
    // One fort in each band, then the rest in the bands nearer the shore.
    const plan = [0, 1, 2, 3, 4, ...r.shuffle([2, 3, 4, 1])];
    let left = FORTS;
    for (const k of plan) {
      if (!left) break;
      const c = free[k].pop();
      if (c === undefined) continue;
      forts[c] = 1;
      left--;
    }
    return left ? null : forts;
  };
  const reach = (forts: number[]) => flood(hex, home, (c) => !forts[c]).length;
  return generate(random, {
    tries: 30,
    make: lay,
    // Forts must not wall off much of the island, and scouts need some to find.
    playable: (forts) =>
      reach(forts) >= WILDS - FORTS - 1 && near.filter((c) => forts[c]).length >= 2,
    fallback: () => {
      const forts = hex.fill(0);
      const spare = random.shuffle(wilds.filter((c) => !neck[c]));
      for (const c of spare.slice(0, FORTS)) forts[c] = 1;
      return forts;
    },
  });
}

export function setup(n: number, settings: Settings, random: Random, coast: string): State {
  const t = tableFor(n);
  const roles = cast.deal(n, Array<Role>(t.raiders).fill('raider'), 'warden', random);
  const isle = isleOf(coast);
  const forts = layForts(isle, random);
  // Scouts cover the fields nearer the shore, each warden seeing different fields while they last.
  const near = scouted(isle);
  const kinds = [near.filter((c) => forts[c]), near.filter((c) => !forts[c])];
  const bags = kinds.map((k) => random.shuffle(k));
  const seen = roles.map((role) => {
    if (role === 'raider') return isle.wilds.slice();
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
    coast,
    phase: 'lead',
    talk: settings.talk !== 'aloud',
    land: isle.hex.fill((c) => (isle.isShore(c) ? 1 : 0)),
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
  const isle = isleOf(s.coast);
  if (!isle.hex.isCell(cell) || !isle.canAttack(s.land, cell))
    refuse('Choose a raider field on the border');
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
  const cut = won ? isleOf(s.coast).cutOff(s.land, cell) : [];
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
  const most = got + Math.min(WILDS - got, left * 2);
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
  const known = Array<boolean | null>(FIELDS).fill(null);
  for (const c of over ? isleOf(s.coast).wilds : seat === null ? [] : seen[seat])
    known[c] = forts[c] === 1;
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
