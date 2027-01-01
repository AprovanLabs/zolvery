import { type CSSProperties, useMemo, useRef } from 'react';
import {
  alongPath,
  distanceToPath,
  Figure,
  inPolygon,
  type Point,
  pathLength,
  roundCorners,
  useBoardMotion,
} from 'zolvery';
import { BRIDGE, type Ground, groundOf, inBog, RIVER, SIZE, toRiver, ways } from './land';
import { between, type Day, FLAGS, open, walk } from './walk';

const line = (ps: readonly Point[], close = false) =>
  `M${ps.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${close ? 'Z' : ''}`;

const spot = ([x, y]: Point): CSSProperties => ({
  left: `${(x / SIZE) * 100}%`,
  top: `${(y / SIZE) * 100}%`,
});

/** A steady scatter of marks for one map. */
function marks(g: Ground, stops: readonly Point[]) {
  let seed = stops.reduce((n, [x, y]) => (n * 31 + x * 7 + y) % 100003, 17);
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const free = (p: Point, r: number) =>
    stops.every(([x, y]) => Math.abs(p[0] - x) > r || p[1] < y - r - 12 || p[1] > y + r + 14);
  const gap = (p: Point, q: Point) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const tufts: Point[] = [];
  const reeds: Point[] = [];
  for (let i = 0; i < 500; i++) {
    const p: Point = [Math.round(16 + next() * (SIZE - 32)), Math.round(16 + next() * (SIZE - 32))];
    const bog = g.bogs.find((b) => inPolygon(b, p[0], p[1]));
    if (bog) {
      if (distanceToPath(p, bog) > 14 && free(p, 28) && reeds.every((q) => gap(p, q) > 27))
        reeds.push(p);
    } else if (
      tufts.length < 14 &&
      toRiver(g, p) > 34 &&
      free(p, 40) &&
      g.bogs.every((b) => distanceToPath(p, b) > 18) &&
      tufts.every((q) => gap(p, q) > 60)
    )
      tufts.push(p);
  }
  const ripples: string[] = [];
  const total = pathLength(g.river);
  for (let d = 70, k = 0; d < total - 60; d += 62, k++) {
    const u = d / total;
    const c = alongPath(g.river, u);
    if (g.bridges.some((b) => Math.hypot(b.at[0] - c[0], b.at[1] - c[1]) < 36)) continue;
    const side = k % 2 ? 4 : -4;
    ripples.push(
      line([alongPath(g.river, u - 8 / total, side), alongPath(g.river, u + 8 / total, side)]),
    );
  }
  return {
    tufts: tufts
      .map(([x, y]) => `M${x - 6} ${y - 5}l4 7M${x} ${y - 8}v10M${x + 6} ${y - 5}l-4 7`)
      .join(''),
    // Marsh marks: a clump of rushes standing in a puddle.
    reeds: reeds
      .map(([x, y], i) =>
        i % 3 === 2
          ? `M${x - 9} ${y}h18M${x - 4} ${y + 6}h10`
          : `M${x - 10} ${y + 5}h20M${x - 4} ${y + 11}h9M${x} ${y + 5}v-15M${x - 4} ${y + 5}l-4-10M${x + 4} ${y + 5}l4-10`,
      )
      .join(''),
    ripples: ripples.join(''),
  };
}

function Scenery({ g, stops }: { g: Ground; stops: readonly Point[] }) {
  const m = useMemo(() => marks(g, stops), [g, stops]);
  const river = line(g.river);
  return (
    <g>
      <path className="s-tufts" d={m.tufts} />
      {g.bogs.map((b, i) => (
        <path key={i} className="s-bog" d={line(b, true)} />
      ))}
      <path className="s-reeds" d={m.reeds} />
      <path className="s-bank" d={river} strokeWidth={RIVER + 5} />
      <path className="s-water" d={river} strokeWidth={RIVER} />
      <path className="s-ripples" d={m.ripples} />
      {g.bridges.map(({ at, along }, i) => {
        const turn = (Math.atan2(along[1], along[0]) * 180) / Math.PI;
        const half = RIVER / 2 + 10;
        return (
          <g
            key={i}
            className="s-bridge"
            transform={`translate(${at[0]} ${at[1]}) rotate(${turn})`}
          >
            <rect x={-BRIDGE / 2} y={-half} width={BRIDGE} height={half * 2} rx={3} />
            <path
              d={[-12, -4, 4, 12].map((y) => `M${-BRIDGE / 2 + 4} ${y}h${BRIDGE - 8}`).join('')}
            />
          </g>
        );
      })}
    </g>
  );
}

const WALKER = [
  'wM12 24h6v13h-6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z',
  'bM15 43V32a10 10 0 0 1 20 0v11z',
  'pM25 9a9.5 9.5 0 1 0 .01 0z',
  'kM22 21.5a1.3 1.3 0 1 0 .01 0zM28 21.5a1.3 1.3 0 1 0 .01 0z',
  'bM15 16c0-7 4-11 10-11s10 4 10 11z',
  'sM10 16h30',
];

const HOME = ['pM10 22h28v21H10z', 'kM20 43V32a4 4 0 0 1 8 0v11z', 'bM5 24L24 7l19 17z'];

