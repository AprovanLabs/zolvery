import {
  awaitingVotes,
  type Ballot,
  castVote,
  hasVoted,
  MIXED_DECK,
  type Point,
  privateVotes,
  promptBank,
  type Random,
  refuse,
  type Seat,
  seatOrder,
  togetherResult,
  votesBySeat,
} from 'zolvery';
import { apart, type Landscape, makeLandscape, type PlaceKind, SIZE } from './landscape';
import text from './prompts.txt';

/** Each prompt is `question|places that suit it`, the most tempting first. */
export const bank = promptBank(text);
export const placesOf = (p: number) => bank.fields(p)[1].split(' ') as PlaceKind[];

export const ROUNDS = 8;
export const FULL = 10;
/** Pins this close on average earn full marks. */
export const NEAR = 50;
/** Pins this far apart on average earn nothing. */
export const FAR = 340;

/** Points a round the team needs. */
export const PACE: Record<string, number> = { easy: 4.5, usual: 6, hard: 7.5 };
export const goalFor = (rounds: number, level: unknown) =>
  Math.round(rounds * (PACE[String(level)] ?? PACE.usual));

export interface Round {
  prompt: number;
  map: Landscape;
}

export interface Played extends Round {
  /** Each seat's pin, or null for a seat that sat out. */
  pins: (Point | null)[];
  points: number;
}

export interface State {
  seats: number;
  goal: number;
  deck: number[];
  now: Round | null;
  ballots: Ballot<Point>[];
  played: Played[];
}

/** The average distance between every pair of pins. */
export function spread(pins: readonly Point[]): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < pins.length; i++)
    for (let j = i + 1; j < pins.length; j++) {
      sum += apart(pins[i], pins[j]);
      n++;
    }
  return n ? sum / n : 0;
}

export function scoreOf(pins: readonly Point[]): number {
  if (pins.length < 2) return 0;
  const share = (FAR - spread(pins)) / (FAR - NEAR);
  return Math.round(FULL * Math.max(0, Math.min(1, share)));
}

export const totalOf = (played: readonly { points: number }[]) =>
  played.reduce((n, r) => n + r.points, 0);

export const pinned = (pins: readonly (Point | null)[]) => pins.filter((p): p is Point => !!p);

export function middle(pins: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of pins) {
    x += p[0];
    y += p[1];
  }
  return [Math.round(x / pins.length), Math.round(y / pins.length)];
}

function deal(prompt: number, played: readonly Played[], random: Random): Round {
  const recent = played.slice(-2);
  const away: Point[] = [];
  for (const r of recent) {
    away.push(r.map.spots[0].at);
    const pins = pinned(r.pins);
    if (pins.length) away.push(middle(pins));
  }
  return {
    prompt,
    map: makeLandscape(random, {
      want: placesOf(prompt),
      unlike: recent.map((r) => r.map.shape),
      away,
    }),
  };
}

export function setup(seats: number, settings: Record<string, unknown>, random: Random): State {
  const rounds = Number(settings.rounds) || ROUNDS;
  const deck = bank.draw(MIXED_DECK, rounds, random);
  return {
    seats,
    goal: goalFor(rounds, settings.target),
    deck,
    now: deal(deck[0], [], random),
    ballots: [],
    played: [],
  };
}

export const turn = (s: State): Seat[] =>
  s.now ? awaitingVotes(s.ballots, seatOrder(s.seats)) : [];

const onMap = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= SIZE;

function finish(s: State, random: Random) {
  const pins = votesBySeat(s.ballots, s.seats);
  s.played.push({ ...s.now!, pins, points: scoreOf(pinned(pins)) });
  s.ballots = [];
  const next = s.deck[s.played.length];
  s.now = next === undefined ? null : deal(next, s.played, random);
}

export function pin(s: State, seat: Seat, at: unknown, random: Random) {
  if (!s.now) refuse('The game is over');
  if (!Array.isArray(at) || at.length !== 2 || !onMap(at[0]) || !onMap(at[1]))
    refuse('Pin a spot on the map');
  castVote(s.ballots, seat, [at[0], at[1]]);
  if (!turn(s).length) finish(s, random);
}

/** Ends the round without the players still choosing. */
export function carryOn(s: State, random: Random) {
  if (s.now) finish(s, random);
}

export const end = (s: State) =>
  s.now ? null : togetherResult(s.seats, totalOf(s.played), s.goal);

export interface View {
  seats: number;
  rounds: number;
  goal: number;
  now: Round | null;
  /** Whether each seat has pinned. */
  ready: boolean[];
  /** This viewer's own pin before the reveal. */
  mine: Point | null;
  played: Played[];
}

export function view(s: State, me: Seat | null): View {
  return {
    seats: s.seats,
    rounds: s.deck.length,
    goal: s.goal,
    now: s.now,
    ready: seatOrder(s.seats).map((i) => hasVoted(s.ballots, i)),
    mine: privateVotes(s.ballots, me)[0]?.vote ?? null,
    played: s.played,
  };
}
