// Rules and solver for Maze Solitaire. A deal is rows of cards split by `/`,
// with `--` for a gap, then `=` and one solution, two characters per move:
// `AS3H--.../...=ab...`.
import {
  cardName,
  isCard,
  type PlayingCard,
  type Random,
  type Rank,
  rankLabel,
  rejoin,
  replaySteps,
  SUITS,
  type Suit,
  storedAnswers,
  suitOf,
  suitSymbol,
} from 'zolvery';

export interface Deal {
  cols: number;
  /** How many ranks each suit has, counting from the ace. */
  ranks: number;
  suits: Suit[];
  /** Cards as `suit * ranks + rank`, ace at 0, and -1 for a gap. */
  cells: number[];
}

/** A move: `from * 64 + to`. */
export type Step = number;

export const ORDER: readonly Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9'];
/** Enough moves for any amount of wandering. */
export const MOST = 400;

export const step = (from: number, to: number): Step => from * 64 + to;
export const fromOf = (m: Step) => m >> 6;
export const toOf = (m: Step) => m & 63;
export const leftOf = (b: readonly number[], i: number) => (i + b.length - 1) % b.length;
export const rightOf = (b: readonly number[], i: number) => (i + 1) % b.length;

export const cardOf = (d: Deal, c: number): PlayingCard =>
  `${ORDER[c % d.ranks]}${d.suits[Math.floor(c / d.ranks)]}`;
export const total = (d: Deal) => d.ranks * d.suits.length;

/** Whether `b` may follow `a` in a finished deal. */
export const follows = (ranks: number, a: number, b: number) =>
  a % ranks === ranks - 1 ? b % ranks === 0 : b === a + 1;

export function fits(ranks: number, b: readonly number[], c: number, gap: number): boolean {
  const l = b[leftOf(b, gap)];
  const r = b[rightOf(b, gap)];
  if (r >= 0 && r % ranks === 0) return false;
  return (l >= 0 && follows(ranks, l, c)) || (r >= 0 && c === r - 1);
}

/** Every move open. */
export function moves(d: Deal, b: readonly number[]): Step[] {
  const { ranks } = d;
  const at: number[] = [];
  for (let i = 0; i < b.length; i++) if (b[i] >= 0) at[b[i]] = i;
  const out: Step[] = [];
  for (let g = 0; g < b.length; g++) {
    if (b[g] >= 0) continue;
    const l = b[leftOf(b, g)];
    const r = b[rightOf(b, g)];
    if (r >= 0 && r % ranks === 0) continue;
    let next = -1;
    if (l >= 0) {
      if (l % ranks === ranks - 1) {
        for (let s = 0; s < d.suits.length; s++) out.push(step(at[s * ranks], g));
      } else {
        next = l + 1;
        out.push(step(at[next], g));
      }
    }
    if (r >= 0 && r - 1 !== next && !(l >= 0 && l % ranks === ranks - 1 && r % ranks === 1))
      out.push(step(at[r - 1], g));
  }
  return out;
}

export function apply(b: readonly number[], m: Step): number[] {
  const out = b.slice();
  out[toOf(m)] = out[fromOf(m)];
  out[fromOf(m)] = -1;
  return out;
}

/** How many cards follow the one before them, gaps skipped. */
export function links(d: Deal, b: readonly number[]): number {
  let n = 0;
  let prev = -1;
  for (const c of b) {
    if (c < 0) continue;
    if (prev >= 0 && follows(d.ranks, prev, c)) n++;
    prev = c;
  }
  return n;
}

export const won = (d: Deal, b: readonly number[]) => links(d, b) === total(d) - 1;

/** For each cell, whether the card there is followed in order by the next card. */
export function joined(d: Deal, b: readonly number[]): boolean[] {
  const out = b.map(() => false);
  let prev = -1;
  for (let i = 0; i < b.length; i++) {
    if (b[i] < 0) continue;
    if (prev >= 0 && follows(d.ranks, b[prev], b[i])) out[prev] = true;
    prev = i;
  }
  return out;
}

