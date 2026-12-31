// Rules and solver for Harbor Thief. A night is written in chess-style squares:
// `10@d4` the skiff was caught on d4 at hour 10, `b2@3` a theft from the barge
// on b2 at hour 3, `c6` a barge left alone, and `f1f2g2g1` a lantern's loop,
// starting where it was at hour 0 and going forward in time.
import { ALL_DIRS, grid, type Solutions, sharedSteps, solutions, turnBoard } from 'zolvery';

export const SIZE = 7;
export const g = grid(SIZE);
export const NEAR: readonly number[][] = g.cells.map((i) => g.neighbors(i));
/** The squares a lantern on each square lights: its own and the eight around it. */
export const GLOW: readonly number[][] = g.cells.map((i) => [i, ...g.neighbors(i, ALL_DIRS)]);
export const onEdge = (i: number) => NEAR[i].length < 4;
export const apart = (a: number, b: number) =>
  Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

export interface Theft {
  barge: number;
  hour: number;
}

export interface Night {
  /** The hour the skiff was caught. It entered at hour 0. */
  hours: number;
  caught: number;
  /** Every barge, robbed or not. */
  barges: number[];
  /** Latest first, in the order the player reaches them. */
  thefts: Theft[];
  /** Each lantern's loop. `loop[h % loop.length]` is where it was at hour `h`. */
  loops: number[][];
}

/** `steps` are the squares traced back from the capture, one hour earlier each. */
export interface Wake extends Night {
  steps: number[];
}

export const MOST_HOURS = 20;
export const MOST_LOOPS = 4;

export const lanternAt = (loop: readonly number[], hour: number) => loop[hour % loop.length];
export const lit = (loops: readonly number[][], i: number, hour: number) =>
  loops.some((l) => g.distance(lanternAt(l, hour), i) <= 1);
export const theftAt = (n: Night, hour: number) => n.thefts.find((t) => t.hour === hour);
/** The hour at the end of the wake drawn so far. */
export const hourOf = ({ hours, steps }: Wake) => hours - steps.length;
export const headOf = ({ caught, steps }: Wake) =>
  steps.length ? steps[steps.length - 1] : caught;
/** Where the wake puts the skiff at `hour`, or -1 when it doesn't reach that far back. */
export function skiffAt({ hours, caught, steps }: Wake, hour: number): number {
  const k = hours - hour;
  if (k === 0) return caught;
  return k > 0 && k <= steps.length ? steps[k - 1] : -1;
}
export const explained = (w: Wake, t: Theft) => {
  const i = skiffAt(w, t.hour);
  return i >= 0 && apart(i, t.barge) === 1;
};

const FORM = 'Write a night like "8@d4 b2@3 c6 f1f2g2g1"';

export function read(text: string): Night {
  const [first, ...rest] = text.trim().split(/\s+/);
  const end = /^(\d{1,2})@([a-g][1-7])$/.exec(first);
  if (!end) throw new Error(FORM);
  const hours = Number(end[1]);
  if (hours < 2 || hours > MOST_HOURS) {
    throw new Error(`The skiff is caught between hour 2 and hour ${MOST_HOURS}`);
  }
  const n: Night = { hours, caught: g.parse(end[2]), barges: [], thefts: [], loops: [] };
  const used = new Set<number>();
  for (const word of rest) {
    const barge = /^([a-g][1-7])(?:@(\d{1,2}))?$/.exec(word);
    if (barge) {
      const i = g.parse(barge[1]);
      if (used.has(i) || i === n.caught) throw new Error(`${barge[1]} is taken`);
      used.add(i);
      n.barges.push(i);
      if (barge[2] !== undefined) {
        const hour = Number(barge[2]);
        if (hour > hours) throw new Error(`No theft comes after hour ${hours}`);
        if (theftAt(n, hour)) throw new Error(`Hour ${hour} has two thefts`);
        n.thefts.push({ barge: i, hour });
      }
      continue;
    }
    if (!/^(?:[a-g][1-7]){2,}$/.test(word)) throw new Error(FORM);
    const loop = word.match(/../g)!.map((c) => g.parse(c));
    if (loop.length < 4) throw new Error('A lantern loop has at least four squares');
    loop.forEach((i, k) => {
      if (apart(i, loop[(k + 1) % loop.length]) !== 1) {
        throw new Error(`The loop ${word} must go one square at a time and close`);
      }
      if (used.has(i)) throw new Error(`${g.name(i)} is taken`);
      used.add(i);
    });
    n.loops.push(loop);
  }
  if (n.loops.length > MOST_LOOPS) throw new Error(`A night has at most ${MOST_LOOPS} lanterns`);
  n.thefts.sort((a, b) => b.hour - a.hour);
  n.barges.sort((a, b) => a - b);
  return n;
}

export function write(n: Night): string {
  const words = [`${n.hours}@${g.name(n.caught)}`];
  for (const t of [...n.thefts].sort((a, b) => b.hour - a.hour)) {
    words.push(`${g.name(t.barge)}@${t.hour}`);
  }
  for (const b of [...n.barges].sort((a, b) => a - b)) {
    if (!n.thefts.some((t) => t.barge === b)) words.push(g.name(b));
  }
  for (const l of n.loops) words.push(l.map(g.name).join(''));
  return words.join(' ');
}

