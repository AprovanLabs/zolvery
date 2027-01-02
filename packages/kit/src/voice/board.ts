// Reads spoken commands on large boards: squares such as "e4", numbered
// places, moves in a direction, and stretches of cells.
import {
  boardSize,
  CLEAR,
  cellDrawn,
  cellName,
  cellOfSquare,
  drawnAt,
  type MiniBoardCommand,
  type MiniBoardCue,
  type MiniBoardPaint,
  type MiniBoardPiece,
  type MiniBoardTool,
  type MiniBoardTravel,
  noStart,
  pointOf,
  reachOf,
} from '../mini/areas/board-play';
import { isBare, letterAt } from './board-letters';
import { numberAt, ordinalOf, plainWords, SOUNDS } from './words';

export {
  type BoardDone,
  type BoardOutcome,
  boardMove,
  boardSize,
  cantSet,
  cellDrawn,
  cellName,
  drawnAt,
  guessAt,
  isLettered,
  keyName,
  type MiniBoardCommand,
  type MiniBoardCue,
  type MiniBoardPaint,
  type MiniBoardPiece,
  type MiniBoardPlace,
  type MiniBoardTravel,
  type MiniCipherPlay,
  pieceName,
  pointOf,
  reachOf,
  travelFacts,
  wordName,
} from '../mini/areas/board-play';
export * from './board-cipher';
export * from './board-letters';

const set = (t: string) => new Set(t.trim().split(/\s+/));
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** What a command on a board asks for. */
export type BoardReading =
  /** One command, or several to choose among. */
  | { do: MiniBoardCommand[]; doubt?: true }
  /** A piece chosen, waiting for where it goes. */
  | { from: number }
  /** A row or column chosen, waiting for the stretch along it. */
  | { line: BoardLine }
  | { no: string };

export interface BoardLine {
  axis: 'row' | 'col';
  n: number;
  value?: number;
}

/** Words of a command, with dashes between numbers read as "to". */
function boardWords(heard: string): string[] {
  return plainWords(
    heard
      .toLowerCase()
      .replace(/(\d)\s*[-–—]\s*(\d)/g, '$1 to $2')
      .replace(/\b([a-z]\d{1,2})\s*[-–—>→]+\s*([a-z]\d{1,2})\b/g, '$1 to $2')
      .replace(/->|→|=>/g, ' to ')
      .replace(/\br(\d{1,2})\s*c(\d{1,2})\b/g, 'row $1 column $2'),
  )
    .split(' ')
    .filter(Boolean);
}

const ROW = set('row roe rho rowe roh rose rows');
const COL = set('column col collumn collum colin colon columns cols collins calm');
const axisOf = (w: string | undefined): 'row' | 'col' | null =>
  w === undefined ? null : ROW.has(w) ? 'row' : COL.has(w) ? 'col' : null;

type Num = { n: number; end: number };
const sound = (w: readonly string[], i: number): Num | null => {
  const s = Object.hasOwn(SOUNDS, w[i] ?? '') ? SOUNDS[w[i]] : undefined;
  return s && s !== '0' ? { n: Number(s), end: i + 1 } : null;
};
const numAt = (w: readonly string[], i: number, loose = false) =>
  numberAt(w, i) ?? (loose ? sound(w, i) : null);

/** A square such as "e4", "e 4", or "echo four". */
function squareAt(b: MiniBoardCue, w: readonly string[], i: number, loose: boolean) {
  const m = /^([a-z])(\d{1,2})$/.exec(w[i] ?? '');
  if (m) return { cell: cellOfSquare(b, m[1].charCodeAt(0) - 96, +m[2]), end: i + 1, text: w[i] };
  const l = letterAt(w, i);
  if (!l) return null;
  // Everyday words such as "be" or "a" count only where squares are expected.
  if (!loose && !l.sure && (!isBare(w[i]) || w[i] === 'a' || w[i] === 'i')) return null;
  if (!l.sure && !isBare(w[i]) && !numberAt(w, l.end)) return null;
  const n = numAt(w, l.end, isBare(w[i]) && w[i] !== 'a' && w[i] !== 'i');
  if (!n) return null;
  const cell = cellOfSquare(b, l.letter.charCodeAt(0) - 96, n.n);
  if (cell < 0 && !isBare(w[i])) return null;
  return { cell, end: n.end, text: `${l.letter}${n.n}` };
}

