// The parks Biscuit gets lost in. On each map a letter is a
// place, `-` and `|` are the paths between places, and `~` or `*` is scenery
// nobody walks through. A capital letter puts a bench there.

export interface Kind {
  name: string;
  /** How a witness says they were there. */
  at: string;
}

export const KINDS: Record<string, Kind> = {
  a: { name: 'Arbor', at: 'under the arbor' },
  b: { name: 'Bandstand', at: 'at the bandstand' },
  c: { name: 'Cafe', at: 'at the cafe' },
  d: { name: 'Dunes', at: 'on the dunes' },
  f: { name: 'Fountain', at: 'by the fountain' },
  g: { name: 'Gazebo', at: 'in the gazebo' },
  h: { name: 'Hill', at: 'on the hill' },
  k: { name: 'Kiosk', at: 'at the kiosk' },
  l: { name: 'Lawn', at: 'on the lawn' },
  m: { name: 'Maze', at: 'in the maze' },
  o: { name: 'Orchard', at: 'in the orchard' },
  p: { name: 'Pier', at: 'on the pier' },
  r: { name: 'Roses', at: 'in the rose garden' },
  s: { name: 'Swings', at: 'at the swings' },
  t: { name: 'Tower', at: 'by the tower' },
  w: { name: 'Woods', at: 'in the woods' },
};

export interface Park {
  name: string;
  map: string[];
}

const park = (name: string, map: string): Park => ({ name, map: map.split('/') });

/** Small parks for easy cases, middling ones, then large ones. */
export const PARKS: Park[] = [
  // Five or six places.
  park('Mill Green', 'O-l-f/| | |/s-C g'),
  park('Heron Pond', 'w-G  /| |  /l~p-K/|    /R    '),
  park('Quarry Hill', 'h-T  /|    /L-f-m/  |  /  c  '),
  park('Linden Walk', 'a-R-b/|   |/K-l-s'),
  park('Saltmarsh', 'd-P  /|    /k-L-t/    |/    S'),
  park('Clover Common', '  F  /  |  /o-l-S/  |  /  B  '),
  park('Ivy Court', 'r-A-m/| |  /f-G  /  |  /  k  '),
  park('Fox Hollow', 'W-o  /| |  /h-l-C/    |/    s'),
  // Seven places.
  park('Kestrel Park', 't-H-w/| | |/o-l*G/|    /C    '),
  park('Swan Reach', '  p  /  |  /R-l-b/| | |/k-F o'),
  park('Abbey Fields', 'm-a-R/  | |/G-f-l/|    /c    '),
  park('Beacon Point', 'T-d-b/| |  /h-P~ /|    /L-s  '),
  park('Bramble End', 'W-o-h/| |  /s-L* /  |  /  c-F'),
  park('Juniper Row', 'c-K-s/| |  /l-B-r/    |/    m'),
  park('Otter Bend', 'p-G  /  |  /o-l-W/|   |/F   h'),
  park('Copper Beech', 'H   t/|   |/o-L-g/  | |/  f-C'),
  // Eight or nine places.
  park('Kingsmead', 't-H-w/|   |/m-l-O/| |  /A-f  /  |  /  c  '),
  park('Gull Harbor', '  p  /  |  /D-k-l/| | |/s-b~C/| |  /h-T  '),
  park('Elder Park', 'R-a-m/| | |/g-F o/| | |/c-l-W'),
  park('High Tor', 'H-t  /| |  /w-o-G/  | |/S-l-f'),
  park('Lark Meadow', 'o-W-h/| |  /l-b-S/  | |/  F-r'),
  park('Marlow Gardens', 'm-R-a/| | |/F*g-k/| |  /l-c-O'),
  park('Pebble Shore', 'd-P  /|    /k-l-T/  | |/s-C h/    |/    B'),
  park('Thistle Down', 'w   H/|   |/o-l-t/| |  /G-s-c'),
];

export interface Place {
  kind: string;
  row: number;
  col: number;
  bench: boolean;
}

export interface Ground {
  name: string;
  rows: number;
  cols: number;
  places: Place[];
  paths: [number, number][];
  scenery: { row: number; col: number; what: string }[];
  /** Paths on the shortest walk between each pair of places. */
  far: number[][];
  /** How many paths leave each place. */
  exits: number[];
}

