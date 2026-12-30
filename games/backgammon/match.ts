import {
  type Race,
  type Random,
  raceStart,
  raceTurns,
  refuse,
  rollDice,
  withDoubles,
  without,
} from 'zolvery';
import {
  apply,
  CHECKERS,
  canMove,
  type Hop,
  legal,
  OFF,
  opening,
  see,
  store,
  worth,
} from './board';

export interface Cube {
  value: number;
  /** The seat that may redouble, or null while the cube is in the middle. */
  owner: number | null;
  /** True while an offer waits for an answer. */
  offered: boolean;
}

export interface Won {
  seat: number;
  points: number;
  /** 1 single, 2 gammon, 3 backgammon, 0 when a double was dropped. */
  kind: number;
}

export interface State extends Race {
  /** Each seat's checkers in its own numbering. */
  sides: number[][];
  /** The opening throw, one die per seat, while it is being played. */
  first: number[] | null;
  last: { seat: number; hops: Hop[]; hit: boolean } | null;
  /** Points needed to win the match. */
  length: number;
  score: number[];
  cube: Cube;
  /** 0 before the Crawford game, 1 during it, 2 after. */
  crawford: number;
  won: Won | null;
}

export const over = (s: State) => s.score[0] >= s.length || s.score[1] >= s.length;

export function mayDouble(s: State): boolean {
  return (
    s.length > 1 &&
    s.crawford !== 1 &&
    !s.cube.offered &&
    !s.dice.length &&
    (s.cube.owner === null || s.cube.owner === s.turn) &&
    s.cube.value < 64 &&
    // Doubling gains nothing once the cube already covers what is needed.
    s.score[s.turn] + s.cube.value < s.length
  );
}

export const turns = raceTurns<State>({
  roll: (random) => rollDice(random, 2),
  canMove: (s) => canMove(see(s.sides, s.turn), s.dice),
  auto: (s) => !mayDouble(s),
});

/** Sets up a game and throws the opening dice. */
function begin(s: State, random: Random) {
  s.sides = [opening(), opening()];
  s.cube = { value: 1, owner: null, offered: false };
  s.last = null;
  s.passed = [];
  s.dice = [];
  let a = random.die();
  let b = random.die();
  while (a === b) {
    a = random.die();
    b = random.die();
  }
  s.first = [a, b];
  s.turn = a > b ? 0 : 1;
  turns.give(s, [a, b], random);
}

export function create(length: number, random: Random): State {
  const s: State = {
    ...raceStart(),
    sides: [],
    first: null,
    last: null,
    length,
    score: [0, 0],
    cube: { value: 1, owner: null, offered: false },
    crawford: 0,
    won: null,
  };
  begin(s, random);
  return s;
}

function finish(s: State, seat: number, kind: number, random: Random) {
  const points = Math.max(1, kind) * s.cube.value;
  s.score[seat] += points;
  s.won = { seat, points, kind };
  s.dice = [];
  s.passed = [];
  s.cube.offered = false;
  if (over(s)) return;
  if (s.crawford === 1) s.crawford = 2;
  else if (s.crawford === 0 && s.score[seat] === s.length - 1) s.crawford = 1;
  begin(s, random);
}

/** Plays a whole turn given as `[from, die]` pairs. */
export function playTurn(s: State, given: unknown, random: Random) {
  turns.ready(s);
  if (!Array.isArray(given) || given.length < 1 || given.length > 4) refuse('Move your checkers');
  const pos = see(s.sides, s.turn);
  let rest = withDoubles(s.dice);
  const hops: Hop[] = [];
  let hit = false;
  for (const g of given) {
    if (!Array.isArray(g)) refuse('Move your checkers');
    const hop = legal(pos, rest).find(([from, , die]) => from === g[0] && die === g[1]);
    if (!hop) refuse("That move isn't allowed");
    if (apply(pos, hop[0], hop[1])) hit = true;
    hops.push(hop);
    rest = without(rest, hop[2]);
  }
  if (legal(pos, rest).length) refuse('Play as many dice as you can');
  s.sides = store(pos, s.turn, s.sides);
  s.last = { seat: s.turn, hops, hit };
  s.first = null;
  s.won = null;
  if (pos[OFF] === CHECKERS) finish(s, s.turn, worth(s.sides[1 - s.turn]), random);
  else turns.done(s, random);
}

export function roll(s: State, random: Random) {
  if (s.cube.offered) refuse('Answer the double first');
  turns.roll(s, random);
}

export function offer(s: State) {
  if (!mayDouble(s)) refuse("You can't double now");
  s.cube.offered = true;
  s.won = null;
}

export function answer(s: State, take: boolean, random: Random) {
  if (!s.cube.offered) refuse('Nobody has doubled');
  if (!take) return finish(s, s.turn, 0, random);
  s.cube = { value: s.cube.value * 2, owner: 1 - s.turn, offered: false };
  turns.start(s, random);
}