function axisAt(w: readonly string[], i: number) {
  const a = axisOf(w[i]);
  if (a) {
    const j = w[i + 1] === 'number' ? i + 2 : i + 1;
    const n = numAt(w, j, true);
    return n ? { axis: a, n: n.n, end: n.end } : null;
  }
  const nth = ordinalOf(w[i]);
  const b = axisOf(w[i + 1]);
  return nth !== null && b ? { axis: b, n: nth, end: i + 2 } : null;
}

/** One cell named at word `i`. `cell` is -1 off the board. */
function cellAt(b: MiniBoardCue, w: readonly string[], i: number) {
  if (b.names === 'numbers') {
    const n = numberAt(w, i);
    if (!n) return null;
    return { cell: b.numbered?.[n.n - 1] ?? -1, end: n.end, text: `${n.n}` };
  }
  const a = axisAt(w, i);
  if (a) {
    let j = a.end;
    if (['and', 'of', 'in', 'at'].includes(w[j])) j++;
    if (w[j] === 'the') j++;
    const c = axisAt(w, j);
    if (c && c.axis !== a.axis) {
      const [r, k] = a.axis === 'row' ? [a.n, c.n] : [c.n, a.n];
      return { cell: cellDrawn(b, r - 1, k - 1), end: c.end, text: `row ${r}, column ${k}` };
    }
    return null;
  }
  return squareAt(b, w, i, b.names === 'squares');
}

/** The longest of some phrases that starts at word `i`. */
function phraseAt<T>(w: readonly string[], i: number, list: [string[], T][]) {
  let best: { len: number; hits: T[] } | null = null;
  for (const [p, v] of list) {
    if (best && p.length < best.len) continue;
    if (!p.every((x, k) => w[i + k] === x)) continue;
    if (best && p.length === best.len) best.hits.push(v);
    else best = { len: p.length, hits: [v] };
  }
  return best;
}

const FILLER = set(`i i'll ill i'm im i'd id we let's lets let me gonna going want wanna would like
will can could you um uh er hmm oh well so ok okay alright please just maybe think guess
it's its is that this the a an my own one then now and also some of with by for
on at in into onto to from toward towards over up there here it
cell square squares space spot position location tile box place number piece`);
const VERBS = set(`move moves moving go goes send put place play slide shift push pull step walk
run advance take bring carry drag drop transfer choose pick select grab use travel head
relocate get have make should`);
const PICKS = set('choose pick select grab');
const TOWARD = set('to into onto toward towards');

const DIRS: Record<string, [number, number]> = {
  up: [0, -1],
  upward: [0, -1],
  upwards: [0, -1],
  forward: [0, -1],
  forwards: [0, -1],
  ahead: [0, -1],
  north: [0, -1],
  down: [0, 1],
  downward: [0, 1],
  downwards: [0, 1],
  back: [0, 1],
  backward: [0, 1],
  backwards: [0, 1],
  south: [0, 1],
  left: [-1, 0],
  west: [-1, 0],
  right: [1, 0],
  east: [1, 0],
  northeast: [1, -1],
  northwest: [-1, -1],
  southeast: [1, 1],
  southwest: [-1, 1],
};
const dirOf = (w: string | undefined) => (w && Object.hasOwn(DIRS, w) ? DIRS[w] : null);
const UNITS = set(
  'square squares space spaces step steps cell cells spot spots tile tiles move moves time times',
);

type Way = { dx: number; dy: number; n: number | null; far: boolean; end: number };

