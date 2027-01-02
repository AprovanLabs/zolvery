// Goita for four players in two pairs.
import {
  type Bout,
  deal,
  type Random,
  type Result,
  refuse,
  type Seat,
  teamOf,
  teamWins,
  without,
} from 'zolvery';

export type Piece = 'P' | 'L' | 'N' | 'S' | 'G' | 'B' | 'R' | 'K';
/** Cheapest first. */
export const KINDS: Piece[] = ['P', 'L', 'N', 'S', 'G', 'B', 'R', 'K'];
export const VALUE: Record<Piece, number> = {
  P: 10,
  L: 20,
  N: 20,
  S: 30,
  G: 30,
  B: 40,
  R: 40,
  K: 50,
};
export const COPIES: Record<Piece, number> = { P: 10, L: 4, N: 4, S: 4, G: 4, B: 2, R: 2, K: 2 };
export const NAME: Record<Piece, string> = {
  P: 'Pawn',
  L: 'Lance',
  N: 'Knight',
  S: 'Silver',
  G: 'Gold',
  B: 'Bishop',
  R: 'Rook',
  K: 'King',
};
export const SEATS = [0, 1, 2, 3];
export const HAND = 8;
export const side = (seat: Seat) => teamOf(seat);
export const mateOf = (seat: Seat) => (seat + 2) % 4;

/** One turn: a piece that matches or lies face down, then an attack. */
export interface Pair {
  seat: Seat;
  /** Null while hidden from the viewer. */
  first: Piece | null;
  hidden: boolean;
  attack: Piece;
}

export interface Scored {
  winner: Seat;
  points: number;
  /** The pieces that scored. */
  pieces: Piece[];
  doubled: boolean;
  /** Pawns dealt to the winner when that alone won the hand. */
  pawns: number;
  hands: Piece[][];
}

interface Table {
  target: number;
  hand: number;
  scores: number[];
  dealer: Seat;
  turn: Seat;
  phase: 'ask' | 'play' | 'scored' | 'over';
  /** Seats dealt five pawns, which everyone is shown. */
  fives: Seat[];
  /** Counts deals, redeals included. */
  dealt: number;
  pairs: Pair[];
  /** Seats that passed since the last attack. */
  passed: Seat[];
  /** Passes each seat made this hand, by the piece attacked. */
  ducked: Piece[][];
  ready: boolean[];
  scored: Scored | null;
}

export interface State extends Table {
  hands: Piece[][];
}
export type View = Table & { cards: Piece[]; left: number[] };
export type GoitaMove = ['play', [Piece, Piece]] | ['pass'];
export const ART: Record<Piece, string> = {
  P: 'pawn',
  L: 'lance',
  N: 'knight',
  S: 'silver',
  G: 'gold',
  B: 'bishop',
  R: 'rook',
  K: 'king',
};

export const count = (hand: readonly Piece[], k: Piece) => {
  let n = 0;
  for (const c of hand) if (c === k) n++;
  return n;
};
export const kindsIn = (hand: readonly Piece[]) => KINDS.filter((k) => hand.includes(k));
export const sorted = (hand: readonly Piece[]) =>
  hand.slice().sort((a, b) => KINDS.indexOf(a) - KINDS.indexOf(b));

export const matches = (c: Piece, attack: Piece) =>
  c === attack || (c === 'K' && attack !== 'L' && attack !== 'P');

/** The attack `seat` faces, or null on a free lead. */
export function facing(t: Pick<Table, 'pairs'>, seat: Seat): Piece | null {
  const last = t.pairs[t.pairs.length - 1];
  return !last || last.seat === seat ? null : last.attack;
}

export const kingShown = (pairs: readonly Pair[]) =>
  pairs.some((p) => p.attack === 'K' || (!p.hidden && p.first === 'K'));

/** The pieces that may go down first. */
export function firsts(hand: readonly Piece[], attack: Piece | null): Piece[] {
  return kindsIn(hand).filter((k) => !attack || matches(k, attack));
}

/** The pieces that may attack once `first` is down. */
export function attacks(
  hand: readonly Piece[],
  first: Piece,
  attack: Piece | null,
  shown: boolean,
) {
  const rest = without(hand, first);
  const kings = count(hand, 'K');
  const free = shown || kings === 2 || (!!attack && first === 'K');
  return kindsIn(rest).filter((k) => k !== 'K' || free);
}

export function legal(t: Pick<Table, 'pairs' | 'turn'>, hand: readonly Piece[]): GoitaMove[] {
  const f = facing(t, t.turn);
  const shown = kingShown(t.pairs);
  const out: GoitaMove[] = [];
  for (const a of firsts(hand, f))
    for (const b of attacks(hand, a, f, shown)) out.push(['play', [a, b]]);
  if (f) out.push(['pass']);
  return out;
}

export const worth = (first: Piece, attack: Piece, free: boolean) =>
  VALUE[attack] * (free && first === attack ? 2 : 1);

export const boutOf = (p: Pair): Bout<Piece> => ({
  attack: p.attack,
  defense: p.first,
  hidden: p.hidden,
  by: p.seat,
  foe: p.seat,
});

export const SET = KINDS.flatMap((k) => Array<Piece>(COPIES[k]).fill(k));

function award(s: State, scored: Scored) {
  s.scored = scored;
  s.scores[side(scored.winner)] += scored.points;
  s.ready = [false, false, false, false];
  s.phase = s.scores[side(scored.winner)] >= s.target ? 'over' : 'scored';
}

