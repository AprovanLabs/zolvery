import { useMemo } from 'react';
import {
  Board,
  defineGame,
  type Glide,
  jolt,
  leaders,
  type PadInput,
  Playfield,
  type Point,
  Seats,
  seatColor,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  type Car,
  type Circuit,
  circuit,
  H,
  LENGTH,
  laneOf,
  laneWidth,
  lapOf,
  OFF,
  placeOf,
  RATE,
  start,
  step,
  TOP,
  W,
} from './race';

export const game = defineGame({
  name: 'Slot Cars',
  description: 'Hold on for speed and let go before the bends.',
  seats: [2, 4],
  settings: {
    track: {
      type: 'choice',
      label: 'Track',
      default: 'kidney',
      options: [
        { value: 'kidney', label: 'Valley' },
        { value: 'hook', label: 'Hairpin' },
        { value: 'eight', label: 'Crossover' },
        { value: 'new', label: 'New every race' },
      ],
    },
    laps: {
      type: 'choice',
      label: 'Laps',
      default: '8',
      options: [
        { value: '3', label: '3 laps' },
        { value: '8', label: '8 laps' },
        { value: '15', label: '15 laps' },
      ],
    },
  },
  setup: ({ settings, seats, random }) =>
    start(String(settings.track), Number(settings.laps) || 8, seats, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: (s) =>
    s.over ? { winners: s.winner >= 0 ? [s.winner] : leaders(s.cars.map((c) => c.d)) } : null,
});

const GLIDE: Glide = {
  paths: ['cars.*.d', 'cars.*.slip', 'cars.*.x', 'cars.*.y'],
  jump: 200,
};
const HINT = {
  touch: 'Hold anywhere to speed up. Let go before bends or your car flies off.',
  keys: 'Hold Space or the mouse button to speed up. Let go before bends or your car flies off.',
};
const PLACES = ['1st', '2nd', '3rd', '4th'];
const ROAD = 'var(--z-deep)';
/** A mark of its own on each car's tail. */
const MARKS = [
  'M-17 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0',
  'M-17 -5h10v10h-10z',
  'M-7 0l-10 -6v12z',
  'M-17 -6h3v12h-3zM-10 -6h3v12h-3z',
];

const path = (pts: Point[], close = true) =>
  `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${close ? 'Z' : ''}`;

const SPAN = 120;

function stretch(c: Circuit, from: number, to: number, aside = 0): Point[] {
  const pts: Point[] = [];
  for (let d = from; d <= to; d += 12) {
    const p = c.track.at(d, aside);
    pts.push([p.x, p.y]);
  }
  return pts;
}

/** Stretches of tight bends, to mark with curbs. */
function curbs(c: Circuit) {
  const n = c.limit.length;
  const cell = c.track.length / n;
  const near = (i: number) => c.limit[(i + n) % n] < 400;
  // Short gaps between bends are filled in.
  const tight = (i: number) =>
    near(i) || ([1, 2, 3, 4].some((k) => near(i - k)) && [1, 2, 3, 4].some((k) => near(i + k)));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    if (!tight(i) || tight(i - 1)) continue;
    let j = i;
    while (tight(j) && j < i + n) j++;
    if (j - i > 3) out.push(path(stretch(c, i * cell, j * cell), false));
  }
  return out.join('');
}

function Road({ c, n, part }: { c: Circuit; n: number; part?: boolean }) {
  const wide = n * laneWidth(n) + 16;
  const line = (aside: number) =>
    part
      ? path(stretch(c, c.bridge - SPAN, c.bridge + SPAN, aside), false)
      : path(c.track.points(aside));
  const mid = line(0);
  return (
    <g fill="none" strokeLinejoin="round">
      {part ? (
        <>
          <path d={mid} stroke="var(--z-ink)" strokeWidth={wide + 8} />
          {[-1, 1].map((k) => (
            <path
              key={k}
              d={line(k * (wide / 2 + 2))}
              stroke="var(--z-ink)"
              strokeWidth={12}
              strokeLinecap="round"
            />
          ))}
        </>
      ) : (
        <>
          <path d={curbs(c)} stroke="var(--z-ink)" strokeWidth={wide + 26} />
          <path d={curbs(c)} stroke="var(--z-paper)" strokeWidth={wide + 20} />
          <path
            d={curbs(c)}
            stroke="var(--z-bad)"
            strokeWidth={wide + 20}
            strokeDasharray="16 16"
          />
          <path d={mid} stroke="var(--z-ink)" strokeWidth={wide + 8} />
        </>
      )}
      <path d={mid} stroke={ROAD} strokeWidth={wide} />
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={line(laneOf(i, n))} stroke="var(--z-ink)" strokeWidth={4} />
      ))}
    </g>
  );
}

function Finish({ c, n }: { c: Circuit; n: number }) {
  const p = c.track.at(0);
  const wide = n * laneWidth(n) + 16;
  const rows = Math.round(wide / 12);
  const h = wide / rows;
  return (
    <g transform={`translate(${p.x} ${p.y}) rotate(${(Math.atan2(p.dy, p.dx) * 180) / Math.PI})`}>
      <rect x={-12} y={-wide / 2} width={24} height={wide} fill="var(--z-paper)" />
      {Array.from({ length: rows }, (_, i) => (
        <rect
          key={i}
          x={i % 2 ? 0 : -12}
          y={-wide / 2 + i * h}
          width={12}
          height={h}
          fill="var(--z-ink)"
        />
      ))}
    </g>
  );
}

