// Works out the row, column, and point labels a board needs while it is played
// by voice. Labels repeat the coordinates written in the names of things, and
// only those that moves use and the board doesn't print itself.
import type { MiniDescription } from '../runtime/mini/describe';
import type { MiniFrame } from '../runtime/mini/layout';
import { placesIn } from '../voice/places';
import { areasOf, safely } from './areas/use';
import { pairUp } from './index';
import type { Target, TargetPart } from './targets';
import { type Beside, LOCATE_LIMITS, type Sighting, type Spot } from './wire';
import { numbersIn, placeIn, sideOf } from './words';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Room around the frame that labels may use, in pixels of the frame. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Coord {
  text: string;
  /** Center, in pixels of the frame. */
  x: number;
  y: number;
  /** The side of the board it stands on, or `in` when drawn over a thing. */
  at: 'left' | 'top' | 'right' | 'bottom' | 'in';
  /** Whether it is drawn boldly, as the name given to one thing. */
  tag?: boolean;
}

export interface Coords {
  labels: Coord[];
  /** Room outside the frame that these labels need. */
  need: Edges;
  /** Spots whose movement the labels follow. */
  anchors: number[];
  /** Brightness behind the labels, from 0 to 1. */
  light: number;
}

/** What is remembered over a match, so labels stay put between turns. */
export interface CoordMemory {
  /** Kinds of labels that moves have used. */
  used: Set<string>;
  /** The side chosen for each kind. */
  sides: Map<string, string>;
}

export const coordMemory = (): CoordMemory => ({ used: new Set(), sides: new Map() });

/** Fewest rows, columns, or points worth labeling. */
const FEWEST = 4;
/** Most labels drawn at once. */
const MOST = 80;
/** Distance from the board's edge to a label's center. */
const OFF = 10;
/** Least clear space beside a board that a line of labels fits in. */
const LEAST = 12;
/** The same when no side has that much. */
const SNUG = 9;
const wideOf = (t: string) => 3 + 7 * t.length;

const none = (): Edges => ({ left: 0, top: 0, right: 0, bottom: 0 });
const cx = (b: Box) => b.x + b.w / 2;
const cy = (b: Box) => b.y + b.h / 2;
const median = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
const holds = (a: Box, b: Box) =>
  cx(b) >= a.x && cx(b) <= a.x + a.w && cy(b) >= a.y && cy(b) <= a.y + a.h;
const bound = (l: Box[]): Box => {
  const x = Math.min(...l.map((b) => b.x));
  const y = Math.min(...l.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...l.map((b) => b.x + b.w)) - x,
    h: Math.max(...l.map((b) => b.y + b.h)) - y,
  };
};
const boxAt = (c: Coord): Box => {
  const w = wideOf(c.text);
  return { x: c.x - w / 2, y: c.y - 5, w, h: 10 };
};

// Reading labels.

interface Square {
  letters: boolean;
  /** Column and row as numbers that count up, and how each is written. */
  col: number;
  row: number;
}

/** Whether a label could name a row or a column, before reading it closely. */
const AXES = /\b(?:rows?|col(?:umn)?s?|r ?\d)/i;
const read = (t: string) => (AXES.test(t) ? placesIn(t) : null);

/** The cell a label names, read as spoken moves are. */
function squareIn(t: string): Square | null {
  const cell = read(t)?.places[0];
  if (cell) return { letters: false, row: cell.row, col: cell.col };
  const p = placeIn(t);
  if (!p) return null;
  if ('rc' in p) return { letters: false, row: p.rc[0], col: p.rc[1] };
  return { letters: true, col: p.sq.charCodeAt(0) - 96, row: Number(p.sq.slice(1)) };
}
const colText = (letters: boolean, n: number) => (letters ? String.fromCharCode(96 + n) : `${n}`);

