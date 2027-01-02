// Finds and labels targets for words and paths laid on a board.
import type { MiniPathCue } from '../../mini/areas/path';
import { coordsOf } from '../coords';
import type { LocateArea } from './types';

/** Most outlines drawn for one path. */
const MOST = 6;
/** What the shared labels remember for the first part's rows and columns. */
const AXES = ['0:rc:r', '0:rc:c'];

/** Straight runs of a path on a grid, each as its two ends. Null when a step isn't straight. */
function runs(cells: number[], cols: number): number[][] | null {
  const out: number[][] = [];
  let from = 0;
  for (let k = 1; k < cells.length; k++) {
    const d = cells[k] - cells[k - 1];
    const level =
      Math.abs(d) === 1 && Math.floor(cells[k] / cols) === Math.floor(cells[k - 1] / cols);
    if (!level && Math.abs(d) !== cols) return null;
    if (k + 1 === cells.length || cells[k + 1] - cells[k] !== d) {
      out.push([cells[from], cells[k]]);
      from = k;
    }
  }
  return out;
}

export const path: LocateArea = {
  name: 'path',
  pair({ seen, cues }) {
    const { cells, cols } = cues as MiniPathCue;
    let best = new Map<number, number>();
    seen.groups.forEach((g, k) => {
      if (g.kind !== 'grid' && g.kind !== 'free' && g.kind !== 'places') return;
      if (g.kind === 'grid' && cols && g.cols !== cols) return;
      const here = new Map<number, number>();
      seen.spots.forEach((s, i) => {
        if (s.group === k && /^\d+$/.test(s.id) && Number(s.id) < cells) here.set(Number(s.id), i);
      });
      if (here.size > best.size && here.size >= cells * 0.8) best = here;
    });
    return best.size ? best : null;
  },
  find({ spot, cues }, _a, targets, set) {
    const { cells, cols } = cues as MiniPathCue;
    // Moves that travel keep the shared arrow.
    if (!set || targets.length < 2 || targets.some((t) => t >= cells)) return undefined;
    const at = targets.map((t) => spot(t));
    if (at.some((i) => i === undefined)) return null;
    const spots = at as number[];
    const r = cols ? runs(targets, cols) : null;
    if (r && r.length <= MOST) return { at: r.map((run) => run.map((t) => spot(t)!)) };
    if (spots.length <= MOST) return { at: spots.map((i) => [i]) };
    // Too long to outline whole: its two ends and some cells between.
    const pick = Array.from(
      { length: MOST },
      (_, k) => spots[Math.round((k * (spots.length - 1)) / (MOST - 1))],
    );
    return { at: [...new Set(pick)].map((i) => [i]), partial: true };
  },
  labels(cues) {
    return !!(cues as MiniPathCue).cols;
  },
  coords({ frame, desc, seen, cues }, _base, memory, edges) {
    if (!(cues as MiniPathCue).cols || AXES.every((k) => memory.used.has(k))) return null;
    // No listed move names a place, so ask once for the labels a grid gets.
    for (const k of AXES) memory.used.add(k);
    return coordsOf(frame, desc, seen, memory, edges);
  },
};
