// What the full and mini views share: the shape of the beam and words for it.
import { ORTHO, type PushPos } from 'zolvery';
import { type Beam, bend, FLOWER, type Garden, RISING } from './rules';

export const WAYS = ['up', 'right', 'down', 'left'] as const;

/** The corners of the beam in cells, running on to the wall or edge that stops it. */
export function beamLine(room: Garden, b: Beam): [x: number, y: number][] {
  const line = b.turns.map((c): [number, number] => [
    room.grid.col(c) + 0.5,
    room.grid.row(c) + 0.5,
  ]);
  const [x, y] = line[line.length - 1];
  const [dr, dc] = ORTHO[b.heading];
  line.push([x + dc / 2, y + dr / 2]);
  return line;
}

/** The sides of each mirror's cell that light crosses, one bit per way. */
export function crossings(room: Garden, pos: PushPos, b: Beam): Record<number, number> {
  const out: Record<number, number> = {};
  let way = room.extra.shine;
  for (const c of b.cells) {
    const i = pos.blocks.indexOf(c);
    if (i < 0) continue;
    const next = bend(pos.kinds[i], way);
    out[c] = (out[c] ?? 0) | (1 << ((way + 2) & 3)) | (1 << next);
    way = next;
  }
  return out;
}

export const mirrorArt = (kind: string) => (kind === RISING ? 'mirror-rise' : 'mirror-fall');

/** How a mirror leans. */
export const slant = (kind: string) =>
  kind === RISING ? 'slanting up to the right' : 'slanting down to the right';

export const where = (room: Garden, c: number) =>
  `row ${room.grid.row(c) + 1}, column ${room.grid.col(c) + 1}`;

/** What is on a cell, in words. */
export function describe(room: Garden, pos: PushPos, b: Beam, c: number): string {
  if (room.floor[c] === '#') return 'wall';
  if (c === room.extra.sun) return `sun shining ${WAYS[room.extra.shine]}`;
  const sunny = b.cells.includes(c);
  const flower = room.floor[c] === FLOWER;
  const ground = flower ? (sunny ? 'flower in the sun' : 'flower in the shade') : '';
  const i = pos.blocks.indexOf(c);
  if (i >= 0) {
    return `mirror ${slant(pos.kinds[i])}${sunny ? ', bending the light' : ''}`;
  }
  if (pos.at === c) return flower ? `you on a ${ground}` : sunny ? 'you in the sunlight' : 'you';
  return ground || (sunny ? 'sunlight' : '');
}