/** What a gap takes: `any` ace, and up to two particular cards. */
export function takes(d: Deal, b: readonly number[], gap: number) {
  const { ranks } = d;
  const l = b[leftOf(b, gap)];
  const r = b[rightOf(b, gap)];
  const cards: number[] = [];
  if (r >= 0 && r % ranks === 0) return { any: false, cards, blocked: true };
  const any = l >= 0 && l % ranks === ranks - 1;
  if (l >= 0 && !any) cards.push(l + 1);
  if (r >= 0 && cards[0] !== r - 1) cards.push(r - 1);
  return { any, cards, blocked: false };
}

export const short = (d: Deal, c: number) => {
  const card = cardOf(d, c);
  return rankLabel(card) + suitSymbol(suitOf(card));
};

/** What a gap takes, in a few words. */
export function wants(d: Deal, b: readonly number[], gap: number, name = short): string {
  const { any, cards, blocked } = takes(d, b, gap);
  if (blocked) return 'Nothing goes in front of an ace';
  const list = [...(any ? ['any ace'] : []), ...cards.map((c) => `the ${name(d, c)}`)];
  return list.length
    ? `This gap takes ${list.join(' or ')}`
    : 'A gap between two gaps takes nothing yet';
}

export function why(d: Deal, b: readonly number[], from: number, to: number): string {
  if (b[from] < 0) return 'Pick a card to move';
  if (b[to] >= 0) return 'Move it into a gap';
  return fits(d.ranks, b, b[from], to) ? '' : wants(d, b, to);
}

const keyOf = (b: readonly number[]) => String.fromCharCode(...b.map((c) => c + 66));

interface Line {
  b: number[];
  back: Line | null;
  m: Step;
  score: number;
}

function rate(d: Deal, b: readonly number[]): number {
  const { ranks } = d;
  let prev = -1;
  let score = 0;
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c < 0) {
      const l = b[leftOf(b, i)];
      const r = b[rightOf(b, i)];
      if (r >= 0 && r % ranks === 0) score -= 3;
      else if (l >= 0 && r === l + 2 && l % ranks < ranks - 2) score += 4;
      else if (l < 0 || r < 0) score -= 2;
      continue;
    }
    if (prev < 0) {
      if (c % ranks === 0) score += 6;
    } else if (follows(ranks, prev, c)) {
      n++;
      score += 10;
    }
    prev = c;
  }
  if (n === total(d) - 1) return Infinity;
  return prev % ranks === ranks - 1 ? score + 6 : score;
}

/**
 * Looks for a solution by following the `width` most promising lines at once.
 * `nodes` bounds the positions tried. `noise` with `random` makes it careless.
 */
export function search(
  d: Deal,
  from: readonly number[] = d.cells,
  { width = 40, nodes = 8000, noise = 0, random }: Search = {},
): Step[] | null {
  let beam: Line[] = [{ b: from.slice(), back: null, m: 0, score: 0 }];
  const seen = new Set([keyOf(from)]);
  for (let depth = 0; depth < 120 && beam.length && seen.size < nodes; depth++) {
    const next: Line[] = [];
    for (const line of beam)
      for (const m of moves(d, line.b)) {
        const b = apply(line.b, m);
        const k = keyOf(b);
        if (seen.has(k)) continue;
        seen.add(k);
        const score = rate(d, b);
        if (score === Infinity) {
          const way = [m];
          for (let x: Line | null = line; x?.back; x = x.back) way.push(x.m);
          return way.reverse();
        }
        next.push({ b, back: line, m, score: random ? score + random.next() * noise : score });
      }
    next.sort((x, y) => y.score - x.score);
    beam = next.slice(0, width);
  }
  return null;
}

export interface Search {
  width?: number;
  nodes?: number;
  noise?: number;
  random?: Random;
}

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export const spell = (d: Deal) =>
  d.cells
    .map((c, i) => (i && i % d.cols === 0 ? '/' : '') + (c < 0 ? '--' : cardOf(d, c)))
    .join('');
export const spellWay = (way: readonly Step[]) =>
  way.map((m) => ABC[fromOf(m)] + ABC[toOf(m)]).join('');

const BAD = 'A deal is rows of cards split by /, with -- for gaps, like 3S--2HAH/2S--AS3H';

