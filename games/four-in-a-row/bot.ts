import { type Random, type Strength, search, WIN } from 'zolvery';
import { AXES, type Cells, EMPTY, G, landing } from './grid';

const COLS = 7;
const ORDER = [3, 2, 4, 1, 5, 0, 6];
const CENTER = [0, 1, 2, 4, 2, 1, 0];
const WEIGHT = [0, 1, 5, 24, 0];

// The windows of four cells that pass through each cell.
const THROUGH: number[][] = G.fill(() => []);
let WINDOWS = 0;
for (const i of G.cells)
  for (const d of AXES) {
    if (G.step(i, d, 3) < 0) continue;
    for (let k = 0; k < 4; k++) THROUGH[G.step(i, d, k)].push(WINDOWS);
    WINDOWS++;
  }

const DEPTH: Record<Strength, number> = { easy: 2, medium: 3, hard: 10 };

/** A board that keeps its evaluation current as tokens come and go. */
class Position {
  floor: number[] = [];
  counts = [new Array<number>(WINDOWS).fill(0), new Array<number>(WINDOWS).fill(0)];
  /** From seat 0's side. */
  value = 0;
  filled = 0;
  winner = -1;
  side: number;

  constructor(cells: Cells, side: number) {
    this.side = side;
    for (let i = 0; i < G.size; i++) if (cells[i] !== EMPTY) this.shift(i, cells[i], 1);
    for (let c = 0; c < COLS; c++) this.floor.push(landing(cells, c));
  }

  shift(i: number, seat: number, by: number) {
    const a = this.counts[0];
    const b = this.counts[1];
    const own = this.counts[seat];
    const list = THROUGH[i];
    let v = (seat === 0 ? by : -by) * CENTER[i % COLS];
    for (let k = 0; k < list.length; k++) {
      const w = list[k];
      v -= b[w] === 0 ? WEIGHT[a[w]] : a[w] === 0 ? -WEIGHT[b[w]] : 0;
      own[w] += by;
      v += b[w] === 0 ? WEIGHT[a[w]] : a[w] === 0 ? -WEIGHT[b[w]] : 0;
    }
    this.value += v;
    this.filled += by;
  }

  wins(i: number, seat: number) {
    const own = this.counts[seat];
    const list = THROUGH[i];
    for (let k = 0; k < list.length; k++) if (own[list[k]] === 3) return true;
    return false;
  }

  drop(c: number) {
    const i = this.floor[c];
    if (this.wins(i, this.side)) this.winner = this.side;
    this.shift(i, this.side, 1);
    this.floor[c] = i >= COLS ? i - COLS : -1;
    this.side = 1 - this.side;
    return this;
  }

  undo(c: number) {
    const i = this.floor[c] < 0 ? c : this.floor[c] + COLS;
    this.side = 1 - this.side;
    this.shift(i, this.side, -1);
    this.floor[c] = i;
    this.winner = -1;
  }

  open() {
    return ORDER.filter((c) => this.floor[c] >= 0);
  }

  /** Moves worth trying: a win, a forced block, or those that don't hand over a win. */
  sensible(): number[] {
    const me = this.side;
    const them = 1 - me;
    let forced = -1;
    let threats = 0;
    for (let c = 0; c < COLS; c++) {
      const i = this.floor[c];
      if (i < 0) continue;
      if (this.wins(i, me)) return [c];
      if (this.wins(i, them)) {
        forced = c;
        threats++;
      }
    }
    if (threats > 1) return [];
    if (forced >= 0) return [forced];
    const out: number[] = [];
    for (let k = 0; k < COLS; k++) {
      const c = ORDER[k];
      const i = this.floor[c];
      if (i >= 0 && !(i >= COLS && this.wins(i - COLS, them))) out.push(c);
    }
    return out;
  }

  /** 1 when the side to move wins at once, -1 when it can't stop a loss, else 0. */
  outlook() {
    const me = this.side;
    const them = 1 - me;
    let forced = -1;
    let threats = 0;
    let safe = false;
    for (let c = 0; c < COLS; c++) {
      const i = this.floor[c];
      if (i < 0) continue;
      if (this.wins(i, me)) return 1;
      if (this.wins(i, them)) {
        forced = i;
        threats++;
      } else if (!safe && !(i >= COLS && this.wins(i - COLS, them))) safe = true;
    }
    if (threats > 1) return -1;
    if (threats === 1) return forced >= COLS && this.wins(forced - COLS, them) ? -1 : 0;
    return safe ? 0 : -1;
  }
}

export function choose(cells: Cells, seat: number, strength: Strength, random: Random): number {
  const root = new Position(cells, seat);
  const open = root.open();
  const careful = strength !== 'easy';
  const moves = careful ? root.sensible() : open;
  if (!moves.length) return open[0];
  if (moves.length === 1) return moves[0];

  const start = root.filled;
  // Medium judges loosely. Hard varies only its opening.
  const spread = strength === 'medium' ? 14 : start < 8 ? 4 : 0;
  const jitter = ORDER.map(() => random.int(0, spread));
  const sign = seat === 0 ? 1 : -1;
  let opening = 0;

  const { move } = search<Position, number>(root, {
    moves: (p) => (p.filled === start ? moves : careful ? p.sensible() : p.open()),
    apply: (p, c) => {
      if (p.filled === start) opening = c;
      return p.drop(c);
    },
    undo: (p, c) => p.undo(c),
    over: (p) => p.winner >= 0 || p.filled === G.size,
    score: (p) => {
      if (p.winner >= 0) return p.winner === seat ? WIN : -WIN;
      if (p.filled === G.size) return 0;
      const o = careful ? p.outlook() : 0;
      if (o) return (p.side === seat ? o : -o) * WIN;
      return p.value * sign + jitter[opening];
    },
    nodes: 1400,
    depth: DEPTH[strength],
    strength,
    random,
  });
  return move!;
}
