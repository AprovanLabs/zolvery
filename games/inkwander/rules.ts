import {
  type CrossCheck,
  drawLetters,
  flood,
  type LetterBalance,
  letterBag,
  type Random,
  type Result,
  tieredWords,
  withoutLetters,
} from 'zolvery';
import {
  type Course,
  DRAW,
  LONGEST,
  laidOn,
  MIX,
  MOST,
  makeBlots,
  PAUSE,
  PLAN,
  page,
  RATE,
  type Racer,
  SHORTEST,
  SIZE,
  SPARE,
  type State,
} from './page';
import list from './words.txt';

// `pnpm puzzles inkwander` builds the list.
export const words = tieredWords(list, SHORTEST, LONGEST - SHORTEST + 1);

const QUEUE = 4;
const CELLS = SIZE * SIZE;
const BOARD = /^[.a-z]*$/;

const mixFor = (n: number, copies: number): LetterBalance => ({
  fewest: Math.round(n * 0.36),
  most: Math.round(n * 0.45),
  copies,
});
const stocked = (bag: string, random: Random) =>
  bag.length < 20 ? bag + letterBag(MIX, random) : bag;

export function start(seats: number, course: Course, random: Random): State {
  const blots = makeBlots(course, random);
  let bag = letterBag(MIX, random);
  const p: Racer[] = [];
  for (let i = 0; i < seats; i++) {
    const d = drawLetters(stocked(bag, random), '', course.hand, mixFor(course.hand, 2));
    bag = d.bag;
    p.push({
      hand: d.rack,
      next: '',
      board: page.blank,
      got: 0,
      used: 0,
      n: 0,
      wait: 0,
      due: 0,
      mind: '',
      plan: '',
    });
  }
  const s: State = { t: 0, end: course.seconds * RATE, blots, bag, p, won: [] };
  for (const r of p) fill(s, r, random);
  return s;
}

/** Keeps a few letters waiting for one player, suited to those held. */
function fill(s: State, r: Racer, random: Random) {
  while (r.next.length < QUEUE) {
    const held = r.hand + r.next;
    const d = drawLetters(stocked(s.bag, random), held, 1, mixFor(held.length + 1, 3));
    s.bag = d.bag;
    r.next += d.rack[held.length];
  }
}

export interface Reading extends CrossCheck {
  /** Blots joined in the best group of good words. */
  got: number;
  /** Letters in that group. */
  used: number;
  /** Whether the page joins every blot in good words. */
  whole: boolean;
}

/** Reads a page. Only the group of good words that joins the most blots counts. */
export function read(board: string, blots: readonly number[]): Reading {
  const c = page.check(board, words);
  if (!c.problem) {
    const got = blots.filter((b) => board[b] !== '.').length;
    return { ...c, got, used: laidOn(board).length, whole: got === blots.length };
  }
  const good = new Set<number>();
  for (const w of c.words) if (!c.wrong.includes(w)) for (const i of w.cells) good.add(i);
  for (const w of c.wrong) for (const i of w.cells) good.delete(i);
  let got = 0;
  let used = 0;
  for (const i of good) {
    const part = [i, ...flood(page.grid, i, (j) => good.has(j))];
    for (const j of part) good.delete(j);
    const n = blots.filter((b) => part.includes(b)).length;
    if (n > got || (n === got && part.length > used)) {
      got = n;
      used = part.length;
    }
  }
  return { ...c, got, used, whole: false };
}

/** The letters a player hasn't laid. */
export const spare = (r: Pick<Racer, 'hand' | 'board'>) =>
  withoutLetters(r.hand, laidOn(r.board)) ?? '';

function lay(s: State, r: Racer, sent: string) {
  if (sent.length > CELLS) return;
  const board = sent.padEnd(CELLS, '.');
  if (board === r.board || !BOARD.test(board)) return;
  if (withoutLetters(r.hand, laidOn(board)) === null) return;
  r.board = board;
  const { got, used } = read(board, s.blots);
  r.got = got;
  r.used = used;
}

function act(s: State, r: Racer, what: string, random: Random) {
  if (what === DRAW) {
    if (r.hand.length >= MOST) return;
    r.hand += r.next[0];
  } else {
    if (what.length !== 1 || !spare(r).includes(what)) return;
    const i = r.hand.lastIndexOf(what);
    r.hand = r.hand.slice(0, i) + r.next[0] + r.hand.slice(i + 1);
    s.bag += what;
    r.wait = s.t + PAUSE * RATE;
  }
  r.next = r.next.slice(1);
  fill(s, r, random);
}

function remember(s: State, r: Racer, mind: string) {
  const k = mind.indexOf(':');
  const due = Number(mind.slice(0, k));
  if (k < 1 || mind.length > 24 || !Number.isInteger(due) || due <= s.t || due > s.t + 2000) return;
  r.due = due;
  r.mind = mind.slice(k + 1);
}

/** Whether a player has finished: every blot joined and at most `SPARE` letters unused. */
export const done = (s: State, r: Racer) =>
  r.got === s.blots.length && r.hand.length - r.used <= SPARE && r.used === laidOn(r.board).length;

export const over = (s: State) => s.won.length > 0 || s.t >= s.end;

export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (over(s)) return;
  for (let seat = 0; seat < s.p.length; seat++) {
    const r = s.p[seat];
    const input = inputs[seat];
    if (Array.isArray(input) && s.t >= r.wait) {
      const [board, n, what, mind] = input;
      if (typeof mind === 'string' && s.t >= r.due) {
        remember(s, r, mind);
        if (board === PLAN) {
          if (r.due > s.t && typeof what === 'string') r.plan = what.slice(0, 70);
          continue;
        }
      }
      if (board === PLAN) continue;
      if (typeof board === 'string') lay(s, r, board);
      if (done(s, r)) {
        s.won.push(seat);
        continue;
      }
      if (typeof n === 'number' && Number.isInteger(n) && n > r.n && n < 1e6) {
        r.n = n;
        if (typeof what === 'string') act(s, r, what, random);
      }
    }
  }
  s.t++;
}

const clock = (steps: number) => {
  const sec = Math.ceil(steps / RATE);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

export function outcome(s: State): Result | null {
  if (s.won.length)
    return {
      winners: s.won.length === s.p.length ? [] : s.won,
      label: `Joined every blot in ${clock(s.t)}`,
    };
  if (s.t < s.end) return null;
  const worth = s.p.map((r) => r.got * 100 + r.used);
  const top = Math.max(...worth);
  const ahead = worth.flatMap((w, i) => (w === top ? [i] : []));
  const got = Math.floor(top / 100);
  return {
    winners: ahead.length === s.p.length ? [] : ahead,
    label: got ? `Time's up at ${got} of ${s.blots.length} blots` : "Time's up",
  };
}
