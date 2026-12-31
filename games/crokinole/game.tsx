import {
  type Arena,
  type Ball,
  BallIcon,
  Board,
  defineGame,
  type Point,
  Seats,
  ShotTable,
  SIDE_WINS,
  type Spots,
  Status,
  seatColor,
  TableBar,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  atNear,
  BOARD,
  C,
  EDGE,
  type Flick,
  flick,
  foes,
  fromMid,
  fromQuarter,
  homeOf,
  INNER,
  LINE,
  MID,
  MIDDLE,
  members,
  nextDisc,
  outcome,
  type Play,
  POST,
  POSTS,
  paceOf,
  R,
  reachOf,
  SPAN,
  seatAt,
  share,
  sideAt,
  sideOf,
  spotAt,
  start,
  type Tally,
  tally,
  teamOf,
  turnOf,
  worth,
} from './board';
import { choose, opening } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Crokinole',
  description: 'Flick discs toward the center and knock your opponents off the board.',
  seats: [2, 4],
  settings: {
    goal: {
      type: 'choice',
      label: 'Play to',
      default: '50',
      options: [
        { value: '30', label: '30 points' },
        { value: '50', label: '50 points' },
        { value: '100', label: '100 points' },
      ],
    },
  },
  setup: ({ settings, seats, random }) => start(Number(settings.goal) || 50, seats, random),
  turn: turnOf,
  moves: {
    flick(s, shot: Flick, { random }) {
      flick(s, shot, random);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['flick', choose(s, strength, random)],
  boards: { wins: SIDE_WINS },
});

const MARGIN = 16;
const RANGE: [number, number] = [0.16, 0.84];
/** A narrower span for the care an open shot takes. */
const OPEN_RANGE: [number, number] = [0.2, 0.7];
const WOOD = '#f8e6c8';
const GRAIN = '#8a5a3c';

/** The board as the guide sees it, stopping at the ditch. */
const SEEN: Arena = {
  ...BOARD,
  cast(spots, body, x, y, from) {
    const c = BOARD.cast(spots, body, x, y, from);
    const o = from ?? spots[body];
    if (!o || fromMid(c.at) <= EDGE) return c;
    const l = Math.hypot(x, y) || 1;
    const ux = x / l;
    const uy = y / l;
    const b = (o[0] - C) * ux + (o[1] - C) * uy;
    const far = fromMid(o);
    const d = Math.max(0, -b + Math.sqrt(Math.max(0, b * b - far * far + EDGE * EDGE)));
    return {
      at: [o[0] + ux * d, o[1] + uy * d],
      distance: d,
      body: -1,
      hole: -1,
      normal: [-ux, -uy],
    };
  },
};

const arcOf = (quarter: number) => {
  const pts: string[] = [];
  for (let at = -SPAN; at <= SPAN; at += 10) pts.push(spotAt(quarter, at).join(' '));
  return `M${pts.join('L')}`;
};

