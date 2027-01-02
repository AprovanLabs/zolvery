import {
  type CrossPlay,
  dealLetters,
  type LetterBalance,
  letterBag,
  type Random,
  type Result,
  refillRack,
  refuse,
  type Seat,
  scatter,
  swapLetters,
  tieredWords,
  withoutLetters,
} from 'zolvery';
import {
  CLOVERS,
  cloversIn,
  EACH,
  type Last,
  LONGEST,
  MIX,
  over,
  patch,
  pointsFor,
  RACK,
  SHORTEST,
  type View,
} from './patch';
import starters from './starters.txt';
import list from './words.txt';

// `pnpm puzzles cloverknot` builds both lists.
export const words = tieredWords(list, SHORTEST, LONGEST - SHORTEST + 1);
export const STARTERS = starters.trim().split(' ');

const BALANCE: LetterBalance = { fewest: 3, most: 4, copies: 2 };
const g = patch.grid;

export interface State extends Omit<View, 'rack'> {
  racks: string[];
  bag: string;
}

const freshBag = (random: Random) => letterBag(MIX, random);
/** Tops the bag up before it runs dry, so every turn has letters to draw. */
const stocked = (bag: string, random: Random) => (bag.length < 30 ? bag + freshBag(random) : bag);

export function start(seats: number, random: Random): State {
  const word = random.pick(STARTERS);
  const down = random.next() < 0.5;
  const from = down ? g.at(random.int(3, 4), 5) : g.at(random.int(5, 6), 3);
  const tiles = patch.span(from, word, down ? 'down' : 'across')!;
  const home = tiles.map(([i]) => i);
  const near = (i: number) => Math.min(...home.map((h) => g.distance(h, i)));
  const open = patch.cells.filter((i) => !home.includes(i));
  // A few clovers grow within easy reach and the rest farther out.
  const close = scatter(random, 4, {
    from: open,
    gap: 3,
    apart: g.distance,
    fits: (i) => near(i) >= 2 && near(i) <= 3,
  });
  const far = scatter(random, CLOVERS - close.length, {
    from: open,
    gap: 2,
    apart: g.distance,
    taken: close,
    fits: (i) => near(i) >= 3 && near(i) <= 6,
  });
  const { racks, bag } = dealLetters(freshBag(random), seats, RACK, BALANCE);
  return {
    board: patch.lay(patch.blank, tiles),
    clovers: [...close, ...far].sort((a, b) => a - b),
    racks,
    bag,
    scores: racks.map(() => 0),
    picked: racks.map(() => 0),
    each: EACH[seats] ?? EACH[4],
    turns: 0,
    last: null,
  };
}

export function view(s: State, seat: Seat | null): View {
  const { racks, bag: _, ...rest } = s;
  return { ...rest, rack: seat === null ? '' : racks[seat] };
}

/** Judges tiles a player wants to lay. */
export const judge = (s: Pick<View, 'board' | 'rack'>, tiles: unknown): CrossPlay =>
  patch.play(s.board, tiles, words, { rack: s.rack });

function finish(s: State, last: Last, rack: string, bag: string) {
  s.racks[last.seat] = rack;
  s.bag = bag;
  s.last = last;
  s.turns++;
}

export function lay(s: State, seat: Seat, tiles: unknown, random: Random) {
  if (over(s)) refuse('The game is over');
  const p = judge({ board: s.board, rack: s.racks[seat] }, tiles);
  if (p.problem) refuse(p.problem);
  const points = pointsFor(p, s.clovers);
  const clovers = cloversIn(p, s.clovers);
  const kept = withoutLetters(s.racks[seat], p.tiles.map(([, l]) => l).join(''))!;
  const d = refillRack(stocked(s.bag, random), kept, RACK, BALANCE);
  s.board = p.board;
  s.scores[seat] += points;
  s.picked[seat] += clovers;
  finish(
    s,
    {
      seat,
      word: p.words[0].word,
      made: p.words.length,
      cells: p.tiles.map(([i]) => i),
      points,
      clovers,
    },
    d.rack,
    d.bag,
  );
}

/** Trades letters for new ones in place of a turn. */
export function swap(s: State, seat: Seat, letters: unknown, random: Random) {
  if (over(s)) refuse('The game is over');
  if (typeof letters !== 'string' || !letters || letters.length > RACK)
    refuse('Choose letters to swap');
  const d = swapLetters(stocked(s.bag, random), s.racks[seat], letters, random, {
    balance: BALANCE,
  });
  if (!d) refuse("You don't have those letters");
  finish(s, { seat, word: '', made: 0, cells: [], points: 0, clovers: 0 }, d.rack, d.bag);
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const top = Math.max(...s.scores);
  let winners = s.scores.flatMap((n, i) => (n === top ? [i] : []));
  if (winners.length > 1) {
    const most = Math.max(...winners.map((i) => s.picked[i]));
    const ahead = winners.filter((i) => s.picked[i] === most);
    if (ahead.length === 1) return { winners: ahead, label: `Won on clovers at ${top} points` };
    winners = ahead;
    return { winners: winners.length === s.scores.length ? [] : winners, label: `Tied at ${top}` };
  }
  return { winners, label: `${top} points` };
}
