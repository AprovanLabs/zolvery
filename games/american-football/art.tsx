// Pixel players and chalk diagrams.
import { seatColor } from 'zolvery';
import { LINEUP, MID, PLAYS, WIDE } from './plays';

// k ink, c team color, w white, f face.
const TOP = [
  '...kkkk...',
  '..kcccck..',
  '.kccwccck.',
  '.kcccccck.',
  '.kccckkkk.',
  '.kcckffwk.',
  '..kkkkkk..',
  '.kcccccck.',
  'kccwccwcck',
  'kckcccckck',
  'kfkwccwkfk',
  '.kkcccckk.',
  '..kwwwwk..',
];
const OTHER = ['...kkkk...', '..kwwwwk..', '.kwwkkwwk.', '.kwwwwwwk.', '.kwwwkkkk.', '.kwwkffwk.'];
const LEGS = [
  ['..kwkkwk..', '..kck.kck.', '..kkk.kkk.'],
  ['.kwwkkwwk.', '.kck..kck.', 'kkk....kkk'],
  ['...kwwk...', '...kcck...', '...kkkk...'],
];

type Layer = { fill: string; d: string };

function layers(rows: string[], seat: number): Layer[] {
  const fills: Record<string, string> = {
    k: 'var(--z-ink)',
    c: seatColor(seat),
    w: 'var(--z-paper)',
    f: 'var(--z-wood)',
  };
  return Object.keys(fills).map((ch) => {
    let d = '';
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== ch) continue;
        let n = 1;
        while (row[x + n] === ch) n++;
        d += `M${x - 5} ${y - 13}h${n}v1h${-n}z`;
        x += n - 1;
      }
    });
    return { fill: fills[ch], d };
  });
}

const made: Record<number, Layer[]> = {};
function sprite(seat: number, frame: number) {
  const key = seat * 3 + frame;
  let l = made[key];
  if (!l) {
    l = layers([...(seat ? [...OTHER, ...TOP.slice(6)] : TOP), ...LEGS[frame]], seat);
    made[key] = l;
  }
  return l;
}

export function Sprite({ seat, frame }: { seat: number; frame: number }) {
  return (
    <g shapeRendering="crispEdges">
      {sprite(seat, frame).map((l) => (
        <path key={l.fill} d={l.d} fill={l.fill} />
      ))}
    </g>
  );
}

export function Football({
  x,
  y,
  angle,
  size = 1,
}: {
  x: number;
  y: number;
  angle: number;
  size?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${size})`}>
      <path
        d="M-11 0C-7 -9 7 -9 11 0C7 9 -7 9 -11 0Z"
        fill="var(--z-ink)"
        stroke="var(--z-paper)"
        strokeWidth={2}
      />
      <path d="M-4 0h8M-2 -2.5v5M2 -2.5v5" stroke="var(--z-paper)" strokeWidth={1.8} />
    </g>
  );
}

/** A small chalk drawing of a play, running up the card. */
export function Diagram({ play, mirror }: { play: number; mirror: number }) {
  const p = PLAYS[play];
  const at = ([dx, y]: readonly [number, number]) =>
    `${(mirror ? WIDE - y : y).toFixed(1)} ${(22 - Math.min(dx, 22) * 0.95).toFixed(1)}`;
  return (
    <svg className="fb-diagram" viewBox="-1 -2 38 32" aria-hidden="true">
      <path d="M0 22H36" stroke="var(--z-used)" strokeWidth={1.2} />
      {p.routes.map((route, k) => {
        if (!route.length) return null;
        const pts = [LINEUP[k + 1], ...route];
        const [ax, ay] = at(pts[pts.length - 2])
          .split(' ')
          .map(Number);
        const [bx, by] = at(pts[pts.length - 1])
          .split(' ')
          .map(Number);
        const a = Math.atan2(by - ay, bx - ax);
        const head = (o: number) =>
          `${(bx - 3.2 * Math.cos(a + o)).toFixed(1)} ${(by - 3.2 * Math.sin(a + o)).toFixed(1)}`;
        return (
          <path
            key={k}
            d={`M${pts.map(at).join('L')}M${head(0.6)}L${bx} ${by}L${head(-0.6)}`}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={p.kind === 'run' ? 2.6 : 1.7}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        );
      })}
      {LINEUP.map((s, i) => {
        const [x, y] = at(s).split(' ');
        return <circle key={i} cx={x} cy={y} r={1.7} fill="var(--z-ink)" />;
      })}
    </svg>
  );
}

const LOOK_SPOTS = [
  [
    [16, 4],
    [20, 4],
    [6, 6],
    [30, 6],
    [12, 8],
    [24, 8],
    [18, 12],
  ],
  [
    [16, 4],
    [20, 4],
    [6, 7],
    [30, 7],
    [12, 7],
    [24, 5],
    [18, 17],
  ],
  [
    [16, 4],
    [20, 4],
    [6, 13],
    [30, 13],
    [12, 14],
    [24, 11],
    [18, 20],
  ],
];

export function LookDiagram({ look }: { look: number }) {
  return (
    <svg className="fb-diagram" viewBox="-1 -2 38 32" aria-hidden="true">
      <path d="M0 25H36" stroke="var(--z-used)" strokeWidth={1.2} />
      <circle cx={MID} cy={28.5} r={1.7} fill="var(--z-ink)" />
      {LOOK_SPOTS[look].map(([x, d]) => (
        <path
          key={`${x}-${d}`}
          d={`M${x - 1.8} ${23.2 - d}l3.6 3.6m0 -3.6l-3.6 3.6`}
          stroke="var(--z-ink)"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