/** A direction and distance, such as "up 3", "three squares left", or "up and right". */
function wayAt(w: readonly string[], i: number): Way | null {
  let j = i;
  let n: number | null = null;
  let far = false;
  const count = () => {
    if (w[j] === 'all' && w[j + 1] === 'the' && w[j + 2] === 'way') {
      far = true;
      j += 3;
      return;
    }
    const k = w[j] === 'by' ? j + 1 : j;
    const got = numberAt(w, k);
    if (!got) return;
    n = got.n;
    j = got.end;
    if (UNITS.has(w[j])) j++;
  };
  count();
  if (n !== null || far) {
    if (w[j] === 'to' && w[j + 1] === 'the') j += 2;
    else if (w[j] === 'to' && dirOf(w[j + 1])) j++;
  }
  const d = dirOf(w[j]);
  if (!d) return null;
  let [dx, dy] = d;
  j++;
  const k = w[j] === 'and' ? j + 1 : j;
  const e = dirOf(w[k]);
  if (e && ((dx === 0 && e[1] === 0) || (dy === 0 && e[0] === 0))) {
    dx += e[0];
    dy += e[1];
    j = k + 1;
  }
  if (n === null && !far) count();
  if (w[j] === 'to' && w[j + 1] === 'the' && ['edge', 'end', 'wall'].includes(w[j + 2])) {
    far = true;
    j += 3;
  }
  return { dx, dy, n, far, end: j };
}

/** Where going `way` from `from` ends: one cell, several, or none. */
function along(b: MiniBoardCue, p: MiniBoardTravel, piece: MiniBoardPiece, way: Way): number[] {
  const reach = reachOf(p, piece);
  const { dx, dy, n, far } = way;
  if (!b.at) {
    const [r, c] = drawnAt(b, piece.at);
    if (n !== null) {
      const t = cellDrawn(b, r + dy * n, c + dx * n);
      return reach.includes(t) ? [t] : [];
    }
    const line: number[] = [];
    for (let k = 1; ; k++) {
      const t = cellDrawn(b, r + dy * k, c + dx * k);
      if (t < 0) break;
      if (reach.includes(t)) line.push(t);
    }
    if (!line.length) return [];
    if (far) return [line[line.length - 1]];
    // Where any cell is open, a bare direction is one step.
    if (!piece.to) return line[0] === cellDrawn(b, r + dy, c + dx) ? [line[0]] : [];
    return line;
  }
  const [x0, y0] = pointOf(b, piece.at);
  const len = Math.hypot(dx, dy);
  const found = reach
    .map((t) => {
      const [x, y] = pointOf(b, t);
      const d = Math.hypot(x - x0, y - y0);
      return { t, d, fit: ((x - x0) * dx + (y - y0) * dy) / (d * len) };
    })
    .filter((f) => f.fit > 0.8)
    .sort((a, z) => a.d - z.d || a.t - z.t);
  if (!found.length) return [];
  if (far) return [found[found.length - 1].t];
  if (n !== null) {
    const hit = found.filter((f) => Math.abs(f.d - n) < 0.5);
    return hit.map((f) => f.t);
  }
  return found.filter((f) => f.d < found[0].d + 0.3).map((f) => f.t);
}

type Ref = { cells: number[]; named: boolean; before: string; pieces?: MiniBoardPiece[] };

interface Scan {
  refs: Ref[];
  way: Way | null;
  verbs: string[];
  stay: boolean;
}

const STAY = set('stop halt stay hold freeze');

function scan(b: MiniBoardCue, p: MiniBoardTravel, w: string[]): Scan | null {
  const own = new Set([
    ...(p.words ?? []),
    ...(p.verb ?? '').toLowerCase().split(' '),
    p.noun,
    p.carry,
  ]);
  const names: [string[], MiniBoardPiece][] = [];
  for (const x of p.pieces)
    for (const n of [x.name, ...(x.aliases ?? [])])
      if (n) names.push([plainWords(n).split(' '), x]);
  const spots: [string[], number][] = (b.spots ?? []).flatMap((s) =>
    s.names.map((n): [string[], number] => [plainWords(n).split(' '), s.at]),
  );
  const out: Scan = { refs: [], way: null, verbs: [], stay: false };
  let before = '';
  for (let i = 0; i < w.length; ) {
    const x = w[i];
    // "3 squares up" on a numbered board is a distance.
    const lead = b.names === 'numbers' ? numberAt(w, i) : null;
    if (lead && !out.way && (UNITS.has(w[lead.end]) || (out.refs.length && dirOf(w[lead.end])))) {
      const way = wayAt(w, i);
      if (way) {
        out.way = way;
        i = way.end;
        continue;
      }
    }
    const c = cellAt(b, w, i);
    if (c) {
      if (c.cell < 0) {
        out.refs.push({ cells: [], named: false, before: c.text });
        return out;
      }
      out.refs.push({ cells: [c.cell], named: false, before });
      before = '';
      i = c.end;
      continue;
    }
    const spot = phraseAt(w, i, spots);
    if (spot) {
      out.refs.push({ cells: spot.hits, named: true, before });
      before = '';
      i += spot.len;
      continue;
    }
    const who = phraseAt(w, i, names);
    if (who) {
      out.refs.push({ cells: who.hits.map((q) => q.at), named: true, before, pieces: who.hits });
      before = '';
      i += who.len;
      continue;
    }
    const way = out.way ? null : wayAt(w, i);
    if (way) {
      out.way = way;
      i = way.end;
      continue;
    }
    if (STAY.has(x) && p.pieces.some((q) => q.stay !== undefined)) out.stay = true;
    else if (VERBS.has(x)) out.verbs.push(x);
    else if (x === 'from' || TOWARD.has(x)) before = x === 'from' ? 'from' : 'to';
    else if (!FILLER.has(x) && !own.has(x)) return null;
    if (own.has(x) && !VERBS.has(x) && !FILLER.has(x)) out.verbs.push(x);
    i++;
  }
  return out;
}

