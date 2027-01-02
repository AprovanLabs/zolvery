// A field is a pushing board where `#` is a hedge, `s` the sheep, and `b` a
// hay bale. The number after the board is the size the pen must have.
import { flood, type PushPos, type PushRoom, pushBoard } from 'zolvery';

export interface Goal {
  sheep: number;
  /** Squares the pen must hold, the sheep's included. */
  size: number;
}
export type Field = PushRoom<Goal>;

export interface Pen {
  /** Every square the sheep can reach, its own first. */
  cells: number[];
  /** Whether the dog stands inside. */
  inside: boolean;
}

const pens = new WeakMap<PushPos, Pen>();

export function pen(f: Field, p: PushPos): Pen {
  let found = pens.get(p);
  if (!found) {
    const taken = new Uint8Array(f.size);
    for (const b of p.blocks) taken[b] = 1;
    const { sheep } = f.extra;
    const cells = [sheep, ...flood(f.grid, sheep, (c) => !taken[c] && !f.solid(c))];
    found = { cells, inside: cells.includes(p.at) };
    pens.set(p, found);
  }
  return found;
}

export const board = pushBoard<Goal>({
  floors: '',
  solid: 's',
  extra(text, f) {
    const sheep = f.cells('s');
    if (sheep.length !== 1) throw new Error('A field has one sheep, written s');
    const size = Number(text);
    if (!/^\d+$/.test(text) || size < 2 || size > 40)
      throw new Error('After the field, write the size of the pen, from 2 to 40');
    return { sheep: sheep[0], size };
  },
  won(f, p) {
    const { cells, inside } = pen(f, p);
    return !inside && cells.length === f.extra.size;
  },
});

const plural = (n: number) => `${n} square${n === 1 ? '' : 's'}`;

/** How the pen stands, in a few words. */
export function verdict(f: Field, p: PushPos): string {
  const { cells, inside } = pen(f, p);
  const off = cells.length - f.extra.size;
  if (off === 0) return inside ? 'The right size, but your dog is inside.' : 'Just enough grass!';
  if (off < 0) return `Too small by ${plural(-off)}.`;
  return `${plural(off)} too many.`;
}