function Ground({ seats, quarter, live }: { seats: number; quarter: number; live: boolean }) {
  const ring = (r: number, fill: string) => (
    <circle cx={C} cy={C} r={r} fill={fill} stroke={GRAIN} strokeWidth={4} />
  );
  const k = Math.SQRT1_2;
  return (
    <g>
      <circle cx={C} cy={C} r={C + MARGIN - 4} fill={GRAIN} stroke="var(--z-ink)" strokeWidth={7} />
      <circle cx={C} cy={C} r={EDGE + 18} fill="#5a3a26" stroke="var(--z-ink)" strokeWidth={4} />
      <circle cx={C} cy={C} r={EDGE} fill={WOOD} stroke="var(--z-ink)" strokeWidth={4} />
      {ring(LINE, '#f5ddb6')}
      {ring(MIDDLE, '#f0d2a3')}
      {ring(INNER, '#eac690')}
      {[1, -1].flatMap((sx) =>
        [1, -1].map((sy) => (
          <line
            key={`${sx}${sy}`}
            x1={C + sx * k * MIDDLE}
            y1={C + sy * k * MIDDLE}
            x2={C + sx * k * LINE}
            y2={C + sy * k * LINE}
            stroke={GRAIN}
            strokeWidth={5}
          />
        )),
      )}
      {[0, 1, 2, 3].map((q) => {
        if (seatAt(seats, q) < 0) return null;
        const on = q === quarter;
        return (
          <path
            key={q}
            d={arcOf(q)}
            fill="none"
            stroke={seatColor(sideAt(seats, q))}
            strokeOpacity={on ? 1 : 0.45}
            strokeWidth={on && live ? 18 : 12}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
      {live && (
        <path
          d={arcOf(quarter)}
          fill="none"
          stroke="var(--z-ink)"
          strokeOpacity={0.5}
          strokeWidth={4}
          strokeDasharray="2 16"
          strokeLinecap="round"
        />
      )}
      <circle cx={C} cy={C} r={30} fill="#5a3a26" stroke="var(--z-ink)" strokeWidth={5} />
      <circle cx={C} cy={C} r={18} fill="var(--z-ink)" />
      {POSTS.map(([x, y]) => (
        <circle
          key={`${x},${y}`}
          cx={x}
          cy={y}
          r={POST + 2}
          fill="var(--z-ink)"
          stroke={WOOD}
          strokeWidth={3}
        />
      ))}
    </g>
  );
}

const ZONES: [number, number][] = [
  [15, 100],
  [10, (INNER + MIDDLE) / 2],
  [5, (MIDDLE + LINE) / 2],
];

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, BOARD, {
    speed: 1.25,
    linger: (p) => (p.tally ? 3 : p.foul || p.twenties.length ? 1.3 : 0.6),
  });
  const { play, clip } = shots;
  const live = table.active && !shots.busy;
  const n = state.seats;
  const seat = turnOf(state);
  const quarter = play ? play.quarter : state.quarter;
  const home = homeOf(n, table.bottom);
  const alone = !table.shared && table.name(table.bottom) === 'You';

  const scores = play ? play.scores.slice() : state.scores;
  if (play?.tally && shots.landed) scores[play.tally.side] += play.tally.points;
  const left = play ? play.left.map((v, i) => (i === play.seat ? v - 1 : v)) : state.left;
  const sunk = play ? play.sunk.slice() : state.sunk;
  if (play && clip)
    for (const d of clip.drops)
      if (d.t <= shots.t && play.twenties.includes(d.body)) sunk[sideOf(d.body)]++;

  const body = state.over ? 0 : nextDisc(state);
  // Known before the last shot finishes playing, since the aim starts over then.
  const plan = table.active && !state.over ? opening(state) : null;
  const origin = plan ? spotAt(state.quarter, plan.at) : null;
  const spots = origin ? state.spots.map((p, i) => (i === body ? origin : p)) : state.spots;
  const resting: Spots | null = play
    ? clip && shots.landed
      ? clip.spots.map((p, i) => (play.cleared.includes(i) ? null : p))
      : null
    : state.spots;
  const now: Tally = tally(resting ?? play?.from ?? [], sunk);
  const side = sideAt(n, state.quarter);
  const enemies = foes(state.spots, side);

  /** Says what a side does. */
  const does = (s: number, plain: string, third: string) => {
    const who = members(n, s);
    if (alone && who.includes(table.bottom)) return `You ${plain}`;
    if (who.length === 1) return table.say(who[0], plain, third);
    if (alone) return `They ${plain}`;
    return `${s ? 'Orange' : 'Blue'} ${third}`;
  };

  const look = (i: number): Ball => {
    const s = sideOf(i);
    const p = resting?.[i];
    const who = members(n, s);
    return {
      seat: s,
      puck: true,
      label: p && (play ? play.tally : state.over) ? worth(p) : undefined,
      name:
        who.length === 1
          ? `${table.whose(who[0])} disc`
          : alone
            ? who.includes(table.bottom)
              ? "Your team's disc"
              : "Other team's disc"
            : `${s ? 'Orange' : 'Blue'} disc`,
    };
  };

  const told = (p: Play) => {
    if (p.tally)
      return p.tally.points
        ? `${does(p.tally.side, 'score', 'scores')} ${p.tally.points}.`
        : 'Nobody scores.';
    const other = alone && p.seat !== table.bottom;
    const mate = teamOf(n, p.seat) === teamOf(n, table.bottom);
    const who = mate ? 'Partner' : 'Opponent';
    if (p.foul === 'miss') return other ? `${who} missed.` : 'Missed, so the disc is out.';
    if (p.foul === 'short') return other ? `${who} fell short.` : 'Short of the inner ring.';
    if (p.twenties.length) return 'Twenty!';
    return '';
  };

  let hint: string;
  if (play) {
    if (!shots.landed) hint = shots.waiting || 'Sliding…';
    else
      hint =
        told(play) ||
        (now.points ? `${does(now.side, 'lead', 'leads')} by ${now.points}.` : 'All square.');
  } else if (state.over) {
    const [a, b] = state.scores;
    hint =
      a === b
        ? `Tied at ${a}.`
        : `${does(a > b ? 0 : 1, 'win', 'wins')} ${Math.max(a, b)} to ${Math.min(a, b)}.`;
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const before = shots.last ? told(shots.last) : '';
    const who = table.shared ? `${table.turnOf(seat)} ` : '';
    const held = state.spots.some((p) => p && fromMid(p) - R <= INNER);
    let next = enemies.length
      ? 'Hit an opposing disc.'
      : `${held ? 'Shoot anywhere.' : 'Reach the inner ring.'} The guide shows halfway.`;
    if (state.replays.count === 0)
      next =
        alone && n > 2
          ? `${n === 4 ? 'Your partner sits opposite.' : 'You play alone against two.'} Drag to aim. The guide shows halfway.`
          : 'Drag to aim, then pull the bar. The guide shows halfway.';
    else if (state.left.reduce((x, y) => x + y, 0) === 1) next = `Last disc. ${next}`;
    hint = before ? `${before} ${who}${next}` : `${who}${next}`;
  }

  const round = state.round - (play?.tally && !state.over ? 1 : 0);
  const pins = ZONES.map(([v, r]) => ({
    at: fromQuarter(home, [r * 0.94, -r * 0.34]),
    under: true,
    art: (
      <text className="crok-zone" textAnchor="middle" dominantBaseline="central">
        {v}
      </text>
    ),
  }));
  if (play?.twenties.length && clip?.drops.some((d) => d.hole >= 0 && d.t <= shots.t))
    pins.push({
      at: MID,
      under: false,
      art: (
        <text className="crok-twenty" y={-62} textAnchor="middle" dominantBaseline="central">
          +20
        </text>
      ),
    });

  const sides = state.left.map((_, i) => teamOf(n, i));
  const toward: Point | undefined =
    plan && origin ? [plan.to[0] - origin[0], plan.to[1] - origin[1]] : undefined;

  const free = !enemies.length;
  const pace = state.over ? 100 : paceOf(state);

  const spare = (i: number) => (
    <span className="crok-left" title={`${left[i]} left`} key={i}>
      {share(n, i) > 6 ? (
        <>
          <BallIcon seat={sides[i]} size={14} />
          {` ${left[i]} left`}
        </>
      ) : (
        Array.from({ length: share(n, i) }, (_, k) => (
          <BallIcon key={k} seat={sides[i]} size={14} gone={k >= left[i]} />
        ))
      )}
    </span>
  );

  return (
    <Board accent="stone" width={760} className="crok">
      <Seats
        turn={shots.lit}
        colors={sides}
        compact={n > 2}
        label={`First to ${state.goal}`}
        scores={sides.map((s, i) =>
          n > 2 ? (
            scores[s]
          ) : (
            <span className="crok-score" key={i}>
              {spare(i)}
              {scores[s]}
            </span>
          ),
        )}
        notes={n > 2 ? sides.map((_, i) => spare(i)) : undefined}
      />
      <TableBar className="crok-bar">
        <span>
          Round {round} · First to {state.goal}
        </span>
        <span className="crok-now">
          This round
          {[0, 1].map((s) => (
            <b key={s} data-side={s}>
              <BallIcon seat={s} size={16} name={s ? 'Orange' : 'Blue'} />
              {now.totals[s]}
            </b>
          ))}
        </span>
      </TableBar>
      <ShotTable
        {...shots.table}
        round={`${shots.table.round}:${plan ? 1 : 0}`}
        roll={clip && resting ? { ...clip, spots: resting } : clip}
        arena={free ? { ...SEEN, distanceFor: (p) => reachOf(p, pace) } : SEEN}
        spots={spots}
        body={body}
        gesture="flick"
        turn={home}
        range={free ? OPEN_RANGE : RANGE}
        guide={free ? 'half' : 'hit'}
        freehand={free}
        toward={toward}
        power={plan ? BOARD.powerFor(plan.d) / 1000 : 0.5}
        sight={free ? 380 : 200}
        margin={MARGIN}
        verb="Flick"
        label="Crokinole board"
        ball={look}
        pins={pins}
        place={(p) => spotAt(state.quarter, atNear(state.quarter, p))}
        onShoot={
          live
            ? (shot, at) => send(() => move('flick', { ...shot, at: atNear(state.quarter, at) }))
            : undefined
        }
      >
        <Ground seats={n} quarter={state.over && !play ? -1 : quarter} live={live} />
      </ShotTable>
      <Status turn={live && side} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
