import { defineMini, miniPush, type PushPos, type PushPuzzle, type Steps } from 'zolvery';
import { beamLine, mirrorArt, slant, WAYS } from './look';
import { type Beam, beam, board, FLOWER, type Garden } from './rules';

const seen = new WeakMap<PushPos, Beam>();
function light(room: Garden, pos: PushPos): Beam {
  let b = seen.get(pos);
  if (!b) {
    b = beam(room, pos);
    seen.set(pos, b);
  }
  return b;
}

const tally = (room: Garden, pos: PushPos) =>
  `${light(room, pos).lit.length} of ${room.extra.flowers.length} flowers in the sun`;
const where = (room: Garden, c: number) =>
  `row ${room.grid.row(c) + 1}, column ${room.grid.col(c) + 1}`;

/** The way the light goes along each stretch. */
function route(room: Garden, pos: PushPos): string {
  const line = beamLine(room, light(room, pos));
  const ways = line.slice(1).map(([x, y], i) => {
    const dx = x - line[i][0];
    const dy = y - line[i][1];
    return dy < 0 ? 'up' : dx > 0 ? 'right' : dy > 0 ? 'down' : 'left';
  });
  return ways
    .filter((w, i) => w !== ways[i - 1])
    .slice(0, 7)
    .join(', then ');
}

const view = miniPush(board, {
  label: 'Garden',
  prompt: 'Push mirrors to light every flower',
  score: (room, pos) => `${light(room, pos).lit.length}/${room.extra.flowers.length}`,
  a11y: (room, pos) =>
    `${tally(room, pos)}. You stand at ${where(room, pos.at)}. Light from ${where(room, room.extra.sun)} goes ${route(room, pos)}`,
  walker: (facing) => ({ art: `walker-${WAYS[facing]}` }),
  name: ({ kind }) => `mirror ${slant(kind)}`,
  block: ({ cell, kind }, pos, room) => ({
    art: mirrorArt(kind),
    a11y: {
      label: `mirror ${slant(kind)}`,
      thing: mirrorArt(kind),
      about: [light(room, pos).cells.includes(cell) && 'bends the light'],
    },
  }),
  floor: ({ cell, floor }, pos, room) => {
    if (floor === '#') return { tint: 'gray', a11y: { label: 'wall', about: ['stops the light'] } };
    if (cell === room.extra.sun)
      return {
        piece: {
          art: 'sun',
          a11y: { label: `sun shining ${WAYS[room.extra.shine]}`, thing: 'sun' },
        },
      };
    const sunny = light(room, pos).cells.includes(cell);
    if (floor === FLOWER) {
      const open = light(room, pos).lit.includes(cell);
      return open
        ? { tint: 'hold', art: 'bloom', a11y: { label: 'flower in the sun', thing: 'bloom' } }
        : { art: 'bud', a11y: { label: 'flower in the shade', thing: 'bud' } };
    }
    return sunny
      ? { tint: 'hold', a11y: { label: 'sunlight', about: ['the beam crosses here'] } }
      : null;
  },
  about: (room, before, after) => {
    if (!board.shifted(room, before, after)) return [];
    const changed = light(room, before).lit.length !== light(room, after).lit.length;
    return [
      changed && !board.won(room, after) && `leaves ${tally(room, after)}`,
      `light goes ${route(room, after)}`,
    ];
  },
});

export default defineMini<PushPuzzle & Steps<number>>({
  accent: 'rose',
  watch: false,
  things: {
    sun: { label: 'sun', about: ['shines one beam and never moves'], aliases: ['light'] },
    bud: {
      label: 'flower in the shade',
      about: ['needs sunlight', 'mirrors stay off it'],
      aliases: ['bud', 'flower'],
    },
    bloom: {
      label: 'flower in the sun',
      about: ['open in the light'],
      aliases: ['bloom', 'lit flower'],
    },
    'mirror-rise': {
      label: 'mirror slanting up to the right',
      about: ['shaped like a forward slash'],
      aliases: ['mirror', 'forward slash'],
    },
    'mirror-fall': {
      label: 'mirror slanting down to the right',
      about: ['shaped like a backslash'],
      aliases: ['mirror', 'backslash'],
    },
  },
  view(s, ctx) {
    const shown = view(s, ctx);
    // Say what the light beneath the walker is.
    const part = shown.parts[0];
    if ('grid' in part) {
      const cell = part.grid.cells[board.now(s, s.steps).at];
      if (cell?.tint) cell.a11y = { about: ['the beam crosses here'] };
    }
    return shown;
  },
});
