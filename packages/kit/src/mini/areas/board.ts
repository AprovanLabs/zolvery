// Helpers for large boards and ciphers played by voice. Each returns `cues`
// and `moves` to put on a `voiceOnly` view whose first part is the board, with
// cells in the order the full game numbers them.
import type { Json } from '../../api';
import { refuse } from '../../core';
import type { Sheet } from '../../play/sheet';
import type { MiniAnswer } from '../answer';
import type { MiniIcon, MiniMove, MiniMoveCall, MiniTarget } from '../types';
import {
  boardMove,
  boardSize,
  cantSet,
  cellName,
  guessAt,
  keyName,
  type MiniBoardCommand,
  type MiniBoardCue,
  type MiniBoardNames,
  type MiniBoardPiece,
  type MiniBoardPlay,
  type MiniBoardSpot,
  type MiniBoardTool,
  type MiniBoardWhy,
  type MiniCipherPlay,
  reachOf,
} from './board-play';

export type {
  MiniBoardCommand,
  MiniBoardCue,
  MiniBoardNames,
  MiniBoardPiece,
  MiniBoardSpot,
  MiniBoardTool,
};

/** The shape of a board and how its cells are named. */
export interface MiniBoardShape {
  rows?: number;
  cols?: number;
  /** Defaults to `rows`. */
  names?: MiniBoardNames;
  /** Whether the full game draws the board turned around. */
  flip?: boolean;
  /** For `numbers`: where each cell is drawn. Cells in play are numbered in reading order. */
  at?: readonly (readonly [x: number, y: number])[];
  /** Sides for the labels beside the board, such as `['bottom', 'right']` beside clues. */
  sides?: MiniBoardCue['sides'];
  /** Cells players may call by name. */
  spots?: MiniBoardSpot[];
  /** False while the player can't move. Labels beside the board stay. */
  live?: boolean;
}

export interface MiniBoard {
  cues: { board: MiniBoardCue };
  moves: MiniMove[];
  /** A cell's name, for the labels of cells. */
  name: (i: number) => string;
}

const ABC = 'abcdefghijklmnopqrstuvwxyz';
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const round = (n: number) => Math.round(n * 100) / 100;

function shapeOf(o: MiniBoardShape): MiniBoardCue {
  const names = o.names ?? (o.at ? 'numbers' : 'rows');
  return {
    names,
    ...(o.at
      ? { at: o.at.flatMap(([x, y]) => [round(x), round(y)]) }
      : { rows: o.rows ?? 1, cols: o.cols ?? o.rows ?? 1 }),
    ...(o.flip ? { flip: true as const } : {}),
    ...(o.sides ? { sides: o.sides } : {}),
    ...(o.spots?.length ? { spots: o.spots } : {}),
  };
}

function answer(
  cue: MiniBoardCue,
  id: string,
  label: string,
  icon: MiniIcon,
  hint: string,
  sample: MiniBoardCommand | null,
): MiniAnswer {
  return {
    answer: {
      id,
      kind: 'custom',
      reader: 'board',
      open: 'always',
      hint,
      a11y: { label, icon },
      ...(sample ? { sample: sample as unknown as Json } : {}),
      resolve: (c: MiniBoardCommand) => {
        const r = boardMove(cue, c);
        if ('no' in r) refuse(r.no);
        return {
          move: r.move,
          a11y: { label: r.label, icon: r.icon, ...(r.about ? { about: r.about } : {}) },
          targets: r.targets as MiniTarget[],
          ...(r.travels ? { travels: true } : {}),
        };
      },
    },
  };
}

function made(
  cue: MiniBoardCue,
  play: MiniBoardPlay,
  live: boolean,
  move: () => MiniAnswer,
): MiniBoard {
  const name = (i: number) => cap(cellName(cue, i));
  if (!live) return { cues: { board: cue }, moves: [], name };
  cue.play = JSON.parse(JSON.stringify(play));
  return { cues: { board: cue }, moves: [move()], name };
}

function reasons(n: number, f?: (i: number) => string): MiniBoardWhy | undefined {
  if (!f) return undefined;
  const by = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const w = f(i);
    if (w) by.set(w, [...(by.get(w) ?? []), i]);
  }
  return by.size ? [...by] : undefined;
}

/**
 * Moves from one cell to another, said whole ("e2 to e4") or in two steps
 * ("e2", then "e4"). `move` holds `'$mini.0'` for the piece and `'$mini.1'`
 * for where it goes. Give each piece its `to`, or one `reach` for all.
 */