export function read(text: string): Deal {
  const rows = text.toUpperCase().split('/');
  const cols = rows[0].length / 2;
  if (cols < 2 || cols > 9 || rows.some((r) => r.length !== cols * 2)) throw new Error(BAD);
  if (cols * rows.length > 48) throw new Error('A deal holds at most 48 places');
  const all = rows.join('').match(/../g)!;
  const cards = all.filter((c) => c !== '--');
  if (!cards.every(isCard)) throw new Error(BAD);
  const suits = SUITS.filter((s) => cards.some((c) => c[1] === s));
  const ranks = cards.length / suits.length;
  if (suits.length < 2 || !Number.isInteger(ranks) || ranks < 3 || ranks > ORDER.length)
    throw new Error('Use two to four suits, each from the ace up to the same rank (3 to 9)');
  const cells = all.map((c) => {
    if (c === '--') return -1;
    const r = ORDER.indexOf(c[0] as Rank);
    if (r < 0 || r >= ranks) throw new Error('Each suit needs every rank from the ace up, once');
    return suits.indexOf(c[1] as Suit) * ranks + r;
  });
  if (new Set(cards).size !== cards.length)
    throw new Error('Each suit needs every rank from the ace up, once');
  const gaps = all.length - cards.length;
  if (gaps < 1 || gaps > 8) throw new Error('A deal needs one to eight gaps');
  const d = { cols, ranks, suits, cells };
  if (won(d, cells)) throw new Error('This deal is already solved');
  return d;
}

export function readWay(text: string): Step[] {
  const out: Step[] = [];
  for (let k = 0; k < text.length; k += 2) {
    const a = ABC.indexOf(text[k]);
    const b = ABC.indexOf(text[k + 1] ?? '?');
    if (a < 0 || b < 0) throw new Error("The answer after = doesn't solve this");
    out.push(step(a, b));
  }
  return out;
}

const valid = (d: Deal, b: readonly number[], m: unknown): m is Step =>
  Number.isInteger(m) &&
  (m as number) >= 0 &&
  fromOf(m as number) < b.length &&
  toOf(m as number) < b.length &&
  b[fromOf(m as number)] >= 0 &&
  b[toOf(m as number)] < 0 &&
  fits(d.ranks, b, b[fromOf(m as number)], toOf(m as number));

/** Every position along the steps, up to the first that can't be taken. */
export const replay = replaySteps<Deal, Step, number[]>(
  spell,
  (d) => d.cells,
  (b, m, d) => (valid(d, b, m) ? apply(b, m) : null),
);

export const after = (d: Deal, steps: readonly Step[]) => {
  const all = replay(d, steps);
  return all[all.length - 1];
};

type Played = Deal & { steps: Step[] };

export function problem(s: Played, m: Step): string {
  if (s.steps.length >= MOST) return 'That is a lot of moves. Undo some or start over';
  if (!Number.isInteger(m) || m < 0 || fromOf(m) >= s.cells.length || toOf(m) >= s.cells.length)
    return 'Pick a card to move';
  return why(s, after(s, s.steps), fromOf(m), toOf(m));
}

export const done = (s: Played) => won(s, after(s, s.steps));

export const answers = (bank: string) =>
  storedAnswers<Deal, Step>(bank, {
    read,
    write: spell,
    answer: readWay,
    solves: (d, way) => {
      const all = replay(d, way);
      return way.length <= MOST && all.length === way.length + 1 && won(d, all[way.length]);
    },
    search: (d) => search(d, d.cells, { width: 16, nodes: 1500 }),
  });

/** Goes on from where the player is when a way is near, else back to the stored one. */
export function help(s: Played & { solution: Step[] }): Step[] {
  const back = () => rejoin(s, (steps) => replay(s, steps), keyOf);
  const on = new Set(replay(s, s.solution).map(keyOf));
  const here = after(s, s.steps);
  if (!on.has(keyOf(here)) && s.steps.length < MOST) {
    const way = search(s, here, { width: 8, nodes: 500 });
    if (way) return [...s.steps, way[0]];
  }
  const out = back();
  return out.length > MOST ? s.solution.slice(0, 1) : out;
}

export const nameOf = (d: Deal, c: number) => cardName(cardOf(d, c));