const CLOTH = 'M-19 -30h40a2 2 0 0 1 1.8 2.9L18 -15l4.8 12.1A2 2 0 0 1 21 0h-40z';

const WAYPOINTS = 8;

export function WalkMap({
  day,
  steps,
  over,
  live,
  aim,
  onAim,
  onPick,
}: {
  day: Day;
  steps: readonly number[];
  over: boolean;
  live: boolean;
  aim: number | null;
  onAim: (stop: number | null) => void;
  onPick: (stop: number) => void;
}) {
  const key = JSON.stringify([day.land, day.stops]);
  const { g, stops, way } = useMemo(() => {
    const g = groundOf(day.land);
    const raw = ways(g, day.stops);
    const smooth = new Map<number, Point[]>();
    const way = (a: number, b: number) => {
      let w = smooth.get(a * 16 + b);
      if (!w) {
        w = roundCorners(raw(a, b), 16, { closed: false, steps: 4 });
        smooth.set(a * 16 + b, w);
      }
      return w;
    };
    return { g, stops: day.stops, way };
  }, [key]);
  const scenery = useMemo(() => <Scenery g={g} stops={stops} />, [g, stops]);

  const w = walk(day, steps);
  const reach = live ? open(day, steps) : [];
  const here = over ? 0 : w.at;
  const trail = steps.map((s, i) => line(way(i ? steps[i - 1] : 0, s))).join('');
  const back = w.at ? line(way(w.at, 0)) : '';

  // The leg the walker just took, for its glide.
  const root = useRef<HTMLDivElement>(null);
  const last = useRef({ from: here, to: here });
  if (last.current.to !== here) last.current = { from: last.current.to, to: here };
  const leg = last.current;
  const moving = leg.from !== leg.to;
  const marksOn = moving
    ? Array.from({ length: WAYPOINTS }, (_, i) =>
        alongPath(way(leg.from, leg.to), (i + 1) / (WAYPOINTS + 1)),
      )
    : Array.from({ length: WAYPOINTS }, () => stops[here]);
  const first = FLAGS + 1;
  useBoardMotion(
    root,
    moving ? [[leg.from, ...marksOn.map((_, i) => first + i), leg.to]] : undefined,
    { together: true },
  );

  const aimed = live && aim !== null && !steps.includes(aim) ? aim : null;
  const preview = aimed ? line(way(w.at, aimed)) : '';

  return (
    <div className="s-map z-grow">
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
      <div className="s-ground" ref={root} role="group" aria-label="Map">
        <svg className="s-land" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          {scenery}
          {back && !aimed && !over && <path className="s-back" d={back} />}
          {trail && (
            <>
              <path className="s-halo" d={over ? trail + back : trail} />
              <path className="s-trail" d={over ? trail + back : trail} />
            </>
          )}
          {preview && (
            <path className="s-ahead" data-far={!reach.includes(aimed!) || undefined} d={preview} />
          )}
        </svg>

        <div className="s-stop s-home" style={spot(stops[0])}>
          <Figure layers={HOME} color="var(--z-ink)" label="Home" className="s-house" />
        </div>

        {stops.slice(1).map((p, i) => {
          const s = i + 1;
          const order = steps.indexOf(s);
          const been = order >= 0;
          const can = reach.includes(s);
          const cost = between(day, w.at, s);
          const state = been ? 'been' : can ? 'open' : 'far';
          const worth = `${day.worth[s]} ${day.worth[s] === 1 ? 'point' : 'points'}`;
          const where = inBog(g, p) ? ' in the bog' : '';
          const label = been
            ? `Flag worth ${worth}${where}, stop ${order + 1}${s === here ? ', you are here' : ''}`
            : over || !live
              ? `Flag worth ${worth}${where}, not visited`
              : `Flag worth ${worth}${where}, ${cost} min away${can ? '' : ', too far'}`;
          return (
            <button
              key={s}
              type="button"
              className="s-stop s-flag"
              style={spot(p)}
              data-state={state}
              data-aim={aimed === s || undefined}
              data-here={s === here || undefined}
              aria-label={label}
              aria-disabled={!live || (!been && !can) || undefined}
              tabIndex={live ? 0 : -1}
              onClick={() => live && onPick(s)}
              onPointerMove={(e) => e.pointerType === 'mouse' && aim !== s && onAim(s)}
              onPointerLeave={() => onAim(null)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && onAim(s)}
              onBlur={() => onAim(null)}
            >
              <span className="s-cloth">
                <svg viewBox="-26 -34 52 44" aria-hidden="true">
                  <path className="s-pole" d="M-19 -32V8" />
                  <path className="s-lift" d={CLOTH} transform="translate(0 4)" />
                  <path className="s-face" d={CLOTH} />
                </svg>
                <b>{day.worth[s]}</b>
              </span>
              {live && !been && <span className="s-cost">{cost} min</span>}
            </button>
          );
        })}

        {[...stops, ...marksOn].map((p, i) => (
          <span key={i} className="s-stand" data-place={i} style={spot(p)}>
            {i === here && <Figure layers={WALKER} color="var(--z-gold)" className="s-walker" />}
          </span>
        ))}
      </div>
    </div>
  );
}
