// Laying letter tiles from a rack onto a crossword board, apart from drawing them.
import type { CrossWay, Crossword, LaidTile } from '../play/crossword';
import { freeTile, tilesFor } from '../play/tiles';

export interface Laying {
  board: string;
  rack: string;
  /** Tiles laid so far, oldest first, as `[cell, tile]`. */
  laid: [cell: number, tile: number][];
  /** Where the next letter goes, or -1. May rest on a letter already there. */
  at: number;
  way: CrossWay;
  /** A tile picked up before its square was chosen, or -1. */
  held: number;
}

export const otherWay = (w: CrossWay): CrossWay => (w === 'across' ? 'down' : 'across');

export const emptyLaying = (board: string, rack: string): Laying => ({
  board,
  rack,
  laid: [],
  at: -1,
  way: 'across',
  held: -1,
});

export const laidTiles = (s: Laying): LaidTile[] => s.laid.map(([i, t]) => [i, s.rack[t]]);

/** Carries a draft over to a changed board or rack, keeping every tile that still fits. */
export function carryOver(cw: Crossword, s: Laying, board: string, rack: string): Laying {
  if (s.board === board && s.rack === rack) return s;
  const used: number[] = [];
  const again = (t: number) => {
    const l = s.rack[t];
    const i = rack[t] === l && !used.includes(t) ? t : freeTile(rack, l, used);
    if (i >= 0) used.push(i);
    return i;
  };
  const laid: Laying['laid'] = [];
  for (const [c, t] of s.laid) {
    if (cw.letter(board, c)) continue;
    const i = again(t);
    if (i >= 0) laid.push([c, i]);
  }
  return { ...s, board, rack, laid, held: s.held < 0 ? -1 : again(s.held) };
}

