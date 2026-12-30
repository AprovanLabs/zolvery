import { useMemo } from 'react';
import {
  type Ball,
  Board,
  defineGame,
  inPolygon,
  type Point,
  Scorecard,
  Seats,
  type Shot,
  ShotTable,
  Stat,
  Stats,
  Status,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose, wayAhead } from './bot';
import { COURSES, type Course, CUP, ground, H, type Patch, W } from './course';
import { dist, MOST, type Putt, parOf, putt, start, total, totals, winners } from './round';
import './style.css';

const ALL = COURSES.map((_, i) => i);
const strokes = (n: number) => (n === 1 ? '1 stroke' : `${n} strokes`);

export const game = defineGame({
  name: 'Mini Golf',
  description: 'Putt around bumpers, sand, and ponds, and finish in the fewest strokes.',
  seats: [1, 4],
  settings: {
    holes: {
      type: 'choice',
      label: 'Holes',
      default: '5',
      options: [
        { value: '3', label: '3 holes' },
        { value: '5', label: '5 holes' },
        { value: '9', label: 'All 9' },
      ],
    },
  },
  daily: { optional: true, attempts: 1 },
  setup: ({ seats, settings, random, daily }) => {
    const n = daily ? 5 : Number(settings.holes) || 5;
    return start(
      seats,
      random
        .shuffle(ALL)
        .slice(0, n)
        .sort((a, b) => a - b),
    );
  },
  turn: (s) => s.turn,
  moves: {
    putt(s, shot: Shot) {
      putt(s, shot);
    },
  },
  end: (s) => {
    if (!s.over) return null;
    if (s.cards.length > 1) return { winners: winners(s) };
    const t = total(s.cards[0]);
    return { winners: [0], label: `Finished in ${strokes(t)}` };
  },
  bot: (s, { seat, strength, random }) => [
    'putt',
    choose(s.holes[s.at], s.balls[seat]!, strength, random),
  ],
  boards: {
    today: {
      title: "Today's round",
      period: 'day',
      keep: 'first',
      order: 'asc',
      when: (_, f) => f.daily,
      score: (s) => total(s.cards[0]),
    },
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const pts = (list: Point[]) => list.map((p) => p.join(',')).join(' ');
const shape = (list: Point[]) => `M${pts(list).replace(/ /g, 'L')}Z`;
const FILL = { sand: '#f3d58a', water: '#6fb8f0', ice: '#d9f1fa', slope: '#5fb56a' };

function bounds(o: Point[]) {
  const xs = o.map((p) => p[0]);
  const ys = o.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function Ground({ p, c }: { p: Patch; c: Course }) {
  const [x0, y0, x1, y1] = bounds(p.outline);
  const marks: Point[] = [];
  const gap = p.kind === 'slope' ? 70 : p.kind === 'sand' ? 26 : 60;
  for (let y = y0 + gap / 2, row = 0; y < y1; y += gap * 0.8, row++)
    for (let x = x0 + gap / 2 + (row % 2) * (gap / 2); x < x1; x += gap)
      if (
        [
          [0, 0],
          [14, 0],
          [-14, 0],
          [0, 14],
          [0, -14],
        ].every(
          ([u, v]) =>
            inPolygon(p.outline, x + u, y + v) &&
            inPolygon(c.outline, x + u, y + v) &&
            !(
              p.kind === 'slope' &&
              c.patches?.some((q) => q !== p && inPolygon(q.outline, x + u, y + v))
            ),
        )
      )
        marks.push([x, y]);
  const turn = p.push ? (Math.atan2(p.push[1], p.push[0]) * 180) / Math.PI : 0;
  const edged = p.kind === 'sand' || p.kind === 'water';
  return (
    <g>
      <polygon
        points={pts(p.outline)}
        fill={FILL[p.kind]}
        stroke={edged ? 'var(--z-ink)' : 'none'}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      {marks.map(([x, y]) =>
        p.kind === 'sand' ? (
          <circle key={`${x},${y}`} cx={x} cy={y} r={2.5} fill="#c9a04a" />
        ) : (
          <path
            key={`${x},${y}`}
            transform={`translate(${x} ${y}) rotate(${turn})`}
            d={
              p.kind === 'slope'
                ? 'M-6 -11L6 0L-6 11'
                : p.kind === 'water'
                  ? 'M-14 0q7 -8 14 0t14 0'
                  : 'M-12 8L12 -8M-2 12L10 4'
            }
            fill="none"
            stroke="#fff"
            strokeOpacity={p.kind === 'slope' ? 0.7 : 0.9}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </g>
  );
}

function edgeGap(o: Point[], [x, y]: Point) {
  let gap = Infinity;
  o.forEach(([ax, ay], i) => {
    const [bx, by] = o[(i + 1) % o.length];
    const dx = bx - ax;
    const dy = by - ay;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    gap = Math.min(gap, Math.hypot(x - ax - dx * k, y - ay - dy * k));
  });
  return gap;
}

const planted = new Map<Course, number[][]>();
/** Shrubs in the open ground around a course. */
function bushes(c: Course) {
  let list = planted.get(c);
  if (list) return list;
  list = [];
  for (let i = 0; i < 60 && list.length < 9; i++) {
    const x = 30 + ((i * 337) % 840);
    const y = 30 + ((i * 211) % 480);
    const r = 16 + ((i * 7) % 14);
    if (inPolygon(c.outline, x, y) || edgeGap(c.outline, [x, y]) < r + 30) continue;
    if (list.some((b) => Math.hypot(b[0] - x, b[1] - y) < 90)) continue;
    list.push([x, y, r]);
  }
  planted.set(c, list);
  return list;
}

function Green({ c }: { c: Course }) {
  const d = shape(c.outline);
  return (
    <g strokeLinejoin="round">
      <rect x={-10} y={-10} width={W + 20} height={H + 20} rx={24} fill="#dcefd6" />
      {bushes(c).map(([x, y, r]) => (
        <g key={`${x},${y}`}>
          <circle cx={x} cy={y} r={r} fill="#b4dcaa" />
          <path
            d={`M${x - r * 0.5} ${y}a${r * 0.5} ${r * 0.5} 0 0 1 ${r * 0.5} ${-r * 0.5}`}
            fill="none"
            stroke="#dcefd6"
            strokeWidth={5}
            strokeLinecap="round"
          />
        </g>
      ))}
      <path d={d} fill="none" stroke="var(--z-ink)" strokeWidth={26} />
      <path d={d} fill="none" stroke="var(--z-wood)" strokeWidth={18} />
      <clipPath id="golf-green">
        <path d={d} />
      </clipPath>
      <g clipPath="url(#golf-green)">
        <path d={d} fill="#74c67a" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <rect key={i} x={i * 120} y={0} width={60} height={H} fill="#7fcf84" />
        ))}
        {c.patches?.map((p, i) => (
          <Ground key={i} p={p} c={c} />
        ))}
      </g>
      <path d={d} fill="none" stroke="var(--z-ink)" strokeWidth={4} />
      {c.blocks?.map((b, i) => (
        <polygon
          key={i}
          points={pts(b)}
          fill="var(--z-wood)"
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
      ))}
      <rect x={c.tee[0] - 24} y={c.tee[1] - 24} width={48} height={48} rx={8} fill="#4f9f5c" />
      {c.posts?.map((p, i) => (
        <g key={i}>
          <circle
            cx={p.at[0]}
            cy={p.at[1]}
            r={p.r}
            fill="#b9b4ad"
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
          <circle cx={p.at[0] - p.r * 0.2} cy={p.at[1] - p.r * 0.2} r={p.r * 0.45} fill="#d6d2cc" />
        </g>
      ))}
      {c.bumpers?.map((p, i) => (
        <g key={i} stroke="var(--z-ink)" strokeWidth={4}>
          <circle cx={p.at[0]} cy={p.at[1]} r={p.r} fill="#ff7b72" />
          <circle cx={p.at[0]} cy={p.at[1]} r={p.r * 0.5} fill="#fff" strokeWidth={3} />
        </g>
      ))}
      <circle cx={c.cup[0]} cy={c.cup[1]} r={CUP + 3} fill="#4f9f5c" />
      <circle cx={c.cup[0]} cy={c.cup[1]} r={CUP} fill="var(--z-ink)" />
    </g>
  );
}

const FLAG = (
  <g stroke="var(--z-ink)" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round">
    <path d="M0 0V-64" />
    <path d="M0 -64L38 -51L0 -38Z" fill="#ff5a4f" />
  </g>
);

function call(n: number, par: number) {
  if (n === 1) return 'Hole in one!';
  const d = n - par;
  if (d <= -2) return 'Eagle!';
  if (d === -1) return 'Birdie!';
  if (d === 0) return 'Par.';
  return `In for ${n}.`;
}

const versus = (d: number) => (d === 0 ? 'Even par' : d < 0 ? `${-d} under par` : `${d} over par`);

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, (p) => ground(p.hole), {
    speed: 1.2,
    linger: (p) => (p.end === 'in' || p.end === 'out' ? 1.4 : p.end ? 1 : 0.3),
  });
  const { play } = shots;
  const live = table.active && !shots.busy;
  const solo = state.cards.length === 1;
  const hole = play ? play.hole : state.holes[state.at];
  const c = COURSES[hole];
  const index = state.holes.indexOf(hole);
  const seat = play ? play.seat : state.turn;

  const counts = play
    ? play.counts.map((n, i) => (i === seat && shots.landed ? play.strokes : n))
    : state.strokes;
  const sums = play
    ? play.totals.map((n, i) => (i === seat ? n + counts[i] - play.counts[i] : n))
    : totals(state);
  const others = play ? play.others : state.balls.map((b, i) => (i === seat ? null : b));
  const ball = state.balls[state.turn];

  const ahead = useMemo(
    () => (ball ? wayAhead(state.holes[state.at], ball) : null),
    [state.replays.count, state.holes.join()],
  );

  const look = (i: number): Ball =>
    solo ? { name: 'Ball' } : { seat: i, name: `${table.whose(i)} ball` };

  const told = (p: Putt) => {
    const who = solo || table.name(p.seat) === 'You' ? '' : `${table.name(p.seat)}: `;
    if (p.end === 'in') return who + call(p.strokes, COURSES[p.hole].par);
    if (p.end === 'wet') return `${who}Splash! One penalty stroke.`;
    if (p.end === 'out') return `${who}Out of strokes. That counts as ${MOST}.`;
    return '';
  };

  const done = state.over && !shots.busy;
  let hint: string;
  if (play) hint = shots.landed ? told(play) : shots.waiting || 'Rolling…';
  else if (state.over) {
    if (solo) hint = `${versus(total(state.cards[0]) - parOf(state.holes))}.`;
    else {
      const w = winners(state);
      const low = strokes(total(state.cards[w[0]]));
      hint = w.length > 1 ? `Tied on ${low}.` : `${table.say(w[0], 'win', 'wins')} with ${low}.`;
    }
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const last = shots.last;
    let before = last ? told(last) : '';
    if (!before && last && !solo && state.strokes[state.turn] === 0 && state.at > 0) {
      // Another player teed off first, so recall how this one's last hole went.
      const prior = state.holes[state.at - 1];
      const mine = state.replays.recent.findLast((p) => p.hole === prior && p.seat === state.turn);
      if (mine) before = told(mine);
    }
    const left = MOST - state.strokes[state.turn];
    const next =
      left === 1
        ? 'Last stroke on this hole.'
        : state.replays.count < 2 || (!before && state.strokes[state.turn] === 0 && index === 0)
          ? 'Drag back anywhere and let go to putt.'
          : '';
    const lead = solo ? '' : table.turnOf(state.turn);
    hint = [before, lead, next].filter(Boolean).join(' ') || `Stroke ${state.strokes[0] + 1}.`;
  }

  const near = ball && dist(ball, c.cup) < 160;

  return (
    <Board accent="leaf" width={900} className="golf">
      {solo ? (
        <Stats>
          <Stat label="Hole" value={`${index + 1}/${state.holes.length}`} />
          <Stat label="Par" value={c.par} />
          <Stat label="Strokes" value={done ? '–' : counts[0]} />
          <Stat label="Total" value={sums[0]} />
        </Stats>
      ) : (
        <Seats
          compact={state.cards.length > 2}
          turn={shots.lit}
          scores={sums.map((n, i) =>
            done ? (
              n
            ) : (
              <span className="golf-score">
                <small>
                  {i !== seat && !others[i] ? `Done in ${counts[i]}` : strokes(counts[i])}
                </small>
                {n}
              </span>
            ),
          )}
          notes={done ? sums.map((n) => versus(n - parOf(state.holes))) : undefined}
        />
      )}
      {done ? (
        <Scorecard
          className="golf-card"
          columns={solo ? ['Par', 'You'] : ['Par', ...state.cards.map((_, i) => table.name(i))]}
          rows={[
            ...state.holes.map((h, k) => ({
              label: `${k + 1}. ${COURSES[h].name}`,
              value: [COURSES[h].par, ...state.cards.map((card) => card[k])],
            })),
            {
              label: 'Total',
              total: true,
              value: [parOf(state.holes), ...state.cards.map(total)],
            },
          ]}
        />
      ) : (
        <ShotTable
          {...shots.table}
          arena={ground(hole)}
          spots={[ball]}
          gesture="pull"
          guide="path"
          sight={300}
          verb="Putt"
          label={`Hole ${index + 1}, ${c.name}`}
          margin={10}
          tools={
            solo ? undefined : (
              <span className="golf-hole" title={c.name}>
                <b>
                  Hole {index + 1}/{state.holes.length}
                </b>
                Par {c.par}
              </span>
            )
          }
          ball={() => look(seat)}
          ghosts={others.flatMap((at, i) => (at ? [{ at, ball: look(i) }] : []))}
          pins={near && live ? [] : [{ at: c.cup, art: FLAG }]}
          toward={ball && ahead ? [ahead[0] - ball[0], ahead[1] - ball[1]] : undefined}
          power={
            ball && ahead
              ? ground(hole).powerFor(dist(ball, ahead) + (ahead === c.cup ? 60 : 0)) / 1000
              : 0.5
          }
          onShoot={live ? (shot) => send(() => move('putt', shot)) : undefined}
        >
          <Green c={c} />
        </ShotTable>
      )}
      <Status turn={live && !solo && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
