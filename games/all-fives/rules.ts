import {
  type Domino,
  type DominoLine,
  type DominoPlay,
  deal,
  dominoHalves,
  dominoPips,
  dominoSet,
  emptyLine,
  endsFor,
  isDomino,
  isDouble,
  layDomino,
  lineEnds,
  linePlays,
  type Random,
  type Result,
  refuse,
  type Seat,
  sortDominoes,
  without,
} from 'zolvery';

export const LENGTHS: Record<string, number> = { '50': 50, '100': 100, '150': 150 };
export const MOST_ROUNDS = 10;

export const weight = (hand: readonly Domino[]) => hand.reduce((n, d) => n + dominoPips(d), 0);
export const toFive = (n: number) => Math.round(n / 5) * 5;

/** The pips showing at both ends. A double at an end counts both halves. */
export function count(line: DominoLine) {
  const t = line.tiles;
  if (!t.length) return 0;
  if (t.length === 1) return dominoPips(t[0]);
  const [l, r] = lineEnds(line)!;
  return (isDouble(t[0]) ? l * 2 : l) + (isDouble(t[t.length - 1]) ? r * 2 : r);
}

export const points = (line: DominoLine) => {
  const c = count(line);
  return c % 5 === 0 ? c : 0;
};

export const worth = (line: DominoLine, p: DominoPlay) => points(layDomino(line, p.tile, p.end));

/** Plays that differ. When both ends show the same number, one side is enough. */
export function choices(line: DominoLine, hand: readonly Domino[]) {
  const all = linePlays(line, hand);
  const e = lineEnds(line);
  return e && e[0] === e[1] ? all.filter((p) => p.end === 'right') : all;
}

export interface Event {
  seat: Seat;
  kind: 'lay' | 'draw' | 'pass';
  tile: Domino | null;
  end: 'left' | 'right';
  n: number;
}

export interface Outcome {
  winner: Seat | null;
  blocked: boolean;
  bonus: number;
  hands: Domino[][];
}

interface Table {
  target: number;
  round: number;
  turn: Seat;
  line: DominoLine;
  scores: number[];
  events: Event[];
  /** Numbers each seat showed it lacked by drawing or passing. */
  lacks: number[][];
  over: Outcome | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: Domino[][];
  yard: Domino[];
  /** Tiles the current seat drew this turn. */
  drawn: Domino[];
}

export interface View extends Table {
  tiles: Domino[];
  drawn: Domino[];
  left: number[];
  yard: number;
}

/** The heaviest double, or else the heaviest tile, opens the match. */
function opener(hands: Domino[][]) {
  let best = -1;
  let seat = 0;
  hands.forEach((h, i) => {
    for (const d of h) {
      const k = (isDouble(d) ? 100 : 0) + dominoPips(d) * 10 + dominoHalves(d)[1];
      if (k > best) [best, seat] = [k, i];
    }
  });
  return seat;
}

function fresh(s: State, n: number, leader: Seat | null, random: Random) {
  const d = deal(dominoSet(random), n, n > 3 ? 5 : 7);
  s.hands = d.hands.map(sortDominoes);
  s.yard = d.rest;
  s.drawn = [];
  s.turn = leader ?? opener(s.hands);
  s.line = emptyLine();
  s.events = [];
  s.lacks = s.hands.map(() => []);
  s.over = null;
  s.ready = s.hands.map(() => false);
}

