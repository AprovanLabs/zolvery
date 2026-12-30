// Dominoes as two-digit strings, such as '36', and the line they are laid in.
import type { Random } from '../api';

type Pip = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
/** Two digits: `'36'` has three pips on one half and six on the other. Sets list the lower half first. */
export type Domino = `${Pip}${Pip}`;

/** Checks a value from a player. */
export const isDomino = (value: unknown): value is Domino =>
  typeof value === 'string' && /^[0-9]{2}$/.test(value);

/** The pips on each half, in the order written. */
export const dominoHalves = (d: Domino): [number, number] => [
  d.charCodeAt(0) - 48,
  d.charCodeAt(1) - 48,
];
/** The pips on both halves together. */
export const dominoPips = (d: Domino) => d.charCodeAt(0) + d.charCodeAt(1) - 96;
export const isDouble = (d: Domino) => d[0] === d[1];
export const hasPips = (d: Domino, n: number) => d.includes(String(n));
/** The half left open when `d` is laid against `n`. */
export const otherHalf = (d: Domino, n: number) => {
  const [a, b] = dominoHalves(d);
  return a === n ? b : a;
};
/** `'3 and 6'`, `'Double 5'` */
export const dominoName = (d: Domino) => (isDouble(d) ? `Double ${d[0]}` : `${d[0]} and ${d[1]}`);

/** Every domino up to double `most`, 28 for the usual double six. Pass `random` to shuffle them. */
export function dominoSet(random?: Random, most = 6): Domino[] {
  const out: Domino[] = [];
  for (let a = 0; a <= most; a++) for (let b = a; b <= most; b++) out.push(`${a}${b}` as Domino);
  return random ? random.shuffle(out) : out;
}

/** A copy with the heaviest dominoes first. */
export const sortDominoes = (hand: readonly Domino[]) =>
  hand.slice().sort((a, b) => dominoPips(b) - dominoPips(a) || (a < b ? 1 : -1));

/** The same domino as a set writes it, lower half first. */
export const dominoId = (d: Domino) => (d[0] > d[1] ? (`${d[1]}${d[0]}` as Domino) : d);

/** A straight line of dominoes, each written in the order it lies. */
export interface DominoLine {
  tiles: Domino[];
  /** Where the first domino laid sits in `tiles`. */
  start: number;
}

export type DominoEnd = 'left' | 'right';

export interface DominoPlay {
  tile: Domino;
  end: DominoEnd;
}

export const emptyLine = (): DominoLine => ({ tiles: [], start: 0 });

/** The open number at each end, or null for an empty line. */
export function lineEnds(line: DominoLine): [number, number] | null {
  const t = line.tiles;
  return t.length ? [dominoHalves(t[0])[0], dominoHalves(t[t.length - 1])[1]] : null;
}

/** The ends `d` fits. An empty line takes any domino on the right. */
export function endsFor(line: DominoLine, d: Domino): DominoEnd[] {
  const ends = lineEnds(line);
  if (!ends) return ['right'];
  const out: DominoEnd[] = [];
  if (hasPips(d, ends[0])) out.push('left');
  if (hasPips(d, ends[1])) out.push('right');
  return out;
}

/** Every way to lay a domino from `hand`. */
export const linePlays = (line: DominoLine, hand: readonly Domino[]): DominoPlay[] =>
  hand.flatMap((tile) => endsFor(line, tile).map((end) => ({ tile, end })));

/** The line with `d` laid on `end`. `d` must fit there. */
export function layDomino(line: DominoLine, d: Domino, end: DominoEnd): DominoLine {
  const ends = lineEnds(line);
  if (!ends) return { tiles: [d], start: 0 };
  const [a, b] = dominoHalves(d);
  if (end === 'left')
    return {
      tiles: [(b === ends[0] ? d : `${b}${a}`) as Domino, ...line.tiles],
      start: line.start + 1,
    };
  return { tiles: [...line.tiles, (a === ends[1] ? d : `${b}${a}`) as Domino], start: line.start };
}
