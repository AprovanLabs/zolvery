// The rules of Sun on Loan: push mirrors to bend one sunbeam through every flower.
// In board text `r` is a mirror rising to the right like `/`, `f` one falling
// like `\`, `*` a flower, and `^`, `>`, `v`, or `<` the sun shining that way.
// `+` puts the walker on a flower. Mirrors can't be pushed onto flowers.
import { type PushPos, type PushRoom, type PushWay, pushBoard } from 'zolvery';

export const RISING = 'r';
export const FALLING = 'f';
export const FLOWER = '*';
/** The sun, by the way it shines. */
export const SUNS = '^>v<';

/** The way light leaves each mirror, by the way it came in. */
const RISE: readonly PushWay[] = [1, 0, 3, 2];
const FALL: readonly PushWay[] = [3, 2, 1, 0];

export const bend = (kind: string, way: PushWay): PushWay => (kind === RISING ? RISE : FALL)[way];

export interface Light {
  sun: number;
  shine: PushWay;
  flowers: number[];
}

export type Garden = PushRoom<Light>;

export interface Beam {
  /** Every cell the light crosses, in order, mirrors included. */
  cells: number[];
  /** The sun, each mirror that bends the light, and the last cell it reaches. */
  turns: number[];
  /** The way the light travels at its end. */
  heading: PushWay;
  /** Mirrors that bend the light. */
  used: number[];
  /** Flowers in the light. */
  lit: number[];
}

export function beam(room: Garden, pos: PushPos): Beam {
  const { sun, shine } = room.extra;
  const out: Beam = { cells: [], turns: [sun], heading: shine, used: [], lit: [] };
  let c = sun;
  // A beam crosses a cell at most twice.
  for (let n = 0; n < room.size * 2; n++) {
    const to = room.next(c, out.heading);
    if (room.solid(to)) break;
    c = to;
    out.cells.push(c);
    const i = pos.blocks.indexOf(c);
    if (i < 0) {
      if (room.floor[c] === FLOWER && !out.lit.includes(c)) out.lit.push(c);
    } else {
      out.heading = bend(pos.kinds[i], out.heading);
      out.turns.push(c);
      if (!out.used.includes(i)) out.used.push(i);
    }
  }
  if (out.turns[out.turns.length - 1] !== c) out.turns.push(c);
  return out;
}

function read(text: string, room: Garden): Light {
  if (text) throw new Error('This board takes nothing after its rows');
  let sun = -1;
  for (const c of room.grid.cells) {
    if (!SUNS.includes(room.floor[c])) continue;
    if (sun >= 0) throw new Error('A garden has one sun');
    sun = c;
  }
  if (sun < 0) throw new Error('Add a sun with ^, >, v, or <');
  const flowers = room.cells(FLOWER);
  if (!flowers.length) throw new Error('Add flowers with *');
  if (!room.start.blocks.length) throw new Error('Add mirrors with r and f');
  return { sun, shine: SUNS.indexOf(room.floor[sun]), flowers };
}

export const board = pushBoard<Light>({
  blocks: RISING + FALLING,
  floors: FLOWER,
  solid: SUNS,
  stacked: { '+': `@${FLOWER}` },
  extra: read,
  enter: (room, _at, _i, to) => room.floor[to] !== FLOWER,
  won: (room, pos) => beam(room, pos).lit.length === room.extra.flowers.length,
});
