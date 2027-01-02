// Generates islands of 25 fields for Crooked Front, each with a four-field
// shore along its southern edge. An island is kept when wardens win on it
// about as often as on the hand-drawn island these replaced.
import { type Game, generate, hexMap, type IslandShape, makeIsland, type Random } from 'zolvery';
import { game } from '../../games/crooked-front/game';
import { FIELDS, type Isle, isleOf, mirror, SHORE, WILDS } from '../../games/crooked-front/island';
import { type State, setup } from '../../games/crooked-front/rules';
import { botTrial, vet } from './bank';

/** The sea an island grows in. Its bottom row holds only the shore. */
const WATER = ['.......', '......', '.......', '......', '.......', '......'];
const SEAS = ['....~~~', '~....~~', '~~....~', '~~~....'].map((shore) => {
  const rows = [...WATER, shore];
  const { hex } = hexMap(rows, '~');
  return { rows, hex, keep: hex.cells.slice(-SHORE) };
});

/** Writes cells of a sea as rows of `.` for land and `~` for water. */
function write(sea: (typeof SEAS)[number], cells: readonly number[]): string {
  let c = 0;
  return sea.rows
    .map((row) => [...row].map((m) => (m === '.' && cells.includes(c++) ? '.' : '~')).join(''))
    .join('/');
}

/** Whether an island gives the wardens a fair way north. */
function fair({ hex, near, wilds, far, neck }: Isle): boolean {
  if (hex.size !== FIELDS || wilds.some((c) => far[c] < 1)) return false;
  // Wider islands leave fields too small to tap on a phone.
  const across = hex.cells.map((c) => 2 * hex.col(c) + hex.row(c));
  if (Math.max(...across) - Math.min(...across) > 10) return false;
  const front = wilds.filter((c) => far[c] === 1).length;
  if (front < 4 || front > 5 || Math.max(...far) > 7) return false;
  // A neck may hold a peninsula, never half the island or the way off the shore.
  if (wilds.some((c) => neck[c] > 8 || (neck[c] > 1 && far[c] < 3))) return false;
  // A thin coast gives fields away and a solid one gives none.
  let links = 0;
  for (const c of wilds) for (const j of near[c]) if (j < WILDS) links++;
  const each = links / WILDS;
  return each >= 3.7 && each <= 4.3;
}

/** Each outline and the fewest fields that should hang on its narrowest pass. */
const SHAPES: [IslandShape, number][] = [
  ['neck', 4],
  ['neck', 4],
  ['cape', 2],
  ['bay', 0],
  ['bay', 0],
  ['round', 0],
];

function make(_: string, random: Random): string | null {
  const [shape, want] = random.pick(SHAPES);
  return generate<string | null>(random, {
    tries: 40,
    make: (r) => {
      const sea = r.pick(SEAS);
      const cells = makeIsland(r, sea.hex, { size: FIELDS, shape, keep: sea.keep });
      return cells && write(sea, cells);
    },
    playable: (coast) => {
      const isle = isleOf(coast!);
      return fair(isle) && Math.max(...isle.neck) >= want;
    },
    fallback: null,
  });
}

// `botTrial` is typed for games whose view is their whole state.
const played = game as unknown as Game<State>;
const tables = [4, 5, 6].map((seats) =>
  botTrial(played, {
    seats,
    setup: (coast, _, { settings, random }) => setup(seats, settings, random, coast),
    score: (_, s) => (s.winner === 'warden' ? 1 : 0),
  }),
);

await vet('crooked-front', {
  count: 80,
  make,
  same: (coast) => [coast, mirror(coast)].sort()[0],
  // Takes turns among the table sizes.
  trial: (coast, seed) => tables[Number(seed.split('-')[1]) % tables.length](coast, seed),
  games: 240,
  keep: [0.48, 0.6],
});
