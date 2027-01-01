// What a player filled in a `sheetPuzzle`, kept beside the selection so Undo can take it back.
import type { Json, Move } from '../../api';
import { isInt, isObject } from '../check';
import { MENU, MINI_LIMITS, type MiniShown, type Puzzle, type Tap } from './check';

/** The fills made so far, packed to travel with each tap. */
export interface Past {
  /** The cells last seen. */
  cells: string;
  hints: number;
  /** For each change, oldest first, the cells and values that take it back. */
  back: string[];
  /** What the move on its way does. */
  did?: 'undo' | 'check';
  /** Whether the latest move was a check. */
  news?: true;
}

const pack = (l: readonly number[]) => l.map((n) => n.toString(36)).join('.');
const unpack = (t: string) => (t ? t.split('.').map((n) => parseInt(n, 36)) : []);
const packed = (t: unknown): t is string =>
  typeof t === 'string' && t.length <= MINI_LIMITS.past && /^[0-9a-z.]*$/.test(t);

/** Keeps the latest changes that fit. */
function bound(p: Past): Past {
  let room = MINI_LIMITS.past - p.cells.length;
  let from = p.back.length;
  while (from > 0) {
    room -= p.back[from - 1].length + 3;
    if (room < 0) break;
    from--;
  }
  return from ? { ...p, back: p.back.slice(from) } : p;
}

/** Where remembering starts. */
export function begin(z: Puzzle): Past | undefined {
  const cells = pack(z.cells);
  return cells.length <= MINI_LIMITS.past / 2 ? { cells, hints: z.hints, back: [] } : undefined;
}

/** Brings what was carried up to the cells shown now. */
export function recall(z: Puzzle, given: unknown): Past | undefined {
  if (!isObject(given) || !packed(given.cells) || !isInt(given.hints, 0, 1e9)) return;
  const cells = pack(z.cells);
  const was = unpack(given.cells);
  if (was.length !== z.cells.length) return;
  const back: string[] = [];
  for (const b of Array.isArray(given.back) ? given.back.slice(-400) : []) {
    if (!packed(b)) return;
    const l = unpack(b);
    if (!l.length || l.length % 2 || l.some((n, i) => !isInt(n, 0, i % 2 ? 1e6 : was.length - 1)))
      return;
    back.push(b);
  }
  const now: Past = { cells, hints: z.hints, back };
  const checked = given.did === 'check' && z.hints === given.hints + 1 && cells === given.cells;
  // As in the full game, a hint starts the history over.
  if (z.hints !== given.hints && !checked) return begin(z);
  if (checked || (given.news && !given.did && cells === given.cells)) now.news = true;
  if (cells !== given.cells) {
    if (given.did === 'undo') back.pop();
    else back.push(pack(was.flatMap((v, i) => (v === z.cells[i] ? [] : [i, v]))));
  }
  return bound(now);
}

/** The fills that take back the latest change. Emptying comes first, so nothing restored is pushed out. */
function undoMove(z: Puzzle, p: Past | undefined): Move | undefined {
  const last = p?.back[p.back.length - 1];
  if (!last) return;
  const l = unpack(last);
  if (z.fills) {
    const each: Json[][] = [];
    for (let k = 0; k < l.length; k += 2) {
      const f = z.fills[l[k + 1]];
      if (!f) return;
      each.push([l[k], ...f]);
    }
    return ['fill', each];
  }
  const out: number[][] = [];
  const put: number[][] = [];
  for (let k = 0; k < l.length; k += 2) {
    if (z.cells[l[k]]) out.push([l[k], 0]);
    if (l[k + 1]) put.push([l[k], l[k + 1]]);
  }
  return ['fill', [...out, ...put]];
}

/** What to carry past `move`. */
export function onward(s: MiniShown, p: Past | undefined, move: Move): Past | undefined {
  const z = s.puzzle;
  if (!z || move[0] === 'hint') return;
  const was = p ?? begin(z);
  if (!was) return;
  const { news: _, did: __, ...rest } = was;
  if (move[0] === 'check') return { ...rest, did: 'check' };
  const undo = z.undo && undoMove(z, p);
  return undo && JSON.stringify(undo) === JSON.stringify(move) ? { ...rest, did: 'undo' } : rest;
}

/** `s` with the Undo and the news that come of `p`. */
export function withPast(s: MiniShown, p: Past | undefined): MiniShown {
  const z = s.puzzle;
  if (!z || !p) return s;
  let out = s;
  const move = z.undo && undoMove(z, p);
  if (move) {
    const tap: Tap = { ...z.undo!, move };
    const at = s.taps.findIndex((t) => t.path[0] === MENU);
    const taps = s.taps.slice();
    taps.splice(at < 0 ? taps.length : at, 0, tap);
    out = { ...out, taps };
  }
  return p.news ? { ...out, prompt: z.news, brief: undefined } : out;
}