/** A park: its number in `PARKS`, or one written out as `<Name_Here>:<map>` with `.` for empty ground. */
export type ParkId = number | string;

export const packPark = (p: Park) =>
  `${p.name.replaceAll(' ', '_')}:${p.map.join('/').replaceAll(' ', '.')}`;

const cache = new Map<ParkId, Ground>();
const KEPT = 64;

/** Reads a written-out park, or throws saying what is wrong with it. */
function unpack(text: string): Park {
  const m = /^([A-Za-z][A-Za-z_'-]{1,23}):([A-Za-z.*~|/-]+)$/.exec(text);
  if (!m) throw new Error('Write a park like: Mill_Green:O-l-f/|.|.|/s-C.g');
  const map = m[2].replaceAll('.', ' ').split('/');
  if (map.length % 2 === 0 || map.length < 3 || map.length > 7 || map.some((r) => r.length !== 5))
    throw new Error('A park is three places wide and two to four tall');
  const spot = (r: number, c: number) => /[a-z]/i.test(map[r]?.[c] ?? ' ');
  const kinds = new Set<string>();
  map.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      let ok = ch === ' ';
      if (r % 2 === 0 && c % 2 === 0) {
        const k = ch.toLowerCase();
        if (spot(r, c)) {
          if (!Object.hasOwn(KINDS, k) || kinds.has(k))
            throw new Error(`The park can't hold the place ${ch}`);
          kinds.add(k);
          ok = true;
        } else ok ||= ch === '~' || ch === '*';
      } else if (r % 2 === 0) ok ||= ch === '-' && spot(r, c - 1) && spot(r, c + 1);
      else if (c % 2 === 0) ok ||= ch === '|' && spot(r - 1, c) && spot(r + 1, c);
      if (!ok) throw new Error(`The park has a stray ${ch}`);
    });
  });
  if (kinds.size < 4 || kinds.size > 9) throw new Error('A park has four to nine places');
  return { name: m[1].replaceAll('_', ' '), map };
}

export function ground(id: ParkId): Ground {
  const known = cache.get(id);
  if (known) return known;
  const { name, map } = typeof id === 'number' ? PARKS[id] : unpack(id);
  const rows = (map.length + 1) / 2;
  const cols = 3;
  const places: Place[] = [];
  const scenery: Ground['scenery'] = [];
  const index: Record<number, number> = {};
  const ch = (r: number, c: number) => map[r]?.[c] ?? ' ';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = ch(2 * r, 2 * c);
      if (x === ' ') continue;
      if (x === '~' || x === '*') {
        scenery.push({ row: r, col: c, what: x === '~' ? 'water' : 'thicket' });
        continue;
      }
      index[r * cols + c] = places.length;
      places.push({ kind: x.toLowerCase(), row: r, col: c, bench: x !== x.toLowerCase() });
    }
  }
  const paths: [number, number][] = [];
  places.forEach((p, i) => {
    if (ch(2 * p.row, 2 * p.col + 1) === '-') paths.push([i, index[p.row * cols + p.col + 1]]);
    if (ch(2 * p.row + 1, 2 * p.col) === '|') paths.push([i, index[(p.row + 1) * cols + p.col]]);
  });
  const n = places.length;
  const far = places.map((_, i) => places.map((_, j): number => (i === j ? 0 : 99)));
  const exits = places.map(() => 0);
  for (const [a, b] of paths) {
    far[a][b] = far[b][a] = 1;
    exits[a]++;
    exits[b]++;
  }
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (far[i][k] + far[k][j] < far[i][j]) far[i][j] = far[i][k] + far[k][j];
  if (typeof id === 'string' && far.some((row) => row.some((d) => d > 9)))
    throw new Error('Every place in a park needs a path to the rest');
  const g = { name, rows, cols, places, paths, scenery, far, exits };
  if (cache.size >= KEPT) cache.delete(cache.keys().next().value!);
  cache.set(id, g);
  return g;
}

/** The places on one shortest walk from a to b. */
export function walk(g: Ground, a: number, b: number): number[] {
  const out = [a];
  while (a !== b) {
    a = g.far[a].findIndex((d, j) => d === 1 && g.far[j][b] === g.far[a][b] - 1);
    out.push(a);
  }
  return out;
}
