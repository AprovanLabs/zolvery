// What a large board or a cipher offers by voice, in a compact form, and the
// one place that turns a command on it into a move. The game's `resolve` and
// voice control on the device both run this.

import type { Json, Move } from '../../api';
import type { MiniIcon } from '../types';

/** How cells are named aloud. */
export type MiniBoardNames =
  /** "e4", with row 1 at the bottom of the unturned board. */
  | 'squares'
  /** "row 3, column 4", counted from the top left as drawn. */
  | 'rows'
  /** "12", for boards without straight columns. */
  | 'numbers';

/** Reasons that hold for some cells: `[why, cells]`. */
export type MiniBoardWhy = [why: string, cells: number[]][];

/** A cell players may call by name, such as "middle flag". */
export type MiniBoardSpot = { at: number; names: string[] };

export type MiniBoardPiece = {
  at: number;
  /** Where it can go. Left out, it goes to any of `reach`. */
  to?: number[];
  /** What it is, such as "king". */
  name?: string;
  aliases?: string[];
  /** Stands for this piece in the move. Defaults to `at`. */
  value?: Json;
  about?: string[];
  /** A cell that stops the piece where it is. */
  stay?: number;
};

export type MiniBoardTravel = {
  kind: 'travel';
  /** Holds `'$mini.0'` for the piece and `'$mini.1'` for the cell. */
  move: Json[];
  pieces: MiniBoardPiece[];
  /** Cells every piece without `to` can reach, other than its own. */
  reach?: number[];
  /** Starts each label. Defaults to "Move". */
  verb?: string;
  /** What is carried, in place of a piece's name, such as "earth". */
  carry?: string;
  /** What pieces are called in general. Defaults to "piece". */
  noun?: string;
  /** Other words players use for this move. */
  words?: string[];
  /** Asked once a piece is chosen. */
  ask?: string;
  /** Why a piece can't go somewhere. */
  cant?: string;
  /** Why nothing starts from some cells, or ends on them. */
  noFrom?: MiniBoardWhy;
  noTo?: MiniBoardWhy;
  /** Facts about single moves. */
  notes?: [from: number, to: number, fact: string][];
  icon?: MiniIcon;
};

export type MiniBoardPlace = {
  kind: 'place';
  /** Holds `'$mini'` for the cell. */
  move: Json[];
  /** One character a cell: `1` where something can go. */
  open: string;
  /** Starts each label, such as "Place a stone on". */
  does: string;
  words?: string[];
  /** Why a closed cell can't be used. */
  cant?: string;
};

export type MiniBoardTool = {
  value: number;
  /** Starts each label, such as "Cross out". */
  does: string;
  /** What a cell holding it is, such as "crossed out". */
  done: string;
  /** Other words for doing it. */
  words?: string[];
  icon?: MiniIcon;
};

export type MiniBoardPaint = {
  kind: 'paint';
  /** One digit a cell. */
  cells: string;
  /** The first is used when none is named. Clearing is always offered. */
  tools: MiniBoardTool[];
  fixed?: number[];
  /** Whether a stretch keeps to one row or column. */
  lines?: true;
  /** Cells that already look as if they held `value`, which a stretch of it passes over. */
  shown?: { value: number; cells: number[] };
};

export type MiniCipherPlay = {
  kind: 'cipher';
  /** The coded signs: numbers such as "7", or lowercase letters. */
  keys: string[];
  /** The letter guessed for each key, or ".". */
  now: string;
  fixed: number[];
  /** Each word as the indexes of its keys. */
  words: number[][];
  /** Where each key shows, as targets. */
  targets?: number[][];
  /** Where each word shows, as targets. */
  spans?: number[][];
  /** Whether no letter stands for itself. */
  other?: true;
  /** Whether words are numbered on the board. */
  numbered?: true;
};

export type MiniBoardPlay = MiniBoardTravel | MiniBoardPlace | MiniBoardPaint | MiniCipherPlay;

/** What a view tells voice control about large boards and ciphers. Plain data. */
export type MiniBoardCue = {
  rows?: number;
  cols?: number;
  names?: MiniBoardNames;
  /** Whether the board is drawn turned around. */
  flip?: true;
  /** For `numbers`: the cells numbered 1, 2, 3 and so on. */
  numbered?: number[];
  /** For `numbers`: x and y of every cell as drawn, two numbers each. */
  at?: number[];
  /** Sides to put labels on, where clues take the usual ones. */
  sides?: ('top' | 'bottom' | 'left' | 'right')[];
  spots?: MiniBoardSpot[];
  /** Absent while the player can't move. */
  play?: MiniBoardPlay;
};