const goes = (list: [number, number][], most = 3): BoardReading | null =>
  list.length && list.length <= most ? { do: list.map((go) => ({ go })) } : null;

/** Reads a move from one cell to another. `from` is a piece chosen before. */
export function readTravel(
  b: MiniBoardCue,
  p: MiniBoardTravel,
  heard: string,
  from?: number,
): BoardReading | null {
  const w = boardWords(heard);
  const s = scan(b, p, w);
  if (!s) return null;
  const off = s.refs.find((r) => !r.cells.length);
  if (off)
    return {
      no:
        b.names === 'numbers'
          ? `There's no ${off.before} on the board`
          : `${cap(off.before)} is off the board`,
    };
  const pieceAt = (i: number) => p.pieces.find((x) => x.at === i);
  let refs = s.refs;
  // "the king on f6" names one piece.
  refs = refs.filter((r, k) => {
    const next = refs[k + 1];
    return !(
      r.pieces &&
      next &&
      !next.named &&
      next.before !== 'to' &&
      r.cells.includes(next.cells[0])
    );
  });
  const held = from === undefined ? undefined : pieceAt(from);
  const verb = s.verbs.length > 0;

  const goWay = (piece: MiniBoardPiece, way: Way): BoardReading => {
    const to = along(b, p, piece, way);
    if (!to.length) return { no: p.cant ?? "It can't go that way" };
    return goes(to.map((t) => [piece.at, t])) ?? { no: 'Say how many squares, or where to' };
  };
  const goTo = (piece: MiniBoardPiece, r: Ref): BoardReading | null => {
    if (r.cells.length === 1) return { do: [{ go: [piece.at, r.cells[0]] }] };
    const reach = reachOf(p, piece);
    const to = r.cells.filter((t) => reach.includes(t));
    return (
      goes(to.map((t) => [piece.at, t])) ??
      (to.length ? null : { no: p.cant ?? "It can't go there" })
    );
  };

  if (s.stay) {
    const who =
      refs.length === 1 ? refs[0].cells.map(pieceAt).filter((x) => x) : held ? [held] : [];
    const list = who.flatMap((x): [number, number][] =>
      x!.stay !== undefined ? [[x!.at, x!.stay]] : [],
    );
    if (!refs.length && !held) return null;
    return goes(list) ?? (list.length ? null : { no: 'That piece is already standing still' });
  }

  if (held) {
    if (s.way && !refs.length) return goWay(held, s.way);
    if (refs.length === 1 && !s.way) {
      const r = refs[0];
      const other = r.cells.length === 1 ? pieceAt(r.cells[0]) : undefined;
      if (r.pieces) return r.cells.length === 1 ? { from: r.cells[0] } : null;
      if (other && other !== held && !reachOf(p, held).includes(other.at) && r.before !== 'to')
        return { from: other.at };
      if (other && !p.carry && r.before !== 'to' && PICKS.has(s.verbs[0] ?? ''))
        return { from: other.at };
      if (other && p.carry && r.before === 'from') return { from: other.at };
      return goTo(held, r);
    }
    if (!refs.length) return null;
  }

  if (refs.length === 2 && !s.way) {
    let [a, z] = refs;
    if (z.before === 'from' || (a.before === 'to' && z.before !== 'to')) [a, z] = [z, a];
    if (z.pieces) return null;
    if (a.cells.length === 1) {
      const piece = pieceAt(a.cells[0]);
      if (piece) return goTo(piece, z);
      return a.named ? null : { no: noStart(b, p, a.cells[0]) };
    }
    const list = a.cells.flatMap((f) => {
      const piece = pieceAt(f);
      return piece
        ? z.cells.filter((t) => reachOf(p, piece).includes(t)).map((t): [number, number] => [f, t])
        : [];
    });
    return goes(list) ?? (list.length ? null : { no: p.cant ?? 'None of them can go there' });
  }

  if (s.way) {
    if (refs.length === 1) {
      const r = refs[0];
      if (r.cells.length > 1) return null;
      const piece = pieceAt(r.cells[0]);
      return piece ? goWay(piece, s.way) : r.named ? null : { no: noStart(b, p, r.cells[0]) };
    }
    if (!refs.length && p.pieces.length === 1 && (verb || s.way.n !== null))
      return goWay(p.pieces[0], s.way);
    return null;
  }

  if (refs.length !== 1) return null;
  const r = refs[0];
  const picks = r.before === 'from' || s.verbs.some((v) => PICKS.has(v));
  if (r.pieces) return r.cells.length === 1 ? { from: r.cells[0] } : null;
  const one = r.cells.length === 1 ? pieceAt(r.cells[0]) : undefined;
  if (one) {
    if (r.before === 'to' && !picks)
      return p.carry
        ? { no: `Say where the ${p.carry} comes from` }
        : { no: `${cap(cellName(b, one.at))} is taken` };
    return { from: one.at };
  }
  if (picks) return r.named ? null : { no: noStart(b, p, r.cells[0]) };
  // Only where to: the pieces that can get there.
  const list = p.pieces.flatMap((x) =>
    r.cells.filter((t) => reachOf(p, x).includes(t)).map((t): [number, number] => [x.at, t]),
  );
  if (list.length > 3)
    return {
      no: p.carry
        ? `Say where the ${p.carry} comes from`
        : `Say which ${p.noun ?? 'piece'} goes there`,
    };
  if (list.length) return goes(list);
  if (r.named) return null;
  return { do: [{ go: [p.pieces[0].at, r.cells[0]] }] };
}