function Racer({ car, seat, n, c }: { car: Car; seat: number; n: number; c: Circuit }) {
  const p = c.track.at(car.d, laneOf(seat, n));
  const off = car.off > 0;
  let angle = (Math.atan2(p.dy, p.dx) * 180) / Math.PI;
  // The tail swings out around the nose as the car slides.
  const swing = -car.lean * Math.min(1, car.slip) * 38;
  if (off) angle += car.lean * -Math.min(1, (OFF - car.off) / 40) * 200;
  const x = off ? car.x : p.x;
  const y = off ? car.y : p.y;
  const blink = off && car.off < 20 && Math.floor(car.off / 5) % 2 === 0;
  return (
    <g
      data-car={seat}
      data-d={car.d.toFixed(1)}
      data-off={off || undefined}
      transform={`translate(${x} ${y}) rotate(${angle}) scale(${laneWidth(n) / 34})`}
      opacity={blink ? 0.4 : 1}
    >
      <g transform={off ? undefined : `rotate(${swing} 16 0)`}>
        {!off && car.slip > 0.15 && (
          <path
            d="M-30 -10l-16 -3M-30 10l-16 3"
            stroke="var(--z-paper)"
            strokeWidth={4}
            strokeLinecap="round"
            opacity={Math.min(1, car.slip * 1.5)}
          />
        )}
        {!off && car.gas && car.slip <= 0.15 && car.v > 200 && (
          <path
            d="M-32 0h-14"
            stroke="var(--z-paper)"
            strokeWidth={4}
            strokeLinecap="round"
            opacity={0.6}
          />
        )}
        <rect
          x={-24}
          y={-13}
          width={48}
          height={26}
          rx={10}
          fill={seatColor(seat)}
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
        <path
          d="M4 -8q8 8 0 16h-6v-16z"
          fill="var(--z-ink)"
          stroke="var(--z-ink)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <path
          d={MARKS[seat]}
          fill="var(--z-ink)"
          stroke="var(--z-ink)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <path d="M13 0h8" stroke="var(--z-paper)" strokeWidth={5} />
      </g>
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const table = useTable();
  const seat = me ?? 0;
  const run = useRealtime<typeof game>({
    glide: GLIDE,
    holdMs: 900,
    sounds: {
      clatter: (was, now) => {
        const i = now.cars.findIndex((c, k) => c.off > was.cars[k].off);
        return i < 0 ? 0 : i === seat ? 1 : 0.5;
      },
      bump: (was, now) => {
        const [a, b] = [was.cars[seat], now.cars[seat]];
        return a.off > 0 && b.off > 0 ? jolt(a, b, TOP) : 0;
      },
      click: (was, now) => was.cars[seat].off > 0 && now.cars[seat].off === 0,
      ding: (was, now) => {
        const lap = lapOf(now, seat);
        return lap > lapOf(was, seat) && { force: 0.8, pitch: lap === now.laps ? 5 : 0 };
      },
    },
    loops: {
      whirring: (now) => {
        const v = now.cars[seat].v / TOP;
        return v > 0.05 && { force: 0.3 + v * 0.6, pitch: v * 14 - 7 };
      },
      sliding: (now) => {
        const c = now.cars[seat];
        if (c.off > 0) return Math.min(1, Math.hypot(c.vx, c.vy) / 400);
        return c.slip > 0.1 && Math.min(1, c.slip + 0.2);
      },
    },
  });
  const s = run.state;
  const c = circuit(s.track);
  const n = s.cars.length;
  const mine = me ?? 0;
  const road = useMemo(
    () => (
      <g>
        <Road c={c} n={n} />
        <Finish c={c} n={n} />
      </g>
    ),
    [c, n],
  );
  const bridge = useMemo(() => (c.bridge >= 0 ? <Road c={c} n={n} part /> : null), [c, n]);
  const over = (car: Car) =>
    c.bridge >= 0 && (car.off > 0 || Math.abs((car.d % c.track.length) - c.bridge) < SPAN + 60);
  const draw = (top: boolean) =>
    s.cars.map((car, i) =>
      over(car) === top ? <Racer key={i} car={car} seat={i} n={n} c={c} /> : null,
    );
  const lead = s.cars.findIndex((_, i) => placeOf(s, i) === 1);
  const lap = lapOf(s, mine);
  const left = s.laps * c.track.length - s.cars[mine].d;
  const call =
    result || me === null
      ? null
      : s.over
        ? s.winner >= 0
          ? table.say(s.winner, 'win', 'wins')
          : null
        : s.cars[mine].off > 15
          ? 'Off the track'
          : s.laps > 1 && lap === s.laps && left > c.track.length - 500
            ? 'Final lap'
            : null;
  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`${s.laps} laps`}
        compact
        scores={s.cars.map((_, i) => `${lapOf(s, i)}/${s.laps}`)}
        notes={s.cars.map((_, i) => PLACES[placeOf(s, i) - 1])}
        turn={result ? undefined : s.t > 0 ? [lead] : []}
      />
      <Playfield
        width={W}
        height={H}
        label={`Race track. ${s.cars
          .map(
            (_, i) =>
              `${table.name(i)} ${PLACES[placeOf(s, i) - 1]}, lap ${lapOf(s, i)} of ${s.laps}`,
          )
          .join('. ')}`}
        background="var(--z-paper)"
        controls="hold"
        onInput={run.input}
        hint={HINT}
        call={call}
        callSeat={s.over ? s.winner : null}
      >
        {road}
        {draw(false)}
        {bridge}
        {draw(true)}
      </Playfield>
    </Board>
  );
}