// Stretches such as "rows 1 to 3" are understood by the model alone.
const SAYS_ROWS = /\brows\s*\d{1,2}\b/i;
const SAYS_COLS = /\bcol(?:umn)?s\.?\s*\d{1,2}\b/i;
const SAYS_PAIR = /\(\d{1,2}\s*,\s*\d{1,2}\)/;
const SAYS_SQ = /\b[a-t]\d{1,2}\b/i;

/** Words before a number that name no place. */
const NO_PLACE =
  /^(bid|bet|round|turn|level|score|scores|worth|take|takes|keep|play|roll|draw|pay|gain|lose|add|pick|choose|use|need|needs|cost|costs|has|have|with|and|the|for|from|into|onto|over|under|than|about|least|most|total|value|count|left|region|player|bot|seat|team|points|lot|die|dice|rank|size|number|tile|card|step|steps|times|plus|minus|equals|sum|age|year|day|week|month|is|are|was|all|any|one|two|three|four|five|six|seven|eight|nine|ten|top|bottom|middle|hold|holds|show|shows|showing|move|moves|make|makes|get|gets|win|wins|give|gives|spend|buy|sell|raise|call|pass|set|put|drop|sow|fire|hit)$/;

interface Numbered {
  noun: string;
  n: number;
  /** Whose it is, as in "Theo's pit 3". */
  owner: string;
  /** Whether the thing is inside the numbered place, as in "3 circles from bowl 2". */
  inside: boolean;
}