export function start(n: number, target: number, random: Random): State {
  const s = { target, round: 0, scores: Array<number>(n).fill(0) } as State;
  fresh(s, n, null, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.over ? s.ready.flatMap((r, i) => (r ? [] : [i])) : [s.turn];

function check(s: State, seat: Seat) {
  if (s.over) refuse('This round is over');
  if (seat !== s.turn) refuse("It isn't your turn");
}

function lack(s: State, seat: Seat) {
  s.lacks[seat] = [...new Set([...s.lacks[seat], ...(lineEnds(s.line) ?? [])])];
}

function pass(s: State) {
  s.turn = (s.turn + 1) % s.hands.length;
  s.drawn = [];
}

function close(s: State, winner: Seat | null, blocked: boolean) {
  let bonus = 0;
  if (winner !== null) {
    const others = s.hands.filter((_, i) => i !== winner);
    bonus = blocked
      ? toFive(Math.max(0, others.reduce((n, h) => n + weight(h), 0) - weight(s.hands[winner])))
      : others.reduce((n, h) => n + toFive(weight(h)), 0);
    s.scores[winner] += bonus;
  }
  s.over = { winner, blocked, bonus, hands: s.hands.map((h) => h.slice()) };
}

export function lay(s: State, seat: Seat, args: unknown) {
  check(s, seat);
  const { tile, end } = (args ?? {}) as DominoPlay;
  if (!isDomino(tile) || !s.hands[seat].includes(tile)) refuse("That domino isn't in your hand");
  if (end !== 'left' && end !== 'right') refuse('Pick an end');
  if (!endsFor(s.line, tile).includes(end)) refuse("That domino doesn't fit there");
  s.hands[seat] = without(s.hands[seat], tile);
  s.line = layDomino(s.line, tile, end);
  const n = points(s.line);
  s.scores[seat] += n;
  s.events.push({ seat, kind: 'lay', tile, end, n });
  if (s.scores[seat] >= s.target) {
    s.over = { winner: seat, blocked: false, bonus: 0, hands: s.hands.map((h) => h.slice()) };
    return;
  }
  if (!s.hands[seat].length) close(s, seat, false);
  else if (!s.yard.length && !s.hands.some((h) => linePlays(s.line, h).length)) block(s);
  else pass(s);
}

export function pull(s: State, seat: Seat) {
  check(s, seat);
  if (linePlays(s.line, s.hands[seat]).length) refuse('You have a domino that fits');
  if (!s.yard.length) refuse('No dominoes left to draw');
  lack(s, seat);
  let n = 0;
  while (s.yard.length) {
    const d = s.yard.shift()!;
    s.hands[seat].push(d);
    s.drawn.push(d);
    n++;
    if (endsFor(s.line, d).length) break;
  }
  s.hands[seat] = sortDominoes(s.hands[seat]);
  s.events.push({ seat, kind: 'draw', tile: null, end: 'right', n });
  if (!linePlays(s.line, s.hands[seat]).length) skip(s);
}

export function knock(s: State, seat: Seat) {
  check(s, seat);
  if (linePlays(s.line, s.hands[seat]).length) refuse('You have a domino that fits');
  if (s.yard.length) refuse('Draw a domino first');
  lack(s, seat);
  s.events.push({ seat, kind: 'pass', tile: null, end: 'right', n: 0 });
  skip(s);
}

function block(s: State) {
  const w = s.hands.map(weight);
  const low = Math.min(...w);
  const light = w.flatMap((x, i) => (x === low ? [i] : []));
  close(s, light.length === 1 ? light[0] : null, true);
}

function skip(s: State) {
  if (s.hands.some((h) => linePlays(s.line, h).length)) pass(s);
  else block(s);
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.over) refuse('Finish this round first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.round++;
  fresh(s, s.hands.length, s.over.winner, random);
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const top = Math.max(...s.scores);
  if (top < s.target && s.round + 1 < MOST_ROUNDS) return null;
  const w = s.scores.flatMap((x, i) => (x === top ? [i] : []));
  return { winners: w.length === 1 ? w : [] };
}

/** The line as it stood after the first `upto` events. */
export function replay(events: readonly Event[], upto: number) {
  let line = emptyLine();
  for (let i = 0; i < upto; i++) {
    const e = events[i];
    if (e.tile) line = layDomino(line, e.tile, e.end);
  }
  return line;
}

export function see({ hands, yard, drawn, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    tiles: seat === null ? [] : hands[seat],
    drawn: seat === t.turn ? drawn : [],
    left: hands.map((h) => h.length),
    yard: yard.length,
  };
}