/** A command worked out from speech. */
export type MiniBoardCommand =
  | { go: [from: number, to: number] }
  | { put: number }
  | { paint: { value: number; cells: number[]; rest?: true } }
  | { set: [key: number, letter: string][] }
  | { word: [word: number, text: string] };

/** What a command does. */
export interface BoardDone {
  move: Move;
  label: string;
  icon: MiniIcon;
  targets: number[];
  about?: string[];
  travels?: boolean;
  /** Whether the targets are outlined together. */
  set?: boolean;
}

export type BoardOutcome = BoardDone | { no: string };

const ABC = 'abcdefghijklmnopqrstuvwxyz';
const up = (t: string) => t.toUpperCase();
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const isCell = (v: unknown, n: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;

/** Cells on the board. */
export const boardSize = (b: MiniBoardCue) =>
  b.at ? b.at.length / 2 : (b.rows ?? 0) * (b.cols ?? 0);

/** Row and column of a cell as drawn, from 0. */
export function drawnAt(b: MiniBoardCue, i: number): [number, number] {
  const cols = b.cols ?? 1;
  const k = b.flip ? boardSize(b) - 1 - i : i;
  return [Math.floor(k / cols), k % cols];
}

/** The cell drawn at a row and column, from 0, or -1. */
export function cellDrawn(b: MiniBoardCue, r: number, c: number): number {
  const rows = b.rows ?? 0;
  const cols = b.cols ?? 0;
  if (!isCell(r, rows) || !isCell(c, cols)) return -1;
  const k = r * cols + c;
  return b.flip ? rows * cols - 1 - k : k;
}

/** The cell a square such as column 4, rank 4 names, both from 1, or -1. */
export function cellOfSquare(b: MiniBoardCue, file: number, rank: number): number {
  const rows = b.rows ?? 0;
  const cols = b.cols ?? 0;
  return isCell(file - 1, cols) && isCell(rank - 1, rows) ? (rows - rank) * cols + file - 1 : -1;
}

/** A cell's name as players say it. */
export function cellName(b: MiniBoardCue, i: number): string {
  if (b.names === 'numbers') {
    const n = (b.numbered ?? []).indexOf(i);
    return n < 0 ? 'that place' : `${n + 1}`;
  }
  if (b.names === 'squares') {
    const cols = b.cols ?? 1;
    return `${ABC[i % cols]}${(b.rows ?? 1) - Math.floor(i / cols)}`;
  }
  const [r, c] = drawnAt(b, i);
  return `row ${r + 1}, column ${c + 1}`;
}

/** Where a cell lies as drawn, in any units. */
export function pointOf(b: MiniBoardCue, i: number): [number, number] {
  if (b.at) return [b.at[2 * i], b.at[2 * i + 1]];
  const [r, c] = drawnAt(b, i);
  return [c, r];
}

/** Puts values wherever a move holds `'$mini'` or `'$mini.1'`. */
function fill(v: any, value: Json): any {
  if (v === '$mini') return value;
  if (typeof v === 'string' && v.startsWith('$mini.') && Array.isArray(value))
    return value[Number(v.slice(6))] ?? null;
  if (Array.isArray(v)) return v.map((x) => fill(x, value));
  if (v && typeof v === 'object') {
    const out: Record<string, any> = {};
    for (const k of Object.keys(v)) out[k] = fill(v[k], value);
    return out;
  }
  return v;
}

const why = (list: MiniBoardWhy | undefined, i: number) =>
  list?.find(([, cells]) => cells.includes(i))?.[0];

/** Where a piece can go. */
export const reachOf = (p: MiniBoardTravel, piece: MiniBoardPiece): number[] =>
  piece.to ?? (p.reach ?? []).filter((i) => i !== piece.at);

/** Why nothing can start from cell `i`. */
export const noStart = (b: MiniBoardCue, p: MiniBoardTravel, i: number) =>
  why(p.noFrom, i) ??
  (p.carry
    ? `You can't start from ${cellName(b, i)}`
    : `No ${p.noun ?? 'piece'} of yours can move from ${cellName(b, i)}`);

/** What a piece is called when chosen. */
export function pieceName(b: MiniBoardCue, p: MiniBoardTravel, piece: MiniBoardPiece) {
  const at = cellName(b, piece.at);
  if (p.carry) return `${p.verb ?? 'Move'} ${p.carry} from ${at}`;
  return `${p.verb ?? 'Move'} the ${piece.name ?? p.noun ?? 'piece'} on ${at}`;
}

/** Facts about one move. */
export function travelFacts(b: MiniBoardCue, p: MiniBoardTravel, from: number, to: number) {
  const out: string[] = [];
  for (const [f, t, fact] of p.notes ?? []) if (f === from && t === to) out.push(fact);
  const spot = b.spots?.find((s) => s.at === to);
  if (spot) out.push(`to the ${spot.names[0]}`);
  return out.slice(0, 5);
}

function travel(b: MiniBoardCue, p: MiniBoardTravel, from: number, to: number): BoardOutcome {
  const piece = p.pieces.find((x) => x.at === from);
  if (!piece) return { no: noStart(b, p, from) };
  const stays = piece.stay !== undefined && piece.stay === to;
  if (!stays && !reachOf(p, piece).includes(to))
    return {
      no:
        why(p.noTo, to) ??
        (from === to
          ? 'Choose another place to go to'
          : (p.cant ?? `It can't go to ${cellName(b, to)}`)),
    };
  const what = piece.name ?? p.noun ?? 'piece';
  const a = cellName(b, from);
  const z = cellName(b, to);
  const verb = p.verb ?? 'Move';
  let label = p.carry
    ? `${verb} ${p.carry} from ${a} to ${z}`
    : piece.name
      ? `${verb} the ${what} from ${a} to ${z}`
      : `${verb} from ${a} to ${z}`;
  if (label.length > 80) label = `${verb} from ${a} to ${z}`;
  if (stays) label = `Hold the ${what} on ${a} in place`;
  const about = travelFacts(b, p, from, to);
  return {
    move: fill(p.move, [piece.value ?? from, to]),
    label,
    icon: stays ? 'keep' : (p.icon ?? 'move'),
    targets: stays ? [from] : [from, to],
    ...(about.length ? { about } : {}),
    ...(stays ? {} : { travels: true }),
  };
}

function place(b: MiniBoardCue, p: MiniBoardPlace, i: number): BoardOutcome {
  if (p.open[i] !== '1') return { no: p.cant ?? `${cap(cellName(b, i))} is taken` };
  return {
    move: fill(p.move, i),
    label: `${p.does} ${cellName(b, i)}`,
    icon: 'place',
    targets: [i],
  };
}

export const CLEAR: MiniBoardTool = {
  value: 0,
  does: 'Clear',
  done: 'empty',
  words: ['erase', 'remove', 'delete', 'wipe', 'empty', 'blank', 'unfill', 'unshade', 'reset'],
  icon: 'undo',
};

const span = (one: string, a: number, z: number) =>
  a === z ? `${one} ${a + 1}` : `${one}s ${a + 1} to ${z + 1}`;

/** Names some cells and gives the corners of each stretch among them. */
export function stretchOf(b: MiniBoardCue, cells: number[]): { name: string; ends: number[] } {
  const at = cells.map((i) => drawnAt(b, i));
  const rows = at.map((x) => x[0]);
  const cols = at.map((x) => x[1]);
  const [r0, r1, c0, c1] = [
    Math.min(...rows),
    Math.max(...rows),
    Math.min(...cols),
    Math.max(...cols),
  ];
  const R = (a: number, z: number) => span('row', a, z);
  const C = (a: number, z: number) => span('column', a, z);
  const corners = [cellDrawn(b, r0, c0), cellDrawn(b, r1, c1)];
  if (cells.length === 1) return { name: cellName(b, cells[0]), ends: [cells[0]] };
  if ((r1 - r0 + 1) * (c1 - c0 + 1) === cells.length) {
    if (r0 === r1 && c1 - c0 + 1 === b.cols) return { name: `all of ${R(r0, r1)}`, ends: corners };
    if (c0 === c1 && r1 - r0 + 1 === b.rows) return { name: `all of ${C(c0, c1)}`, ends: corners };
    return {
      name: c0 === c1 ? `${C(c0, c1)}, ${R(r0, r1)}` : `${R(r0, r1)}, ${C(c0, c1)}`,
      ends: corners,
    };
  }
  if (r0 === r1 || c0 === c1) {
    const flat = r0 === r1;
    const along = (flat ? cols : rows).slice().sort((x, y) => x - y);
    const runs: [number, number][] = [];
    for (const k of along) {
      const last = runs[runs.length - 1];
      if (last && last[1] === k - 1) last[1] = k;
      else runs.push([k, k]);
    }
    const cell = (k: number) => (flat ? cellDrawn(b, r0, k) : cellDrawn(b, k, c0));
    const list = runs.map(([x, y]) => (x === y ? `${x + 1}` : `${x + 1} to ${y + 1}`));
    const said = `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
    const name = `${flat ? R(r0, r1) : C(c0, c1)}, ${flat ? 'columns' : 'rows'} ${said}`;
    return {
      name: name.length <= 64 ? name : `${cells.length} squares in ${flat ? R(r0, r1) : C(c0, c1)}`,
      ends: runs.length <= 6 ? runs.flatMap(([x, y]) => [cell(x), cell(y)]) : corners,
    };
  }
  return { name: `${cells.length} squares`, ends: corners };
}

function paint(
  b: MiniBoardCue,
  p: MiniBoardPaint,
  value: number,
  given: number[],
  rest: boolean,
): BoardOutcome {
  const tool = value === 0 ? CLEAR : p.tools.find((t) => t.value === value);
  const n = boardSize(b);
  if (!tool || !given.length || !given.every((i) => isCell(i, n)))
    return { no: 'Those squares are off the board' };
  const cells = [...new Set(given)];
  const { name, ends } = stretchOf(b, cells);
  if (p.lines && cells.length > 1) {
    const at = cells.map((i) => drawnAt(b, i));
    if (!at.every((x) => x[0] === at[0][0]) && !at.every((x) => x[1] === at[0][1]))
      return { no: 'Keep to one row or one column' };
  }
  const fixed = new Set(p.fixed ?? []);
  const passed = new Set(cells.length > 1 && p.shown?.value === value ? p.shown.cells : []);
  const fills = cells.flatMap((i): [number, number][] => {
    const was = Number(p.cells[i]);
    if (was === value || fixed.has(i) || passed.has(i) || (rest && was)) return [];
    return [[i, value]];
  });
  if (!fills.length)
    return {
      no:
        cells.length === 1 && fixed.has(cells[0])
          ? `${cap(name)} is part of the puzzle`
          : rest
            ? `Nothing is left empty in ${name}`
            : `${cap(name)} ${cells.length === 1 ? 'is' : 'are'} already ${tool.done}`.replace(
                /^All of (.*) are /,
                'All of $1 is ',
              ),
    };
  return {
    move: ['fill', fills],
    label: rest
      ? `${tool.does} the rest of ${name.replace(/^all of /, '')}`
      : `${tool.does} ${name}`,
    icon: tool.icon ?? 'place',
    targets: ends,
    ...(ends.length > 1 ? { set: true } : {}),
  };
}

// Ciphers

export const isLettered = (p: MiniCipherPlay) => /^[a-z]$/.test(p.keys[0] ?? '');
export const keyName = (k: string) => up(k);
export const guessAt = (p: MiniCipherPlay, k: number) => (p.now[k] === '.' ? '' : (p.now[k] ?? ''));
const rankOf = (l: string) => (l ? ABC.indexOf(l) + 1 : 0);

/** Why key `k` can't take letter `l`, or ''. */
export function cantSet(p: MiniCipherPlay, k: number, l: string): string {
  const key = keyName(p.keys[k]);
  if (p.fixed.includes(k)) return `${key} is given as ${up(guessAt(p, k))}`;
  if (!l) return guessAt(p, k) ? '' : `${key} is already empty`;
  if (p.other && p.keys[k] === l) return `No letter stands for itself, so ${key} can't be ${key}`;
  const held = p.now.indexOf(l);
  if (held >= 0 && held !== k && p.fixed.includes(held))
    return `${up(l)} is already given for ${keyName(p.keys[held])}`;
  return '';
}

const shown = (p: MiniCipherPlay, keys: number[]) =>
  keys.flatMap((k) => p.targets?.[k] ?? []).slice(0, 6);

function setKeys(p: MiniCipherPlay, pairs: [number, string][]): BoardOutcome {
  if (!pairs.length) return { no: 'Say which letter goes where' };
  const seenK = new Set<number>();
  const seenL = new Set<string>();
  const about: string[] = [];
  const fills: [number, number][] = [];
  for (const [k, l] of pairs) {
    if (!isCell(k, p.keys.length) || typeof l !== 'string' || !/^[a-z]?$/.test(l))
      return { no: "That isn't in this puzzle" };
    const no = cantSet(p, k, l);
    if (no) return { no };
    if (seenK.has(k) || (l && seenL.has(l))) return { no: 'Each letter goes with one sign' };
    seenK.add(k);
    if (l) seenL.add(l);
    if (l && guessAt(p, k) === l) continue;
    fills.push([k, rankOf(l)]);
  }
  for (const [, l] of pairs) {
    const held = l ? p.now.indexOf(l) : -1;
    if (held >= 0 && !seenK.has(held)) about.push(`takes ${up(l)} from ${keyName(p.keys[held])}`);
  }
  const say = ([k, l]: [number, string]) =>
    l ? `${keyName(p.keys[k])} to ${up(l)}` : keyName(p.keys[k]);
  if (!fills.length) {
    const [k, l] = pairs[0];
    return { no: `${keyName(p.keys[k])} is already ${up(l)}` };
  }
  const clears = pairs.every(([, l]) => !l);
  const label = `${clears ? 'Clear' : 'Set'} ${pairs.map(say).join(' and ')}`;
  return {
    move: ['fill', fills],
    label: label.length <= 80 ? label : `Set ${pairs.length} letters`,
    icon: clears ? 'undo' : 'word',
    targets: shown(
      p,
      pairs.map(([k]) => k),
    ),
    ...(about.length ? { about: about.slice(0, 5) } : {}),
  };
}

/**
 * Why `text` can't fill word `w`, or ''. With `strict`, letters already
 * guessed in that word must agree too.
 */
export function cantFill(p: MiniCipherPlay, w: number, text: string, strict = false): string {
  const word = p.words[w];
  if (!word) return 'There is no such word';
  if (word.length !== text.length)
    return `That word has ${word.length} letter${word.length === 1 ? '' : 's'}`;
  const map = new Map<number, string>();
  const used = new Map<string, number>();
  for (let i = 0; i < word.length; i++) {
    const k = word[i];
    const l = text[i];
    const key = keyName(p.keys[k]);
    if ((map.has(k) && map.get(k) !== l) || (used.has(l) && used.get(l) !== k))
      return `${up(text)} doesn't fit that pattern`;
    map.set(k, l);
    used.set(l, k);
    if (p.fixed.includes(k)) {
      if (guessAt(p, k) !== l) return `${key} is given as ${up(guessAt(p, k))}`;
      continue;
    }
    if (strict && guessAt(p, k) && guessAt(p, k) !== l) return 'Another letter is there';
    const no = cantSet(p, k, l);
    if (no) return no;
  }
  return [...map].some(([k, l]) => guessAt(p, k) !== l) ? '' : `${up(text)} is already there`;
}

/** How a word is named: by its number, or by its signs. */
export function wordName(p: MiniCipherPlay, w: number) {
  if (p.numbered) return `word ${w + 1}`;
  const keys = p.words[w].map((k) => keyName(p.keys[k]));
  return isLettered(p) ? keys.join('') : keys.join(' ');
}

function fillWord(p: MiniCipherPlay, w: number, text: string): BoardOutcome {
  if (typeof text !== 'string' || !/^[a-z]+$/.test(text) || !isCell(w, p.words.length))
    return { no: 'There is no such word' };
  const no = cantFill(p, w, text);
  if (no) return { no };
  const fills: [number, number][] = [];
  const done = new Set<number>();
  p.words[w].forEach((k, i) => {
    if (done.has(k) || guessAt(p, k) === text[i]) return;
    done.add(k);
    fills.push([k, rankOf(text[i])]);
  });
  const where = p.numbered ? `in ${wordName(p, w)}` : `for ${wordName(p, w)}`;
  return {
    move: ['fill', fills],
    label: `Write ${up(text)} ${where}`.slice(0, 80),
    icon: 'word',
    targets: p.spans?.[w] ?? [],
    set: true,
  };
}

/** What a command does on this board. */
export function boardMove(b: MiniBoardCue, c: MiniBoardCommand): BoardOutcome {
  const p = b.play;
  const none = { no: "That move isn't available" };
  if (!p || !c || typeof c !== 'object') return none;
  const n = boardSize(b);
  if (p.kind === 'travel' && 'go' in c && Array.isArray(c.go)) {
    const [from, to] = c.go;
    return isCell(from, n) && isCell(to, n) ? travel(b, p, from, to) : none;
  }
  if (p.kind === 'place' && 'put' in c) return isCell(c.put, n) ? place(b, p, c.put) : none;
  if (p.kind === 'paint' && 'paint' in c && c.paint && Array.isArray(c.paint.cells))
    return paint(b, p, c.paint.value, c.paint.cells, !!c.paint.rest);
  if (p.kind === 'cipher' && 'set' in c && Array.isArray(c.set))
    return c.set.every((x) => Array.isArray(x)) ? setKeys(p, c.set) : none;
  if (p.kind === 'cipher' && 'word' in c && Array.isArray(c.word))
    return fillWord(p, c.word[0], c.word[1]);
  return none;
}
