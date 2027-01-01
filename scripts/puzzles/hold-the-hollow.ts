// Generates hollows for Hold the Hollow, one set for each table size. A
// hollow is kept when computer keepers win on it about as often as on the
// hand-made hollows these replaced.
import { chokepoints, hexMap, type Landform, makeLandforms, type Random, scatter } from 'zolvery';
import { game } from '../../games/hold-the-hollow/game';
import { type Hollow, hollowOf, start } from '../../games/hold-the-hollow/rules';
import { botTrial, type Trial, vet } from './bank';

interface Shape {
  /** Cells in each row from the top. */
  rows: number[];
  homes: number;
  /** Crags above the bottom row. */
  crags: [number, number];
  /** Fewest and most cells one step from a cottage. */
  doors: [number, number];
  /** Fewest cells where frost can land. */
  band: number;
  /** Fewest and most steps the average frost has to travel. */
  pace: [number, number];
}

const SHAPES: Record<number, Shape> = {
  1: {
    rows: [5, 4, 5, 4, 5],
    homes: 2,
    crags: [1, 3],
    doors: [3, 5],
    band: 11,
    pace: [2.85, 3.15],
  },
  2: { rows: [5, 6, 5, 6, 5], homes: 2, crags: [2, 4], doors: [4, 6], band: 14, pace: [3, 3.25] },
  3: { rows: [7, 6, 7, 6, 7], homes: 3, crags: [2, 4], doors: [5, 7], band: 16, pace: [2.95, 3.2] },
};

const crag = (more: Partial<Landform<string>>): Landform<string> => ({
  kind: '#',
  size: 1,
  ...more,
});

function makeHollow(seats: number, random: Random): string | null {
  const shape = SHAPES[seats];
  const { hex } = hexMap(shape.rows.map((w) => '.'.repeat(w)));
  const low = shape.rows.length - 1;
  const row = (r: number) => hex.cells.filter((i) => hex.row(i) === r);
  const x = (i: number) => 2 * hex.col(i) + hex.row(i);
  const mid = Math.max(...shape.rows) - 1;

  // Cottages sit in the bottom row, and now and then one sits a row higher.
  const raised = random.next() < 0.5 ? random.pick(row(low - 1)) : -1;
  const homes = scatter(random, shape.homes - (raised < 0 ? 0 : 1), {
    from: row(low),
    gap: 2,
    apart: hex.distance,
    taken: raised < 0 ? [] : [raised],
  });
  if (raised >= 0) homes.push(raised);
  if (homes.length < shape.homes) return null;
  const lean = homes.reduce((a, i) => a + x(i) - mid, 0) / homes.length;
  if (Math.abs(lean) > 2) return null;

  const near = (i: number) => Math.min(...homes.map((h) => hex.distance(h, i)));
  // Crags fill the rest of the bottom row, but for the odd yard beside a cottage.
  const base = row(low).filter((i) => !homes.includes(i));
  const yards = base.filter((i) =>
    homes.some((h) => hex.row(h) === low && hex.distance(h, i) === 1),
  );
  if (yards.length && random.next() < 0.4) base.splice(base.indexOf(random.pick(yards)), 1);
  const cover = random.int(...shape.crags);
  const style = random.int(0, 2);
  const forms: Landform<string>[] =
    style === 0
      ? [crag({ cover })]
      : style === 1
        ? [crag({ shape: 'ridge', size: [2, 3], cover, edge: 0.6, wander: 0.2 })]
        : [crag({ shape: 'ridge', size: 3, gaps: 1, lay: 'across' }), crag({ cover: cover - 2 })];
  const made = makeLandforms(random, hex, {
    ground: '.',
    taken: base,
    forms: forms.filter((f) => f.cover! > 0 || f.cover === undefined),
    // Crags stand in the frost's way, clear of the top row and of each doorstep.
    fits: (i) => hex.row(i) > 0 && hex.row(i) < low && near(i) > 1,
  });
  if (!made) return null;
  const tiles = made.tiles.slice();
  for (const i of base) tiles[i] = '#';
  for (const i of homes) tiles[i] = 'C';
  const write = () =>
    shape.rows
      .map((_, r) =>
        row(r)
          .map((i) => tiles[i])
          .join(''),
      )
      .join('/');

  const m = hollowOf(write());
  if (!fits(m, shape)) return null;

  // Keepers start spread across the lower half, within reach of the first frost.
  const first = m.hex.cells.filter((i) => m.far[i] >= 2 && m.far[i] <= 3);
  const spots = m.hex.cells.filter(
    (i) =>
      m.far[i] >= 1 &&
      m.far[i] <= (seats === 3 ? 1 : 2) &&
      m.near[i].length >= 3 &&
      m.hex.row(i) >= 2 &&
      m.hex.row(i) < low &&
      first.filter((j) => m.hex.distance(i, j) <= 3).length >= Math.min(6, first.length),
  );
  const starts = scatter(random, seats, { from: spots, gap: 2, apart: m.hex.distance });
  if (starts.length < seats) return null;
  for (const i of starts) tiles[hex.at(m.hex.row(i), m.hex.col(i))] = 'k';
  return write();
}

function fits(m: Hollow, shape: Shape) {
  const at = (d: number) => m.hex.cells.filter((i) => m.far[i] === d).length;
  const doors = at(1);
  if (doors < shape.doors[0] || doors > shape.doors[1]) return false;
  const band = at(2) + at(3) + at(4);
  if (band < shape.band || at(2) + at(3) < shape.band / 2) return false;
  // Frost arrives at about the usual pace.
  const pace = (2 * at(2) + 3 * at(3) + 4 * at(4)) / band;
  if (pace < shape.pace[0] || pace > shape.pace[1]) return false;
  if (Math.max(...m.far) > 5 || at(5) > 2) return false;
  // No crag shuts a corner away behind a single cell.
  if (chokepoints(m.hex, (i) => !m.home[i], { least: 2 }).length) return false;
  // Every cottage draws a fair share of the frost.
  const drawn = m.hex.fill(0);
  for (const i of m.hex.cells) {
    if (m.far[i] < 2 || m.far[i] > 4) continue;
    let j = i;
    while (!m.home[j]) j = m.next[j];
    drawn[j]++;
  }
  return m.homes.every((h) => drawn[h] >= Math.floor((band / shape.homes) * 0.5));
}

/**
 * How many nights in ten are hard at each table size. `vet` keeps one range
 * for every group, and these shares put the old hollows near its middle.
 */
const HARD: Record<string, number> = { '1': 7, '2': 5, '3': 8 };
const GROUPS = Object.keys(HARD);

/** Plays a mix of medium and hard nights. */
function trial(group: string): Trial {
  const seats = Number(group);
  const [medium, hard] = ['medium', 'hard'].map((level) =>
    botTrial(game, {
      seats,
      settings: { level },
      setup: (map, _, { random }) => start(seats, level, random, map),
    }),
  );
  return (map, seed) => {
    // Spreads the hard nights evenly through the run.
    const k = (Number(seed.split('-')[1]) * 3) % 10;
    return (k < HARD[group] ? hard : medium)(map, seed);
  };
}

const flip = (map: string) =>
  map
    .split('/')
    .map((r) => [...r].reverse().join(''))
    .join('/');

await vet('hold-the-hollow', {
  groups: GROUPS,
  count: 20,
  make: (group, random) => makeHollow(Number(group), random),
  same: (map) => [map, flip(map)].sort()[0],
  trial: Object.fromEntries(GROUPS.map((g) => [g, trial(g)])),
  games: 120,
  keep: [0.64, 0.76],
});