const HEAD =
  /^((?:[\p{L}'’]+ ){0,2}?)([a-z]{3,})\s+#?(\d{1,2})(?=$|\s*[,:;.)]|\s+(?:is|has|with)\b)/iu;
const INSIDE = /\b(?:from|in|on|at|inside)\s+([a-z]{3,})\s+#?(\d{1,2})(?=$|\s*[,:;.)])/i;

/** The numbered place a label names. */
export function numberedPlace(t: string): Numbered | null {
  const s = t.trim();
  const m = HEAD.exec(s);
  if (m) {
    const noun = m[2].toLowerCase();
    if (NO_PLACE.test(noun)) return null;
    const owner = m[1].trim().toLowerCase();
    if (/\b(of|from|in|on|at|to|the|a|under|over)\b/.test(owner)) return null;
    return { noun, n: +m[3], owner, inside: false };
  }
  const k = INSIDE.exec(s);
  if (!k || NO_PLACE.test(k[1].toLowerCase())) return null;
  return { noun: k[1].toLowerCase(), n: +k[2], owner: '', inside: true };
}

const saysPlace = (said: string, noun: string, n: number) =>
  new RegExp(`\\b${noun}s?\\s+#?${n}\\b`, 'i').test(said) ||
  new RegExp(
    `(?:^|[\\s,])${n}\\s*(?:to|/|-)\\s*(?:\\d|off\\b)|(?:\\d|bar)\\s*(?:to|/|-)\\s*${n}\\b|\\b(?:on|from|to)\\s+${n}(?=$|[\\s,.](?!\\s*[a-z]{3,}s\\b))`,
    'i',
  ).test(said);

// Lines of a board.

interface Line {
  n: number;
  at: number;
}

/** Fits evenly spaced lines to samples, filling gaps. Null when they don't line up. */
function linesOf(
  samples: [number, number][],
  size: number,
): { lines: Line[]; step: number } | null {
  const of = new Map<number, number[]>();
  for (const [n, at] of samples) of.set(n, [...(of.get(n) ?? []), at]);
  if (of.size < 2) return null;
  const known = [...of].map(([n, l]) => ({ n, at: median(l), l })).sort((a, b) => a.n - b.n);
  const first = known[0];
  const last = known[known.length - 1];
  const step = (last.at - first.at) / (last.n - first.n);
  const gap = Math.abs(step);
  if (gap < 14 || last.n - first.n > 30) return null;
  const slack = Math.max(4, Math.min(gap, size || gap) * 0.3);
  for (const k of known) {
    if (k.l.some((v) => Math.abs(v - k.at) > slack)) return null;
    if (Math.abs(first.at + (k.n - first.n) * step - k.at) > slack) return null;
  }
  const lines: Line[] = [];
  for (let n = first.n; n <= last.n; n++) {
    const k = of.get(n);
    lines.push({ n, at: k ? median(k) : first.at + (n - first.n) * step });
  }
  return { lines, step };
}

/** Extends lines over the rest of a board, down to 1 and up to its far edge. */
function extend(a: { lines: Line[]; step: number }, lo: number, hi: number, most = 30) {
  const out = [...a.lines];
  const within = (v: number) => v > lo + Math.abs(a.step) * 0.3 && v < hi - Math.abs(a.step) * 0.3;
  for (let k = out[0]; k.n > 1 && within(k.at - a.step); ) {
    k = { n: k.n - 1, at: k.at - a.step };
    out.unshift(k);
  }
  for (let k = out[out.length - 1]; k.n < most && within(k.at + a.step); ) {
    k = { n: k.n + 1, at: k.at + a.step };
    out.push(k);
  }
  return out;
}

interface Scene {
  seen: Sighting;
  edges: Edges;
  memory: CoordMemory;
  out: Coord[];
  need: Edges;
  anchors: Set<number>;
  /** Everything drawn that a label outside the board should keep clear of. */
  blocks: Box[];
  texts: Beside[];
}

/** Whether the board already prints these labels along its edge. */
function printed(sc: Scene, board: Box, lines: { text: string; at: number }[], cols: boolean) {
  const reach = 48;
  let hits = 0;
  for (const l of lines) {
    const hit = sc.texts.some((t) => {
      if (t.text.toLowerCase() !== l.text) return false;
      const [along, across, lo, hi] = cols
        ? [cx(t), cy(t), board.y, board.y + board.h]
        : [cy(t), cx(t), board.x, board.x + board.w];
      return (
        Math.abs(along - l.at) < 10 &&
        ((across > lo - reach && across < lo + 16) || (across < hi + reach && across > hi - 16))
      );
    });
    if (hit) hits++;
  }
  // Most of them, since clues beside a board can match a few by chance.
  return hits >= Math.max(Math.min(3, lines.length), lines.length * 0.75);
}

type Side = Exclude<Coord['at'], 'in'>;
interface Tick {
  text: string;
  at: number;
}
const upright = (side: Side) => side === 'left' || side === 'right';

function along(side: Side, board: Box, lines: Tick[], off: number, at: Coord['at'] = side) {
  return lines.map(({ text, at: v }): Coord => {
    switch (side) {
      case 'top':
        return { text, x: v, y: board.y - off, at };
      case 'bottom':
        return { text, x: v, y: board.y + board.h + off, at };
      case 'left':
        return { text, x: board.x - off, y: v, at };
      default:
        return { text, x: board.x + board.w + off, y: v, at };
    }
  });
}

/** Clear space on one side of a board, up to the next thing drawn or the frame's edge. */
function gapOn(sc: Scene, side: Side, board: Box, lines: Tick[], own: Set<Box>) {
  const lo = Math.min(...lines.map((l) => l.at)) - 6;
  const hi = Math.max(...lines.map((l) => l.at)) + 6;
  const edge =
    side === 'left'
      ? board.x
      : side === 'top'
        ? board.y
        : side === 'right'
          ? sc.seen.w - board.x - board.w
          : sc.seen.h - board.y - board.h;
  const ds: number[] = [];
  for (const o of sc.blocks) {
    if (own.has(o)) continue;
    const [a, z] = upright(side) ? [o.y, o.y + o.h] : [o.x, o.x + o.w];
    if (z <= lo || a >= hi) continue;
    const d =
      side === 'left'
        ? board.x - o.x - o.w
        : side === 'top'
          ? board.y - o.y - o.h
          : side === 'right'
            ? o.x - board.x - board.w
            : o.y - board.y - board.h;
    const depth = upright(side) ? o.w : o.h;
    // Things wholly inside the board, or far off, don't matter.
    if (d + depth <= 2 || d > 60) continue;
    ds.push(Math.max(0, d));
  }
  const gap = Math.min(Infinity, ...ds);
  return gap < edge ? { gap, open: false } : { gap: edge, open: true };
}

/**
 * Puts a line of labels beside a board. With `insist`, the first side may ask
 * for room outside the frame, and labels sit on the board's edge when no side
 * has room. Returns whether they found a place.
 */
function beside(
  sc: Scene,
  key: string,
  board: Box,
  lines: Tick[],
  sides: Side[],
  own: Set<Box>,
  insist: boolean,
): boolean {
  const thick = (side: Side) =>
    upright(side) ? Math.max(...lines.map((l) => wideOf(l.text))) + 4 : LEAST;
  const kept = sc.memory.sides.get(key);
  const put = (how: string, list: Coord[]) => {
    sc.memory.sides.set(key, how);
    sc.out.push(...list);
    sc.blocks.push(...list.map(boxAt));
    return true;
  };
  const tries = kept ? [kept, ...sides.filter((s) => s !== kept)] : [...sides];
  for (const how of tries) {
    if (how === 'edge') break;
    const side = how as Side;
    const t = thick(side);
    const { gap, open } = gapOn(sc, side, board, lines, own);
    const off = Math.max(OFF, t / 2 + 2);
    const free = open ? gap + sc.edges[side] : gap;
    if (free >= t) {
      const o = Math.min(off, free / 2 + (open ? 1 : 0));
      const d = Math.ceil(o + t / 2 - gap);
      if (open && d > 0) sc.need[side] = Math.max(sc.need[side], d);
      return put(side, along(side, board, lines, o));
    }
    if (insist && open && side === sides[0] && (side === 'left' || side === 'top')) {
      const o = Math.max(OFF - 1, t / 2);
      sc.need[side] = Math.max(sc.need[side], Math.ceil(o + t / 2 - gap));
      return put(side, along(side, board, lines, o));
    }
  }
  if (!insist) return false;
  // A snug gap still beats sitting on the board's edge.
  if (kept !== 'edge')
    for (const side of sides) {
      const { gap, open } = gapOn(sc, side, board, lines, own);
      if (!open && gap >= (upright(side) ? thick(side) - 4 : SNUG))
        return put(side, along(side, board, lines, gap / 2));
    }
  return put('edge', along(sides[0], board, lines, -2, 'in'));
}

type Paired = ReturnType<typeof pairUp>;

/** What each move says about the targets it touches. */
function sayings(desc: MiniDescription, by: Map<number, Target>) {
  const out: { said: string; targets: number[] }[] = [];
  for (const a of desc.actions) {
    if (a.kind === 'open' || a.kind === 'range') continue;
    if (a.kind === 'pick') {
      for (const t of a.targets) {
        const x = by.get(t);
        if (x) out.push({ said: x.label, targets: [t] });
      }
    } else out.push({ said: a.label, targets: a.targets });
  }
  return out;
}

function boardOf(sc: Scene, spots: number[]): Box {
  const { seen } = sc;
  const inner = bound(spots.map((i) => seen.spots[i]));
  const g = seen.spots[spots[0]].group;
  const b = seen.around?.boards[g];
  if (!b || spots.some((i) => seen.spots[i].group !== g)) return inner;
  const outer = { x: b[0], y: b[1], w: b[2], h: b[3] };
  // A container far larger than its cells is more than the board.
  return outer.w * outer.h < Math.max(inner.w * inner.h * 2.2, 1) || seen.groups[g].kind === 'grid'
    ? bound([inner, outer])
    : inner;
}

function anchor(sc: Scene, spots: number[]) {
  const s = sc.seen.spots;
  const by = (f: (p: Spot) => number) => spots.reduce((m, i) => (f(s[i]) < f(s[m]) ? i : m));
  sc.anchors.add(by((p) => p.x + p.y));
  sc.anchors.add(by((p) => -(p.x + p.y)));
}

function grid(
  sc: Scene,
  part: TargetPart,
  index: number,
  P: Paired,
  said: ReturnType<typeof sayings>,
) {
  const { seen } = sc;
  let cells = part.targets.flatMap((t) => {
    if (t.kind !== 'cell' && t.kind !== 'spot') return [];
    const q = squareIn(t.label);
    return q ? [{ t, q }] : [];
  });
  if (!cells.length) return false;
  // A game's own names win over worked-out ones.
  if (cells.some((c) => !c.t.guessed)) cells = cells.filter((c) => !c.t.guessed);
  const letters = cells.filter((c) => c.q.letters).length * 2 > cells.length;
  cells = cells.filter((c) => c.q.letters === letters);
  if (cells.length < 3) return false;

  const mine = new Set(part.targets.map((t) => t.t));
  const key = `${index}:${letters ? 'sq' : 'rc'}`;
  const here = said.filter((m) => m.targets.some((t) => mine.has(t)));
  // Worked-out names count only when a good share of the moves use them.
  const share = cells[0].t.guessed ? 0.25 : 0;
  const uses = (re: (t: string) => boolean) => {
    const n = here.filter((m) => re(m.said)).length;
    return n > 0 && n >= here.length * share;
  };
  if (letters) {
    if (uses((t) => SAYS_SQ.test(t))) sc.memory.used.add(`${key}:c`).add(`${key}:r`);
  } else {
    const named = new Map(here.map((m) => [m.said, read(m.said)]));
    const both = (t: string) => !!named.get(t)?.places.length || SAYS_PAIR.test(t);
    if (uses((t) => both(t) || !!named.get(t)?.cols.length || SAYS_COLS.test(t)))
      sc.memory.used.add(`${key}:c`);
    if (uses((t) => both(t) || !!named.get(t)?.rows.length || SAYS_ROWS.test(t)))
      sc.memory.used.add(`${key}:r`);
  }
  const wantC = sc.memory.used.has(`${key}:c`);
  const wantR = sc.memory.used.has(`${key}:r`);
  if (!wantC && !wantR) return false;

  const found = cells.flatMap((c) => {
    const i = P.spot(c.t.t);
    return i === undefined ? [] : [{ ...c, i, s: seen.spots[i] }];
  });
  if (found.length < Math.max(3, cells.length * 0.6)) return true;
  // Most cells should lie on one board.
  const count = new Map<number, number>();
  for (const f of found) count.set(f.s.group, (count.get(f.s.group) ?? 0) + 1);
  const [g, n] = [...count].sort((a, b) => b[1] - a[1])[0];
  const kind = seen.groups[g].kind;
  const whole = (kind === 'grid' || kind === 'free') && n >= found.length * 0.8;
  const use = whole ? found.filter((f) => f.s.group === g) : found;

  const xs: [number, number][] = [];
  const ys: [number, number][] = [];
  for (const f of use) {
    const side = sideOf(f.t.label);
    if (!side || side === 'top' || side === 'bottom') xs.push([f.q.col, cx(f.s)]);
    if (!side || side === 'left' || side === 'right') ys.push([f.q.row, cy(f.s)]);
  }
  const size = median(use.map((f) => Math.min(f.s.w, f.s.h)));
  const C = linesOf(xs, size);
  const R = linesOf(ys, size);
  if (!C || !R) return true;

  const spots = whole ? P.groups[g] : use.map((f) => f.i);
  const board = boardOf(sc, spots);
  const inner = bound(spots.map((i) => seen.spots[i]));
  const spread = whole && kind === 'grid';
  const cols = spread ? extend(C, inner.x, inner.x + inner.w, letters ? 26 : 30) : C.lines;
  const rows = spread ? extend(R, inner.y, inner.y + inner.h) : R.lines;
  const cl = cols.map((l) => ({ text: colText(letters, l.n), at: l.at }));
  const rl = rows.map((l) => ({ text: `${l.n}`, at: l.at }));
  const own = new Set<Box>(spots.map((i) => seen.spots[i]));
  const before = sc.out.length;
  // What lies on the board itself is no obstacle beside it.
  for (const o of sc.blocks) if (holds(board, o)) own.add(o);
  // Letters go under the board, where the kit prints them.
  if (wantC && cl.length >= FEWEST && !printed(sc, board, cl, true))
    beside(sc, `${key}:c`, board, cl, letters ? ['bottom', 'top'] : ['top', 'bottom'], own, true);
  if (wantR && rl.length >= FEWEST && !printed(sc, board, rl, false))
    beside(sc, `${key}:r`, board, rl, ['left', 'right'], own, true);
  if (sc.out.length > before) anchor(sc, spots);
  return true;
}

interface Point {
  n: number;
  box: Box;
  spots: number[];
  busy: number;
  /** Whether the box is a container around several things. */
  holder: boolean;
}

function points(
  sc: Scene,
  part: TargetPart,
  index: number,
  P: Paired,
  said: ReturnType<typeof sayings>,
) {
  const { seen } = sc;
  const fams = new Map<string, { t: Target; p: Numbered }[]>();
  for (const t of part.targets) {
    if (t.kind !== 'cell' && t.kind !== 'spot' && t.kind !== 'pile') continue;
    if (squareIn(t.label)) continue;
    const p = numberedPlace(t.label);
    if (!p) continue;
    const k = `${p.noun}|${p.owner}`;
    fams.set(k, [...(fams.get(k) ?? []), { t, p }]);
  }
  for (const [k, fam] of fams) {
    const { noun, owner } = fam[0].p;
    // Two runs of the same numbers would read alike, so only the player's own shows.
    if (owner && owner !== 'your' && owner !== 'my') {
      const ns = new Set(fam.map((f) => f.p.n));
      const clash = [...fams].some(
        ([o, l]) => o !== k && l[0].p.noun === noun && l.some((f) => ns.has(f.p.n)),
      );
      if (clash) continue;
    }
    const inside = fam.some((f) => f.p.inside);
    const key = `${index}:${k}`;
    const of = new Map(fam.map((f) => [f.t.t, f.p.n]));
    if (
      !sc.memory.used.has(key) &&
      said.some((m) => m.targets.some((t) => of.has(t) && saysPlace(m.said, noun, of.get(t)!)))
    )
      sc.memory.used.add(key);
    if (!sc.memory.used.has(key)) continue;

    const at = new Map<number, Point>();
    const add = (n: number, box: Box, spots: number[], busy: number, holder = false) =>
      at.set(n, { n, box, spots, busy, holder });
    const named = (label: string) => {
      const p = numberedPlace(label);
      return p && !p.inside && p.noun === noun && p.owner === owner ? p.n : null;
    };

    if (inside) {
      // Things taken from a numbered place stand for that place together.
      const held = new Map<number, number[]>();
      for (const f of fam) {
        const i = P.spot(f.t.t);
        if (i !== undefined) held.set(f.p.n, [...(held.get(f.p.n) ?? []), i]);
      }
      for (const h of seen.around?.holders ?? []) {
        const n = named(h.text);
        if (n !== null) add(n, h, held.get(n) ?? [], 0, true);
      }
      for (const [n, l] of held)
        if (!at.has(n)) add(n, bound(l.map((i) => seen.spots[i])), l, 0, true);
      seen.spots.forEach((s, i) => {
        const n = named(s.label);
        if (n !== null && !at.has(n)) add(n, s, [i], seen.around?.busy[i] ?? 0, true);
      });
    } else {
      if (of.size !== new Set(of.values()).size) continue;
      if (of.size < FEWEST) continue;
      for (const f of fam) {
        const i = P.spot(f.t.t);
        if (i !== undefined) add(f.p.n, seen.spots[i], [i], seen.around?.busy[i] ?? 0);
      }
      if (at.size < of.size * 0.8) continue;
    }
    const list = [...at.values()].sort((a, b) => a.n - b.n);
    if (list.length < FEWEST || list.length > 40) continue;
    const spots = [...new Set(list.flatMap((p) => p.spots))];
    if (!spots.length || new Set(spots).size < list.reduce((m, p) => m + p.spots.length, 0))
      continue;
    // Numbers the things show themselves need no second copy.
    const shows = list.filter((p) =>
      p.spots.some((i) => numbersIn(seen.spots[i].text || '').some((n) => n === `${p.n}`)),
    ).length;
    if (!inside && shows >= list.length * 0.6) continue;
    if (placePoints(sc, key, noun, list)) anchor(sc, spots);
  }
}

/** Groups points into lines along one axis. */
function bands(list: Point[], pos: (b: Box) => number, slack: number) {
  const out: Point[][] = [];
  for (const p of [...list].sort((a, b) => pos(a.box) - pos(b.box))) {
    const last = out[out.length - 1];
    if (last && Math.abs(pos(last[0].box) - pos(p.box)) <= slack) last.push(p);
    else out.push([p]);
  }
  return out;
}

function placePoints(sc: Scene, key: string, noun: string, list: Point[]): boolean {
  const { seen } = sc;
  const w = median(list.map((p) => p.box.w));
  const h = median(list.map((p) => p.box.h));
  const spots = list.flatMap((p) => p.spots);
  const own = new Set<Box>(spots.map((i) => seen.spots[i]));
  const rows = bands(list, cy, h * 0.3);
  const cols = bands(list, cx, w * 0.3);
  const text = (l: Point[], pos: (b: Box) => number) =>
    l.map((p) => ({ text: `${p.n}`, at: pos(p.box) }));
  const cards = spots.some((i) => seen.spots[i].kind === 'pile' || seen.spots[i].kind === 'card');
  const tall = !cards && h > w * 1.8;
  const wide = !cards && w > h * 1.8;
  const all = bound([...list.map((p) => p.box), boardOf(sc, spots)]);
  for (const o of sc.blocks) if (holds(all, o)) own.add(o);

  // Handles named for whole rows or columns are labeled beside them.
  if (noun === 'row' && cols.length === 1 && rows.length === list.length)
    return beside(sc, key, all, text(list, cy), ['left', 'right'], own, true);
  if (noun === 'column' && rows.length === 1 && !tall)
    return beside(sc, key, all, text(list, cx), ['top', 'bottom'], own, true);

  if (tall && rows.length <= 2 && rows.every((r) => r.length >= 3)) {
    const kept = sc.memory.sides.get(key);
    if (kept !== 'in') {
      const mark = sc.out.length;
      const blocks = sc.blocks.length;
      const need = { ...sc.need };
      const ok = rows.every((r, i) => {
        const sides: Side[] = rows.length === 2 ? [i ? 'bottom' : 'top'] : ['bottom', 'top'];
        return beside(sc, `${key}:${i}`, all, text(r, cx), sides, own, false);
      });
      if (ok) {
        sc.memory.sides.set(key, 'out');
        return true;
      }
      sc.out.length = mark;
      sc.blocks.length = blocks;
      sc.need = need;
    }
    // Otherwise at the tip that faces the middle, or the top end of a single row.
    sc.memory.sides.set(key, 'in');
    rows.forEach((r, i) => {
      for (const p of r)
        sc.out.push({
          text: `${p.n}`,
          x: cx(p.box),
          y: rows.length === 2 && !i ? p.box.y + p.box.h - 10 : p.box.y + 10,
          at: 'in',
        });
    });
    return true;
  }
  if (wide && cols.length === 1 && rows.length === list.length) {
    if (beside(sc, key, all, text(list, cy), ['left', 'right'], own, false)) return true;
  }
  if (w < 24 || h < 22) return false;
  // One corner for all, the one most often free.
  const corner = (cards ? [2, 3, 1, 0] : [0, 1, 2, 3])
    .map((c) => ({ c, n: list.filter((p) => p.busy & (1 << c)).length }))
    .sort((a, b) => a.n - b.n)[0].c;
  const kept = sc.memory.sides.get(key);
  const c = kept?.startsWith('c') ? Number(kept.slice(1)) : corner;
  sc.memory.sides.set(key, `c${c}`);
  const small = Math.min(w, h) < 56;
  for (const p of list) {
    const t = `${p.n}`;
    const dx = small ? 5 : wideOf(t) / 2 + 3;
    const dy = small ? 5 : 10;
    sc.out.push({
      text: t,
      x: Math.max(6, c % 2 ? p.box.x + p.box.w - dx : p.box.x + dx),
      y: Math.max(7, c > 1 ? p.box.y + p.box.h - dy : p.box.y + dy),
      at: 'in',
    });
  }
  return true;
}

/** Whether a moment could have coordinates at all, before asking the frame. */
export function mayHaveCoords(desc: MiniDescription): boolean {
  for (const [area, cues] of areasOf(desc.cues)) {
    const said = safely(() => area.labels?.(cues, desc), undefined);
    if (said !== undefined) return said;
  }
  return desc.groups.some((g) => {
    if (!['grid', 'track', 'scene', 'groups', 'table'].includes(g.kind)) return false;
    let n = 0;
    for (const t of g.things)
      if (
        (/\d/.test(t.label) || AXES.test(t.label)) &&
        (squareIn(t.label) || numberedPlace(t.label))
      )
        n++;
    return n >= 3;
  });
}

/**
 * The labels to draw over a board. `edges` is the room already free outside
 * the frame; `need` in the result says how much the labels take.
 */
export function coordsOf(
  frame: MiniFrame,
  desc: MiniDescription,
  seen: Sighting,
  memory: CoordMemory = coordMemory(),
  edges: Edges = none(),
): Coords {
  const P = pairUp(frame, desc, seen);
  const around = seen.around;
  const texts: Beside[] = [...(around?.beside ?? []).filter((b) => b.text)];
  for (const s of seen.spots) {
    const t = s.text || (s.kind === 'control' ? s.label : '');
    if (t && t.length <= 3) texts.push({ text: t, x: s.x, y: s.y, w: s.w, h: s.h });
  }
  const area = seen.w * seen.h;
  const sc: Scene = {
    seen,
    edges,
    memory,
    out: [],
    need: none(),
    anchors: new Set(),
    blocks: [...seen.spots, ...(around?.beside ?? [])].filter((b) => b.w * b.h < area * 0.5),
    texts,
  };
  for (const { area, scene } of P.areas) safely(() => area.prepare?.(scene, memory), undefined);
  const said = sayings(desc, P.by);
  P.parts.forEach((part, i) => {
    if (!['grid', 'track', 'scene', 'groups', 'table'].includes(part.kind)) return;
    if (part.kind === 'table' || !grid(sc, part, i, P, said)) points(sc, part, i, P, said);
  });
  const labels = sc.out.slice(0, MOST).map((c) => ({
    ...c,
    x: Math.round(c.x * 10) / 10,
    y: Math.round(c.y * 10) / 10,
  }));
  let out: Coords = {
    labels,
    need: sc.need,
    anchors: [...sc.anchors].slice(0, LOCATE_LIMITS.held),
    light: around?.light ?? 1,
  };
  for (const { area, scene } of P.areas) {
    const more = safely(() => area.coords?.(scene, out, memory, edges) ?? null, null);
    if (!more) continue;
    out = Array.isArray(more) ? { ...out, labels: [...out.labels, ...more] } : more;
    if (!out.anchors.length) {
      const held = new Set(P.maps.flatMap((m) => [...m.values()]));
      if (!held.size && seen.spots.length) held.add(0);
      out = { ...out, anchors: [...held].slice(0, LOCATE_LIMITS.held) };
    }
  }
  return out;
}