/** Rules for moving tiles in one draft. */
export function layer(cw: Crossword, line: boolean) {
  const g = cw.grid;
  const letterAt = (s: Laying, i: number) => {
    if (i < 0) return '';
    const t = s.laid.find(([c]) => c === i);
    return t ? s.rack[t[1]] : cw.letter(s.board, i);
  };
  /** The way the tiles laid so far run, once two of them settle it. */
  const fixedWay = (laid: Laying['laid']): CrossWay | null => {
    if (!line || laid.length < 2) return null;
    return g.row(laid[0][0]) === g.row(laid[1][0]) ? 'across' : 'down';
  };
  const inLine = (laid: Laying['laid'], i: number) => {
    if (!line || !laid.length) return true;
    const f = laid[0][0];
    const way = fixedWay(laid);
    const row = g.row(f) === g.row(i);
    const col = g.col(f) === g.col(i);
    return way === 'across' ? row : way === 'down' ? col : row || col;
  };
  const wayTo = (laid: Laying['laid'], i: number, way: CrossWay): CrossWay => {
    if (!line || !laid.length || laid[0][0] === i) return fixedWay(laid) ?? way;
    return fixedWay(laid) ?? (g.row(laid[0][0]) === g.row(i) ? 'across' : 'down');
  };
  const free = (s: Laying, i: number, laid = s.laid) =>
    cw.open(i) && !cw.letter(s.board, i) && !laid.some(([c]) => c === i) && inLine(laid, i);
  /** The first open square from `i` onward. */
  const ahead = (s: Laying, i: number, way: CrossWay) => {
    let j = i;
    while (j >= 0 && letterAt(s, j)) j = cw.next(j, way);
    return j >= 0 && free(s, j) ? j : -1;
  };
  const room = (s: Laying, i: number, way: CrossWay) => {
    let n = 0;
    for (let j = cw.next(i, way); j >= 0 && n < 6; j = cw.next(j, way)) if (!letterAt(s, j)) n++;
    return n;
  };
  const touches = (s: Laying, i: number, way: CrossWay) =>
    !!letterAt(s, cw.next(i, way, -1)) || !!letterAt(s, cw.next(i, way));

  /** The likelier way for a word begun at `i`. */
  const guess = (s: Laying, i: number): CrossWay => {
    const worth = (way: CrossWay) => {
      const r = room(s, i, way);
      if (letterAt(s, i)) {
        // On a letter, a new word usually crosses the one already there.
        if (ahead(s, i, way) < 0) return -100;
        return (touches(s, i, way) ? 0 : 10) + r;
      }
      return (touches(s, i, way) ? 10 : 0) + r;
    };
    return worth('down') > worth('across') ? 'down' : 'across';
  };

  const next = (s: Laying) => (s.at < 0 ? -1 : ahead(s, s.at, s.way));

  const put = (s: Laying, tile: number, i: number): Laying | null => {
    const was = s.laid.find(([, t]) => t === tile);
    if (was && was[0] === i) return { ...s, held: -1 };
    const rest = s.laid.filter(([, t]) => t !== tile);
    if (!free(s, i, rest)) return null;
    const base = { ...s, laid: rest };
    const start = !was && next(s) === i ? s.way : guess(base, i);
    const way = wayTo(rest, i, start);
    return {
      ...s,
      laid: [...rest, [i, tile]],
      at: cw.next(i, way),
      way,
      held: -1,
    };
  };

  const take = (s: Laying, tile: number): Laying => {
    const was = s.laid.find(([, t]) => t === tile);
    if (!was) return s.held === tile ? { ...s, held: -1 } : s;
    return { ...s, laid: s.laid.filter(([, t]) => t !== tile), at: was[0] };
  };

  return {
    letterAt,
    next,
    free: (s: Laying, i: number, tile = -1) =>
      free(
        s,
        i,
        s.laid.filter(([, t]) => t !== tile),
      ),
    /** Whether the way can still be turned. */
    turns: (s: Laying) => !fixedWay(s.laid),
    put,
    take,
    turn(s: Laying): Laying {
      if (fixedWay(s.laid)) return s;
      const way = otherWay(s.way);
      // With one tile down, the word goes on from that tile.
      if (s.laid.length === 1 && line) return { ...s, way, at: cw.next(s.laid[0][0], way) };
      if (s.at < 0 && s.laid.length) return { ...s, way, at: cw.next(s.laid.at(-1)![0], way) };
      return { ...s, way };
    },
    /** A press on a square. Null when a held tile can't go there. */
    press(s: Laying, i: number): Laying | null {
      if (!cw.open(i)) return s;
      const mine = s.laid.find(([c]) => c === i);
      if (mine) return take({ ...s, held: -1 }, mine[1]);
      const fixed = !!cw.letter(s.board, i);
      if (s.held >= 0) {
        if (!fixed) return put(s, s.held, i);
        const way = guess(s, i);
        const j = ahead(s, i, way);
        return j < 0 ? null : put({ ...s, at: j, way }, s.held, j);
      }
      if (i === s.at || i === next(s)) {
        if (fixedWay(s.laid)) return s;
        if (line && s.laid.length === 1) {
          const way = otherWay(s.way);
          return { ...s, way, at: cw.next(s.laid[0][0], way) };
        }
        return { ...s, way: otherWay(s.way) };
      }
      if (!fixed && !free(s, i)) return null;
      if (fixed && line && s.laid.length && !inLine(s.laid, i)) return null;
      return { ...s, at: i, way: s.laid.length && line ? wayTo(s.laid, i, s.way) : guess(s, i) };
    },
    /** Moves the aim without pressing, as arrow keys do. */
    aim(s: Laying, i: number): Laying {
      const way =
        s.at < 0
          ? guess(s, i)
          : g.row(s.at) === g.row(i) && !fixedWay(s.laid) && !letterAt(s, i)
            ? 'across'
            : g.col(s.at) === g.col(i) && !fixedWay(s.laid) && !letterAt(s, i)
              ? 'down'
              : s.way;
      return { ...s, at: i, way: fixedWay(s.laid) ?? way };
    },
    /** A press on a tile of the rack. */
    pick(s: Laying, tile: number): Laying {
      if (s.laid.some(([, t]) => t === tile)) return take(s, tile);
      const j = next(s);
      if (j >= 0) return put(s, tile, j) ?? s;
      return { ...s, held: s.held === tile ? -1 : tile };
    },
    /** A typed letter. Null when the rack has none left. */
    type(s: Laying, l: string): Laying | null {
      if (s.at >= 0 && letterAt(s, s.at) === l) return { ...s, at: cw.next(s.at, s.way), held: -1 };
      const tile = freeTile(
        s.rack,
        l,
        s.laid.map(([, t]) => t),
      );
      if (tile < 0) return null;
      const j = next(s);
      return (j >= 0 && put(s, tile, j)) || { ...s, held: tile };
    },
    back(s: Laying): Laying {
      if (s.held >= 0) return { ...s, held: -1 };
      return s.laid.length ? take(s, s.laid[s.laid.length - 1][1]) : s;
    },
    clear: (s: Laying): Laying => emptyLaying(s.board, s.rack),
    /** Replaces the draft with these tiles, as for a hint. */
    load(s: Laying, tiles: readonly LaidTile[]): Laying {
      const used = tilesFor(s.rack, tiles.map(([, l]) => l).join(''));
      if (!used) return s;
      const laid = tiles.map(([i], k): [number, number] => [i, used[k]]);
      const way =
        laid.length > 1 && g.col(laid[0][0]) === g.col(laid[1][0]) ? 'down' : ('across' as const);
      const end = laid.length ? Math.max(...laid.map(([i]) => i)) : -1;
      return { ...s, laid, way, at: end < 0 ? -1 : cw.next(end, way), held: -1 };
    },
  };
}
