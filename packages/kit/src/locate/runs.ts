// Finds runs of cells on a grid that stand for one thing, such as the squares
// of "7 Across" or of "5 letters down from row 2, column 5".
import type { Target } from './targets';
import type { Sighting } from './wire';
import { placeIn } from './words';

/** A run of cells, from its first to its last. */
export interface Run {
  spots: number[];
  /** The run's first cell as row and column from 1. */
  from: [number, number];
  down: boolean;
  /** Index of its group. */
  group: number;
}

interface Board {
  group: number;
  cols: number;
  rows: number;
  cells: Map<number, number>;
}

const WAY = /\b(across|down)\b/i;
/** A numbered run, such as "7 Across". */
const NAMED = /\b(\d{1,3})[ -](across|down)\b/gi;

const namedIn = (t: string) => [...t.matchAll(NAMED)].map((m) => `${+m[1]} ${m[2].toLowerCase()}`);

function boardsOf(seen: Sighting, groups: number[][]): Board[] {
  return groups.flatMap((g, group) => {
    const { kind, cols } = seen.groups[group];
    if (kind !== 'grid' || cols < 2) return [];
    const cells = new Map<number, number>();
    for (const i of g) if (/^\d+$/.test(seen.spots[i].id)) cells.set(+seen.spots[i].id, i);
    if (cells.size < 4) return [];
    return [{ group, cols, cells, rows: Math.floor(Math.max(...cells.keys()) / cols) + 1 }];
  });
}

const step = (b: Board, k: number, down: boolean, by = 1) => {
  const n = k + (down ? b.cols : 1) * by;
  return n >= 0 && (down || Math.floor(n / b.cols) === Math.floor(k / b.cols)) ? n : -1;
};

const runOf = (b: Board, ks: number[], down: boolean): Run => ({
  spots: ks.map((k) => b.cells.get(k)!),
  from: [Math.floor(ks[0] / b.cols) + 1, (ks[0] % b.cols) + 1],
  down,
  group: b.group,
});

/** Reads runs off the grids on screen. */
export function runsOf(seen: Sighting, groups: number[][]) {
  const boards = boardsOf(seen, groups);
  const label = (b: Board, k: number) => {
    const i = b.cells.get(k);
    return i === undefined ? '' : seen.spots[i].label;
  };

  let named: Map<string, Run | null> | undefined;
  /** The run whose cells all carry one name. */
  const byName = (name: string): Run | null => {
    if (!named) {
      named = new Map();
      for (const b of boards) {
        const of = new Map<string, number[]>();
        for (const k of [...b.cells.keys()].sort((x, y) => x - y))
          for (const n of namedIn(label(b, k))) of.set(n, [...(of.get(n) ?? []), k]);
        for (const [n, ks] of of) {
          const down = n.endsWith('down');
          const whole = ks.length > 1 && ks.every((k, j) => !j || step(b, ks[j - 1], down) === k);
          named.set(n, whole && !named.has(n) ? runOf(b, ks, down) : null);
        }
      }
    }
    return named.get(name) ?? null;
  };

  /** The run that starts at a cell and goes one way. */
  const from = (t: Target): Run | null => {
    const way = /\b(across|down)\b[^,;]*?\b(?:from|at|starting at)\s+row\b/i.exec(t.label)?.[1];
    const p = placeIn(t.label);
    if (!way || !p || !('rc' in p)) return null;
    const down = way.toLowerCase() === 'down';
    const [r, c] = p.rc;
    const long = /\b(\d{1,2})[ -]?(?:letters?|squares?|cells?|spaces?)\b/i.exec(t.label);
    const word = /^([a-z]{2,}),/i.exec(t.label)?.[1];
    const size = long ? +long[1] : word?.length;
    const fits: Run[] = [];
    for (const b of boards) {
      if (r < 1 || c < 1 || c > b.cols || r > b.rows) continue;
      const k = (r - 1) * b.cols + c - 1;
      // The cells have to speak of runs, and this one has to begin one.
      const goes = (n: number) =>
        n >= 0 && b.cells.has(n) && new RegExp(`\\b${way}\\b`, 'i').test(label(b, n));
      if (!goes(k) || goes(step(b, k, down, -1))) continue;
      const ks: number[] = [];
      for (let n = k; goes(n); n = step(b, n, down)) ks.push(n);
      if (ks.length < 2 || (size && size !== ks.length)) continue;
      fits.push(runOf(b, ks, down));
    }
    return fits.length === 1 ? fits[0] : null;
  };

  return {
    any: boards.length > 0,
    /** The run a target stands for. */
    of(t: Target): Run | null {
      if (!boards.length || t.kind !== 'spot' || !WAY.test(t.label)) return null;
      const names = namedIn(t.label);
      if (names.length === 1) return byName(names[0]);
      return from(t);
    },
    /** The one run a move names. */
    in(text: string): Run | null {
      if (!boards.length) return null;
      const names = [...new Set(namedIn(text))];
      return names.length === 1 ? byName(names[0]) : null;
    },
  };
}
