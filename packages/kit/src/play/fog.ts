// Fog of war over the cells of a `grid` or `hexGrid`.
import type { Dir } from './grid';

/** What fog needs of a board: a `grid` or a `hexGrid`. */
export interface FogBoard {
  readonly size: number;
  neighbors(cell: number, dirs?: readonly Dir[]): number[];
}

/**
 * The cells one player has explored, as a short string to keep in state:
 * `1` for each known cell and `0` for each still hidden.
 */
export type Fog = string;

/** Fog over every cell of a board. */
export const fogOver = (board: FogBoard): Fog => '0'.repeat(board.size);

/** Whether `cell` has been explored. */
export const isExplored = (fog: Fog, cell: number) => fog[cell] === '1';

/**
 * `from` and every cell within `reach` steps of it, nearest first. On a
 * `grid`, pass `dirs: ALL_DIRS` for a square of sight.
 */
export function sightFrom(
  board: FogBoard,
  from: number,
  reach: number,
  dirs?: readonly Dir[],
): number[] {
  const out = [from];
  const seen = new Uint8Array(board.size);
  seen[from] = 1;
  let k = 0;
  for (let d = 0; d < reach; d++) {
    const end = out.length;
    for (; k < end; k++)
      for (const j of board.neighbors(out[k], dirs))
        if (!seen[j]) {
          seen[j] = 1;
          out.push(j);
        }
  }
  return out;
}

/** The fog with `cells` explored. Returns the same string when nothing is new. */
export function explore(fog: Fog, cells: readonly number[]): Fog {
  let out: string[] | null = null;
  for (const i of cells) {
    if (fog[i] !== '0') continue;
    if (!out) out = fog.split('');
    out[i] = '1';
  }
  return out ? out.join('') : fog;
}

/**
 * A copy of per-cell values with every hidden cell replaced by `blank`. Use
 * it in `view` so that unexplored ground never reaches a player.
 */
export function hideInFog<T, B>(fog: Fog, values: readonly T[], blank: B): (T | B)[] {
  return values.map((v, i) => (fog[i] === '1' ? v : blank));
}

/**
 * The end of a walked path that stays on explored cells, so that showing a
 * rival's move gives away nothing of where it came from.
 */
export function pathInFog(fog: Fog, path: readonly number[]): number[] {
  let k = path.length;
  while (k > 0 && fog[path[k - 1]] === '1') k--;
  return path.slice(k);
}
