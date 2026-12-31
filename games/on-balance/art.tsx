// Small scenes of the ways across the valley, in the order of `ROUTES`.
import type { Role } from './rules';

const tree = (x: number, y: number, h: number) => [
  `lM${x} ${y}v${-h * 0.3}`,
  `pM${x} ${y - h}l${h * 0.3} ${h * 0.72}h${-h * 0.6}z`,
];
const water = 'wM6 46h108v16H6z';

/** Each layer starts with its paint: p paper, a accent, w water, k ink, l line, d dashes. */
const SCENES: string[][] = [
  // Ford: stepping stones across a stream.
  [
    'wM6 30h108v32H6z',
    'pM6 30h30q-6 8 4 14t-8 18H6z',
    'pM114 30H92q4 10-6 16t4 16h24z',
    'pM44 40a7 4 0 1 0 14 0a7 4 0 1 0-14 0z',
    'pM56 52a8 4.5 0 1 0 16 0a8 4.5 0 1 0-16 0z',
    'pM68 39a7 4 0 1 0 14 0a7 4 0 1 0-14 0z',
    'lM24 34V14M100 34V14M24 17q38 14 76 0',
  ],
  // Ridge: a track climbing a peak.
  [
    'pM50 62l32-40 32 40z',
    'pM6 62L46 10l40 52z',
    'aM46 10l-12 16 7-3 5 6 5-6 7 3z',
    'dM34 62l18-10-12-8 8-8',
  ],
  // Bridge: an arch over water.
  [
    water,
    'pM8 22h104v34h-16a16 16 0 0 0-32 0h-8a16 16 0 0 0-32 0H8z',
    'lM8 30h104M8 14h104M20 14v8M40 14v8M60 14v8M80 14v8M100 14v8',
  ],
  // Ferry: a boat on a cable.
  [
    water,
    'lM6 14q54 10 108 0M60 19v15',
    'pM44 34h32v8H44z',
    'pM26 42h68l-10 14H36z',
    'lM54 34v8M66 34v8',
  ],
  // Marsh: reeds and a boardwalk.
  [
    'wM6 40h108v22H6z',
    'lM18 50V18M28 50V26M96 48V16M106 52V28M18 50q-8-10-8-18M96 48q-8-10-8-20',
    'kM18 14v10M28 22v9M96 12v10M106 24v9',
    'pM52 40h16l18 22H34z',
    'lM47 47h26M41 54h38',
  ],
  // Woods.
  [...tree(28, 60, 40), ...tree(92, 60, 40), ...tree(60, 62, 56), 'lM6 62h108'],
  // Mill: a house and its wheel.
  [
    'wM60 50h54v12H60z',
    'pM12 62V30l24-18 24 18v32z',
    'lM30 62V46h12v16M6 62h54',
    'pM62 40a20 20 0 1 0 40 0a20 20 0 1 0-40 0z',
    'lM82 20v40M62 40h40M68 26l28 28M96 26L68 54',
    'aM77 40a5 5 0 1 0 10 0a5 5 0 1 0-10 0z',
  ],
  // Causeway: a road running out over the water.
  [
    'wM6 26h108v36H6z',
    'pM54 26h12l34 36H20z',
    'dM60 33v24',
    'lM37 44v-12M83 44v-12',
    'pM94 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0z',
  ],
  // Gorge: cliffs either side of a stream.
  [
    'wM30 62l24-24h12l24 24z',
    'pM6 62V12l22 4 6 16 12 4 4 14-14 12z',
    'pM114 62V8L94 14l-4 14-14 6-4 14 12 14z',
    'lM16 28l8 6M104 30l-8 8',
  ],
  // Meadow: rolling hills and flowers.
  [
    'pM6 62V40q30-22 62-6t46-2v30z',
    'dM44 60q8-10 20-14t4-10',
    'lM22 56v-10M90 57v-9M102 55v-9',
    'aM18 45a4 4 0 1 0 8 0a4 4 0 1 0-8 0z',
    'aM86 47a4 4 0 1 0 8 0a4 4 0 1 0-8 0z',
    'aM98 45a4 4 0 1 0 8 0a4 4 0 1 0-8 0z',
    'pM22 16a7 7 0 1 0 14 0a7 7 0 1 0-14 0z',
  ],
];

const layers = (list: string[]) =>
  list.map((l) => <path key={l} className={l[0]} d={l.slice(1)} />);

export function Scene({ route }: { route: number }) {
  return (
    <svg className="ob-art ob-scene" viewBox="0 0 120 68" aria-hidden="true">
      {layers(SCENES[route])}
    </svg>
  );
}

const EMBLEMS: Record<Role, string[]> = {
  // A covered wagon.
  driver: [
    'pM8 30V18C8 8 16 8 24 8s16 0 16 10v12z',
    'lM18 9v21M30 9v21',
    'aM5 30h38v6H5z',
    'pM8 38a6 6 0 1 0 12 0a6 6 0 1 0-12 0z',
    'pM28 38a6 6 0 1 0 12 0a6 6 0 1 0-12 0z',
  ],
  // A mask.
  wrecker: [
    'pM4 14c8-3 14 1 20 4 6-3 12-7 20-4 1 14-5 21-11 21-4 0-6-4-9-7-3 3-5 7-9 7-6 0-12-7-11-21z',
    'kM10 21c3-1 6 0 8 3-3 2-7 1-8-3zM38 21c-3-1-6 0-8 3 3 2 7 1 8-3z',
  ],
};

export function Emblem({ of }: { of: Role }) {
  return (
    <svg className="ob-art ob-emblem" viewBox="0 0 48 48" aria-hidden="true">
      {layers(EMBLEMS[of])}
    </svg>
  );
}

/** A balance that sinks toward the heavier side. `tilt` is positive when the left is heavier. */
export function Scale({ tilt, left, right }: { tilt: number; left: number; right: number }) {
  const deg = -Math.max(-12, Math.min(12, tilt * 2.5));
  const drop = Math.sin((deg * Math.PI) / 180) * 90;
  const pan = (x: number, y: number, n: number) => (
    <g className="ob-pan" style={{ transform: `translate(${x}px, ${y}px)` }}>
      <path d="M0 0L-30 30M0 0l30 30" />
      <path className="p" d="M-34 30h68q-2 34-34 34t-34-34z" />
      <text y="55" textAnchor="middle">
        {n}
      </text>
    </g>
  );
  return (
    <svg className="ob-art ob-scale" viewBox="0 0 260 112" aria-hidden="true">
      <path d="M130 24v80" />
      <path className="p" d="M108 108l10-10h24l10 10z" />
      <g className="ob-beam" style={{ transform: `rotate(${deg}deg)` }}>
        <path d="M40 24h180" />
      </g>
      {pan(40, 24 - drop, left)}
      {pan(220, 24 + drop, right)}
      <circle className="a" cx="130" cy="24" r="7" />
    </svg>
  );
}