/** What a hand full of pawns wins at once. */
export function gift(hands: readonly Piece[][]): Omit<Scored, 'hands'> | null {
  const pawns = hands.map((h) => count(h, 'P'));
  for (const seat of SEATS) {
    const n = pawns[seat];
    const rest = sorted(hands[seat].filter((c) => c !== 'P'));
    const top = rest[rest.length - 1];
    if (n === 8) return { winner: seat, points: 100, pieces: ['P'], doubled: false, pawns: 8 };
    if (n === 7)
      return { winner: seat, points: VALUE[top] * 2, pieces: [top, top], doubled: true, pawns: 7 };
    if (n === 6)
      return { winner: seat, points: VALUE[top], pieces: [top], doubled: false, pawns: 6 };
    if (n === 5 && pawns[mateOf(seat)] === 5)
      return { winner: seat, points: 150, pieces: ['P', 'P'], doubled: false, pawns: 10 };
  }
  return null;
}

export function dealHand(s: State, random: Random) {
  s.hands = deal(random.shuffle(SET), 4, HAND).hands;
  s.turn = s.dealer;
  s.phase = 'play';
  s.pairs = [];
  s.passed = [];
  s.ducked = [[], [], [], []];
  s.ready = [false, false, false, false];
  s.scored = null;
  s.dealt++;
  s.fives = [];
  const g = gift(s.hands);
  if (g) {
    award(s, { ...g, hands: s.hands.map((h) => h.slice()) });
    return;
  }
  for (let k = 0; k < 4; k++) {
    const seat = (s.dealer + k) % 4;
    if (count(s.hands[seat], 'P') === 5) s.fives.push(seat);
  }
  if (s.fives.length) {
    s.phase = 'ask';
    s.turn = mateOf(s.fives[0]);
  }
}

/** The partner of a seat dealt five pawns keeps the hand or has it dealt again. */
export function answer(s: State, keep: unknown, random: Random) {
  if (s.phase !== 'ask') refuse('There is nothing to decide');
  if (typeof keep !== 'boolean') refuse('Choose to play or redeal');
  if (!keep) {
    dealHand(s, random);
    return;
  }
  const k = s.fives.indexOf(mateOf(s.turn)) + 1;
  if (k < s.fives.length) s.turn = mateOf(s.fives[k]);
  else {
    s.phase = 'play';
    s.turn = s.dealer;
  }
}

export function start(target: number, random: Random): State {
  const s: State = {
    target,
    hand: 1,
    scores: [0, 0],
    dealer: random.int(0, 3),
    turn: 0,
    phase: 'play',
    fives: [],
    dealt: 0,
    pairs: [],
    passed: [],
    ducked: [],
    ready: [],
    scored: null,
    hands: [],
  };
  dealHand(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.phase === 'scored' ? SEATS.filter((i) => !s.ready[i]) : s.phase === 'over' ? [] : [s.turn];

function skip(s: State) {
  const f = facing(s, s.turn)!;
  s.passed.push(s.turn);
  s.ducked[s.turn].push(f);
  s.turn = (s.turn + 1) % 4;
}

/** Applies a move without checking it. */
export function apply(s: State, move: GoitaMove) {
  const seat = s.turn;
  if (move[0] === 'pass') skip(s);
  else {
    const [first, attack] = move[1];
    const free = !facing(s, seat);
    s.hands[seat] = without(without(s.hands[seat], first), attack);
    s.pairs.push({ seat, first, hidden: free, attack });
    s.passed = [];
    if (!s.hands[seat].length) {
      const doubled = free && first === attack;
      if (doubled) s.pairs[s.pairs.length - 1].hidden = false;
      award(s, {
        winner: seat,
        points: worth(first, attack, free),
        pieces: doubled ? [first, attack] : [attack],
        doubled,
        pawns: 0,
        hands: s.hands.map((h) => h.slice()),
      });
      return;
    }
    s.turn = (seat + 1) % 4;
  }
}

export function playPair(s: State, seat: Seat, args: unknown) {
  if (s.phase !== 'play') refuse('No pieces can be played now');
  const [first, attack] = (Array.isArray(args) ? args : []) as Piece[];
  const hand = s.hands[seat];
  if (!hand.includes(first) || !without(hand, first).includes(attack))
    refuse("Those pieces aren't in your hand");
  const f = facing(s, seat);
  if (f && !matches(first, f)) refuse(`Match the ${NAME[f].toLowerCase()} first`);
  if (!attacks(hand, first, f, kingShown(s.pairs)).includes(attack))
    refuse('A king attacks only once the other king has shown or you hold both');
  apply(s, ['play', [first, attack]]);
}

export function pass(s: State, seat: Seat) {
  if (s.phase !== 'play') refuse('No pieces can be played now');
  if (!facing(s, seat)) refuse('You lead now, so play two pieces');
  apply(s, ['pass']);
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  s.dealer = s.scored!.winner;
  dealHand(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'over') return null;
  const t = s.scores[0] > s.scores[1] ? 0 : 1;
  return teamWins(t, 4, `Winning team, ${s.scores[t]} to ${s.scores[1 - t]}`);
}

export function see({ hands, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    pairs: t.pairs.map((p) =>
      p.hidden && p.seat !== seat && !t.scored ? { ...p, first: null } : p,
    ),
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
  };
}

/** Why a hand scored what it did. */
export function how(x: Scored): string {
  const k = NAME[x.pieces[0]];
  if (x.pawns === 10) return 'Both partners dealt five pawns';
  if (x.pawns) return `Dealt ${x.pawns} pawns`;
  return x.doubled ? `${k} pair, scored double` : `Last attack: ${k}`;
}