const PUTS = set('put place play drop set lay go take choose pick select mark claim');

/** Reads where to put one thing. */
export function readPlace(b: MiniBoardCue, heard: string): BoardReading | null {
  const p = b.play;
  if (p?.kind !== 'place') return null;
  const w = boardWords(heard);
  const own = new Set([...(p.words ?? []), ...plainWords(p.does).split(' ')]);
  // "the center" on a board with a middle cell.
  const t = w.filter((x) => !FILLER.has(x) && !PUTS.has(x) && !own.has(x)).join(' ');
  if (/^(center|centre|middle)( board)?$/.test(t) && (b.rows ?? 0) % 2 && (b.cols ?? 0) % 2)
    return { do: [{ put: (boardSize(b) - 1) / 2 }] };
  let cell: ReturnType<typeof cellAt> = null;
  for (let i = 0; i < w.length; ) {
    const c = cellAt(b, w, i);
    if (c) {
      if (cell) return null;
      cell = c;
      i = c.end;
      continue;
    }
    if (!FILLER.has(w[i]) && !PUTS.has(w[i]) && !own.has(w[i])) return null;
    i++;
  }
  if (!cell) return null;
  return cell.cell < 0
    ? { no: `${cap(cell.text)} is off the board` }
    : { do: [{ put: cell.cell }] };
}

// Stretches

const THRU = set('to through thru till until til up');
const PAINTS = set('fill put place set add draw make do paint');
const PAINT_FILL =
  set(`i i'll ill i'm im i'd id we let's lets let me gonna going want wanna would like
will can could you um uh er hmm oh well so ok okay alright please just maybe think
it's its is are be should the a an then now of with as for on at in into along across down
cell cells square squares space spaces spot spots box boxes block blocks tile tiles out off them it`);
const WHOLE = set('all whole entire every everything full complete');
const REST = set('rest remaining remainder leftover leftovers');
const STARTS = set('first top leftmost');
const ENDS = set('last final bottom rightmost');