export function miniTravel(
  o: MiniBoardShape & {
    move: MiniMoveCall;
    pieces: MiniBoardPiece[];
    reach?: number[];
    verb?: string;
    carry?: string;
    noun?: string;
    words?: string[];
    ask?: string;
    cant?: string;
    noFrom?: (i: number) => string;
    noTo?: (i: number) => string;
    notes?: [from: number, to: number, fact: string][];
    icon?: MiniIcon;
  },
): MiniBoard {
  const cue = shapeOf(o);
  const n = boardSize(cue);
  const pieces = o.pieces.filter((p) => !p.to || p.to.length);
  const play: MiniBoardPlay = {
    kind: 'travel',
    move: o.move as Json[],
    pieces,
    reach: o.reach,
    verb: o.verb,
    carry: o.carry,
    noun: o.noun,
    words: o.words,
    ask: o.ask,
    cant: o.cant,
    noFrom: reasons(n, o.noFrom),
    noTo: reasons(n, o.noTo),
    notes: o.notes?.length ? o.notes.slice(0, 100) : undefined,
    icon: o.icon,
  };
  const live = o.live !== false && pieces.length > 0;
  if (live && cue.names === 'numbers') {
    // Only the places in play get numbers, in reading order.
    const used = new Set<number>();
    for (const p of pieces) {
      used.add(p.at);
      for (const t of reachOf(play, p)) used.add(t);
    }
    const at = cue.at ?? [];
    cue.numbered = [...used].sort((a, b) => at[2 * a + 1] - at[2 * b + 1] || at[2 * a] - at[2 * b]);
  }
  return made(cue, play, live, () => {
    // A different example as the board changes, so trials wander.
    let h = 0;
    for (const p of pieces) h = (h * 31 + p.at + 1) % 9973;
    const p = pieces[h % pieces.length];
    const to = reachOf(play, p);
    const eg = to[(h >> 3) % to.length];
    return answer(
      cue,
      'travel',
      `${o.verb ?? 'Move'} ${o.carry ?? `a ${o.noun ?? 'piece'}`}`,
      o.icon ?? 'move',
      `Say where from and to, like “${cellName(cue, p.at)} to ${cellName(cue, eg)}”`,
      { go: [p.at, eg] },
    );
  });
}

/** One thing put on one open cell, such as a stone on "h8". `move` holds `MINI_INPUT`. */
export function miniPut(
  o: MiniBoardShape & {
    move: MiniMoveCall;
    open: (i: number) => boolean;
    does: string;
    label?: string;
    words?: string[];
    cant?: string;
  },
): MiniBoard {
  const cue = shapeOf(o);
  const cells = Array.from({ length: boardSize(cue) }, (_, i) => i).filter(o.open);
  const open = new Set(cells);
  const play: MiniBoardPlay = {
    kind: 'place',
    move: o.move as Json[],
    open: Array.from({ length: boardSize(cue) }, (_, i) => (open.has(i) ? '1' : '0')).join(''),
    does: o.does,
    words: o.words,
    cant: o.cant,
  };
  return made(cue, play, o.live !== false && cells.length > 0, () => {
    const mid = cells[Math.floor(cells.length / 2)];
    const eg = cells[(cells.length * 37) % cells.length];
    return answer(
      cue,
      'place',
      o.label ?? o.does,
      'place',
      `Say a place, like “${cellName(cue, mid)}”`,
      { put: eg },
    );
  });
}

/**
 * Marks on stretches of a `sheetPuzzle` grid, such as "shade row 3, columns 2
 * to 6". Values are single digits. Add `puzzle` from `miniSheet()` for Undo.
 */
export function miniRanges(
  s: Sheet,
  o: MiniBoardShape & {
    tools: MiniBoardTool[];
    lines?: boolean;
    shown?: { value: number; cells: number[] };
  },
): MiniBoard {
  const cue = shapeOf(o);
  const fixed = new Set(s.fixed ?? []);
  const play: MiniBoardPlay = {
    kind: 'paint',
    cells: s.cells.join(''),
    tools: o.tools,
    fixed: fixed.size ? [...fixed] : undefined,
    lines: o.lines ? true : undefined,
    shown: o.shown?.cells.length ? o.shown : undefined,
  };
  return made(cue, play, o.live !== false, () => {
    const cols = cue.cols ?? 1;
    const value = o.tools[0].value;
    const filled = s.cells.filter(Boolean).length;
    const free = s.cells.flatMap((v, i) => (v !== value && !fixed.has(i) ? [i] : []));
    const i = free[(filled * 7) % (free.length || 1)];
    return answer(
      cue,
      'ranges',
      `${o.tools[0].does} squares`,
      'place',
      `Say “${o.tools[0].does.toLowerCase()} row 1, columns 1 to ${Math.min(3, cols)}”`,
      i === undefined ? null : { paint: { value, cells: [i] } },
    );
  });
}

/**
 * Guesses in a cipher kept in a `sheetPuzzle`, where cell `k` holds the letter
 * for `keys[k]` as 1 to 26 and each letter serves one key. Players say "7 is
 * E", "X stands for E", or a whole word.
 */
export function miniCipher(
  s: Sheet,
  o: {
    keys: (string | number)[];
    words: number[][];
    targets?: number[][];
    spans?: number[][];
    other?: boolean;
    numbered?: boolean;
    live?: boolean;
  },
): MiniBoard {
  const play: MiniCipherPlay = {
    kind: 'cipher',
    keys: o.keys.map((k) => `${k}`.toLowerCase()),
    now: s.cells.map((v) => (v ? ABC[v - 1] : '.')).join(''),
    fixed: s.fixed ?? [],
    words: o.words,
    targets: o.targets,
    spans: o.spans,
    other: o.other ? true : undefined,
    numbered: o.numbered ? true : undefined,
  };
  const cue: MiniBoardCue = {};
  return made(cue, play, o.live !== false, () => {
    const open = play.keys.flatMap((_, k) => (play.fixed.includes(k) ? [] : [k]));
    const k = open.find((x) => !guessAt(play, x)) ?? open[0];
    const l = [...ABC].find((x) => !play.now.includes(x) && !cantSet(play, k, x));
    return answer(
      cue,
      'cipher',
      'Guess a letter',
      'word',
      `Say “${keyName(play.keys[k])} is ${(l ?? 'e').toUpperCase()}”`,
      l ? { set: [[k, l]] } : null,
    );
  });
}