/** The same night turned or mirrored in one of eight ways. */
export function turn(text: string, way: number): string {
  const n = read(text);
  const to: number[] = [];
  turnBoard(g.cells, SIZE, SIZE, way).forEach((from, i) => {
    to[from] = i;
  });
  return write({
    hours: n.hours,
    caught: to[n.caught],
    barges: n.barges.map((i) => to[i]),
    thefts: n.thefts.map((t) => ({ barge: to[t.barge], hour: t.hour })),
    loops: n.loops.map((l) => l.map((i) => to[i])),
  });
}

/** Why the skiff can't have been on `i` at `hour`, whatever came before or after. */
export function unfit(n: Night, i: number, hour: number): string {
  if (n.barges.includes(i)) return 'A barge is in the way';
  if (lit(n.loops, i, hour)) return 'The skiff was never in the light';
  const t = theftAt(n, hour);
  if (t && apart(i, t.barge) !== 1) return `At hour ${hour} the skiff was beside barge ${hour}`;
  if (hour === 0 && !onEdge(i)) return 'At hour 0 the skiff was on the edge';
  return '';
}

/** What is wrong with the last step drawn, or ''. */
export const fault = (w: Wake) => (w.steps.length ? unfit(w, headOf(w), hourOf(w)) : '');

/**
 * Why a step can't be drawn, or ''. A step into the light or past a theft may
 * be drawn, so the player sees what went wrong, but nothing follows it.
 */
export function problem(w: Wake, i: unknown): string {
  if (!g.isCell(i)) return 'There is no such square';
  if (hourOf(w) <= 0) return 'The wake already reaches hour 0';
  const wrong = fault(w);
  if (wrong) return wrong;
  if (apart(headOf(w), i) !== 1) return 'Draw to a square beside the skiff';
  if (i === w.caught || w.steps.includes(i)) return 'The skiff never crossed its own wake';
  if (w.barges.includes(i)) return 'A barge is in the way';
  return '';
}

/** The squares the skiff could have come from. */
export const options = (w: Wake) =>
  NEAR[headOf(w)].filter((i) => !problem(w, i) && !unfit(w, i, hourOf(w) - 1));

export function finished(w: Wake): boolean {
  if (w.steps.length !== w.hours) return false;
  const seen = new Set([w.caught]);
  let at = w.caught;
  for (let k = 0; k < w.steps.length; k++) {
    const i = w.steps[k];
    if (apart(at, i) !== 1 || seen.has(i) || unfit(w, i, w.hours - k - 1)) return false;
    seen.add(i);
    at = i;
  }
  return true;
}

/** Keeps the right steps and draws on to the next theft, or a few squares more. */
export function help({ hours, thefts, steps, solution }: Wake & { solution: number[] }) {
  const k = sharedSteps(steps, solution);
  let end = k;
  while (end < solution.length) {
    end++;
    const hour = hours - end;
    if (end - k >= 2 && (end - k >= 4 || thefts.some((t) => t.hour === hour))) break;
  }
  return solution.slice(0, end);
}

/**
 * For each hour, 1 on every square the skiff could have been on and still
 * have come from the edge. Ignores that a wake never crosses itself.
 */
export function reach(n: Night): number[][] {
  const free = g.fill(1);
  for (const b of n.barges) free[b] = 0;
  const out: number[][] = [];
  for (let h = 0; h <= n.hours; h++) {
    const row = free.slice();
    for (const l of n.loops) for (const i of GLOW[lanternAt(l, h)]) row[i] = 0;
    const t = theftAt(n, h);
    const before = out[h - 1];
    for (let i = 0; i < row.length; i++) {
      if (!row[i]) continue;
      if (t && apart(i, t.barge) !== 1) row[i] = 0;
      else if (h === 0) row[i] = onEdge(i) ? 1 : 0;
      else {
        const list = NEAR[i];
        let ok = 0;
        for (let k = 0; k < list.length; k++) ok |= before[list[k]];
        row[i] = ok;
      }
    }
    out.push(row);
  }
  return out;
}

/** Looks for wakes that fit the night, stopping after `limit` of them. */
export function search(
  n: Night,
  limit = 2,
  most = 3000,
  from: readonly number[] = [],
): Solutions<number[]> & { tried: number } {
  const can = reach(n);
  if (!can[n.hours][n.caught]) return { found: 0, list: [], cut: false, tried: 0 };
  const seen = g.fill(0);
  seen[n.caught] = 1;
  const path = from.slice();
  for (const i of path) seen[i] = 1;
  let tried = 0;
  const found = solutions<number[], number>(
    {
      choices() {
        tried++;
        const h = n.hours - path.length - 1;
        if (h < 0) return null;
        const list = NEAR[path.length ? path[path.length - 1] : n.caught];
        const row = can[h];
        const out: number[] = [];
        for (let k = 0; k < list.length; k++) if (row[list[k]] && !seen[list[k]]) out.push(list[k]);
        return out;
      },
      play(i) {
        seen[i] = 1;
        path.push(i);
      },
      undo(i) {
        seen[i] = 0;
        path.pop();
      },
      answer: () => path.slice(),
    },
    limit,
    most,
  );
  return { ...found, tried };
}