type Run = { a: number; z: number; axis?: 'row' | 'col'; to?: boolean };

/** Reads a command that marks cells. `line` is a row or column chosen before. */
export function readRanges(
  b: MiniBoardCue,
  p: MiniBoardPaint,
  heard: string,
  line?: BoardLine,
): BoardReading | null {
  const w = boardWords(heard);
  const tools = [...p.tools, CLEAR];
  const toolOf = (x: string): MiniBoardTool | undefined =>
    tools.find((t) => t.words?.includes(x) || plainWords(t.does).split(' ')[0] === x);
  const size = (axis: 'row' | 'col') => (axis === 'row' ? b.rows! : b.cols!);

  let tool: MiniBoardTool | undefined;
  let painted = false;
  let whole = false;
  let rest = false;
  const runs: Run[] = [];
  const ends: number[] = [];
  let rel: { kind: 'start' | 'end' | 'mid'; n: number } | null = null;
  let off = '';
  let thru = false;

  /** Numbers and spans from `i`: "2 to 6 and 8". */
  const list = (i: number, ax?: 'row' | 'col') => {
    let j = i;
    const between = w[j] === 'between';
    if (between || w[j] === 'from') j++;
    for (;;) {
      const a = numAt(w, j, !!ax);
      if (!a) break;
      j = a.end;
      let z = a.n;
      let k = j;
      if (w[k] === 'up' && w[k + 1] === 'to') k++;
      if ((THRU.has(w[k]) && w[k] !== 'up') || (between && w[k] === 'and')) {
        k++;
        if (ax && axisOf(w[k]) === ax) k++;
        const e = numAt(w, k, true);
        if (e) {
          z = e.n;
          j = e.end;
        }
      }
      runs.push({ a: Math.min(a.n, z), z: Math.max(a.n, z), axis: ax, to: thru });
      thru = false;
      const m = w[j] === 'and' ? j + 1 : j;
      const next = numberAt(w, m);
      if (!next) break;
      // "row 3 2 to 6": what follows a lone row is a stretch along it.
      if (ax && m === j) break;
      j = m;
    }
    return j;
  };

  for (let i = 0; i < w.length; ) {
    const x = w[i];
    const ax = axisOf(x);
    if (ax) {
      const j = w[i + 1] === 'number' ? i + 2 : i + 1;
      const had = runs.length;
      const e = list(j, ax);
      if (runs.length === had) {
        // "the whole row" or "top row".
        if (['top', 'bottom', 'left', 'right'].includes(w[i - 1])) {
          const n = w[i - 1] === 'top' || w[i - 1] === 'left' ? 1 : size(ax);
          runs.push({ a: n, z: n, axis: ax });
          i++;
          continue;
        }
        return null;
      }
      i = e;
      continue;
    }
    const nth = ordinalOf(x);
    if (nth !== null && axisOf(w[i + 1])) {
      runs.push({ a: nth, z: nth, axis: axisOf(w[i + 1])! });
      i += 2;
      continue;
    }
    if (['top', 'bottom', 'left', 'right'].includes(x) && axisOf(w[i + 1])) {
      i++;
      continue;
    }
    if (STARTS.has(x) || ENDS.has(x) || x === 'middle' || x === 'center' || x === 'centre') {
      const n = numberAt(w, i + 1);
      const kind = STARTS.has(x) ? 'start' : ENDS.has(x) ? 'end' : 'mid';
      if (
        !n &&
        (kind === 'mid' || !/^(cell|square|space|spot|box|block|tile|one)$/.test(w[i + 1] ?? ''))
      )
        return null;
      rel = { kind, n: n?.n ?? 1 };
      i = n?.end ?? i + 1;
      continue;
    }
    const sq = /^[a-z]\d{1,2}$/.test(x) ? squareAt(b, w, i, false) : null;
    if (sq) {
      if (sq.cell < 0) off = sq.text;
      ends.push(sq.cell);
      i = sq.end;
      continue;
    }
    if (numberAt(w, i) || ((x === 'from' || x === 'between') && numberAt(w, i + 1))) {
      const had = runs.length;
      i = list(i);
      // "3 squares in row 2" counts squares without saying which.
      const only = runs.length === had + 1 ? runs[had] : null;
      if (
        only &&
        only.a === only.z &&
        /^(cells|squares|spaces|spots|boxes|blocks|tiles)$/.test(w[i] ?? '')
      )
        return { no: 'Say which squares, like “2 to 4”' };
      continue;
    }
    const t = toolOf(x);
    if (t) {
      // "mark ... with an x" and "fill ... black": the later, plainer word wins.
      if (!tool || x !== 'mark') tool = t;
    } else if (PAINTS.has(x)) painted = true;
    else if (WHOLE.has(x)) whole = true;
    else if (REST.has(x)) rest = true;
    else if (THRU.has(x) && x !== 'up') thru = runs.length > 0;
    else if (!(x === 'and' || x === 'from' || PAINT_FILL.has(x))) return null;
    i++;
  }
  if (off) return { no: `${off} is off the board` };
  const value = tool?.value ?? line?.value ?? p.tools[0].value;
  const paint = (cells: number[]): BoardReading => ({
    do: [{ paint: { value, cells, ...(rest && value ? { rest: true as const } : {}) } }],
  });

  const R = runs.filter((r) => r.axis === 'row');
  const C = runs.filter((r) => r.axis === 'col');
  const bare = runs.filter((r) => !r.axis);
  for (const r of [...R, ...C])
    if (r.a < 1 || r.z > size(r.axis!))
      return { no: `There is no ${r.axis === 'row' ? 'row' : 'column'} ${r.a < 1 ? r.a : r.z}` };
  const each = (l: Run[]) =>
    l.flatMap((r) => Array.from({ length: r.z - r.a + 1 }, (_, k) => r.a + k - 1));

  if (ends.length) {
    if (runs.length || rel || ends.length > 2) return null;
    const [r0, c0] = drawnAt(b, ends[0]);
    const [r1, c1] = drawnAt(b, ends[ends.length - 1]);
    return paint(block(b, span(r0, r1), span(c0, c1)));
  }
  if (R.length && C.length) {
    if (bare.length || rel) return null;
    // "from row 2, column 3 to row 2, column 8".
    if (
      runs.length === 4 &&
      runs[2].to &&
      runs[0].axis === runs[2].axis &&
      runs[1].axis === runs[3].axis
    )
      return paint(block(b, span(R[0].a - 1, R[1].a - 1), span(C[0].a - 1, C[1].a - 1)));
    return paint(block(b, each(R), each(C)));
  }

  let lines: BoardLine[];
  if (R.length || C.length) {
    const ax = R.length ? 'row' : 'col';
    lines = each(R.length ? R : C).map((n) => ({ axis: ax, n }));
  } else if (line) lines = [line];
  else return null;

  const len = lines[0].axis === 'row' ? b.cols! : b.rows!;
  let along: number[];
  if (rel) {
    if (bare.length) return null;
    if (rel.n < 1 || rel.n > len) return { no: `That line has only ${len} squares` };
    const a =
      rel.kind === 'start' ? 0 : rel.kind === 'end' ? len - rel.n : Math.floor((len - rel.n) / 2);
    if (rel.kind === 'mid' && (len - rel.n) % 2)
      return { no: `${rel.n} squares don't sit in the middle of ${len}` };
    along = span(a, a + rel.n - 1);
  } else if (bare.length) {
    for (const r of bare)
      if (r.a < 1 || r.z > len) return { no: `That line has only ${len} squares` };
    along = each(bare);
  } else if (whole || rest) along = span(0, len - 1);
  else if (R.length || C.length) {
    if (lines.length > 1) {
      if (!tool && !painted) return null;
      along = span(0, len - 1);
    } else return { line: { ...lines[0], ...(tool ? { value: tool.value } : {}) } };
  } else return null;

  const cells = lines.flatMap((l) =>
    along.map((k) => (l.axis === 'row' ? cellDrawn(b, l.n, k) : cellDrawn(b, k, l.n))),
  );
  return paint([...new Set(cells)]);
}

const span = (a: number, z: number) =>
  Array.from({ length: Math.abs(z - a) + 1 }, (_, k) => Math.min(a, z) + k);
const block = (b: MiniBoardCue, rows: number[], cols: number[]) => [
  ...new Set(rows.flatMap((r) => cols.map((c) => cellDrawn(b, r, c)))),
];
