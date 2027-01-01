// Where everything on the track is drawn. Every row has room for all four stones in one stack.
import { colOf, FINISH, leftward, ROW, rowOf, STONES } from './rules';

export const ROWS = Math.ceil((FINISH + 1) / ROW);
export const STEPS = Array.from({ length: FINISH + 1 }, (_, i) => i);

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The box every stone is drawn in, which is also its size on the track. */
export const STONE_W = 60;
export const STONE_H = 22;
const LEFT = 38;
const CELL = 66;
/** Half the thickness of the path. */
export const PATH = 5;
const GAP = 3;
const TALL = STONES * STONE_H + 2 * PATH + GAP + 5;

/** The track is drawn in a box this size, climbing from the bottom left. */
export const W = LEFT + ROW * CELL + 9;
export const H = ROWS * TALL;

export const xOf = (step: number) => LEFT + colOf(step) * CELL + CELL / 2;
export const groundOf = (row: number) => H - row * TALL - PATH - 1;
export const yOf = (step: number) => groundOf(rowOf(step));
export const PAD = CELL - 12;

/** Where the stone `level` high on `step` rests. */
export const spot = (step: number, level: number): Box => ({
  x: xOf(step) - STONE_W / 2,
  y: yOf(step) - PATH - GAP - (level + 1) * STONE_H,
  w: STONE_W,
  h: STONE_H,
});

/** The path from one step to another, turning at the end of each row. */
export function path(from = 0, to = FINISH) {
  let d = `M${xOf(from)} ${yOf(from)}`;
  for (let s = from + 1; s <= to; s++) {
    if (rowOf(s) === rowOf(s - 1)) {
      d += `H${xOf(s)}`;
      continue;
    }
    const dir = leftward(s) ? 1 : -1;
    const r = 12;
    const x = xOf(s) + dir * (CELL / 2 + 2 - r);
    const sweep = dir > 0 ? 0 : 1;
    d += `H${x}a${r} ${r} 0 0 ${sweep} ${dir * r} ${-r}V${yOf(s) + r}a${r} ${r} 0 0 ${sweep} ${-dir * r} ${-r}H${xOf(s)}`;
  }
  return d;
}

/**
 * Where the leader's tag goes: over a stack, or ahead of one too tall for
 * that. At the end of a row it goes behind, unless `busy` says stones are
 * leaving from there.
 */
export function tagAt(step: number, level: number, busy = false): Box | null {
  const top = spot(step, level);
  const w = 32;
  const h = 18;
  if (level < STONES - 1) return { x: xOf(step) - w / 2, y: top.y - h - 4, w, h };
  const ahead = leftward(step) ? -1 : 1;
  const next = colOf(step) + ahead;
  const end = next < 0 || next >= ROW || step === FINISH;
  if (end && busy) return null;
  const right = (end ? -ahead : ahead) > 0;
  return { x: right ? top.x + top.w + 5 : top.x - w - 5, y: top.y + (top.h - h) / 2, w, h };
}
