import {
  type Ball,
  BallIcon,
  Board,
  defineGame,
  type Point,
  Seats,
  ShotTable,
  type Spots,
  Status,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  EACH,
  H,
  LINES,
  lane,
  nextPuck,
  owner,
  type Play,
  R,
  type Slide,
  START,
  slide,
  start,
  TABLE,
  tally,
  W,
  winners,
  worth,
} from './table';
import './style.css';

export const game = defineGame({
  name: 'Shuffleboard',
  description: 'Slide pucks to the far end and knock your opponent off the table.',
  seats: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'Play to',
      default: '7',
      options: [
        { value: '7', label: '7 points' },
        { value: '11', label: '11 points' },
        { value: '15', label: '15 points' },
      ],
    },
  },
  setup: ({ settings }) => start(Number(settings.goal) || 7),
  turn: (s) => s.turn,
  moves: {
    slide(s, shot: Slide) {
      slide(s, shot);
    },
  },
  end: (s) => (s.over ? { winners: winners(s) } : null),
  bot: (s, { strength, random }) => ['slide', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

const GUTTER = 40;
const RANGE: [number, number] = [0.38, 1];
const TONES = ['#f1d3a4', '#ecc792', '#e6ba80'];

function Wood({ band }: { band: boolean }) {
  return (
    <g>
      <rect
        x={-GUTTER + 2}
        y={-GUTTER + 2}
        width={W + 2 * GUTTER - 4}
        height={H + 2 * GUTTER - 4}
        rx={22}
        fill="#8a5a3c"
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <rect x={0} y={0} width={W} height={H} fill="#f6e0bd" />
      {LINES.map((x, i) => (
        <rect key={x} x={x} y={0} width={(LINES[i + 1] ?? W) - x} height={H} fill={TONES[i]} />
      ))}
      {[1, 2, 3, 4, 5].map((i) => (
        <line
          key={i}
          x1={0}
          y1={(H / 6) * i}
          x2={W}
          y2={(H / 6) * i}
          stroke="#b98550"
          strokeOpacity={0.25}
          strokeWidth={2}
        />
      ))}
      {LINES.map((x) => (
        <line key={x} x1={x} y1={0} x2={x} y2={H} stroke="#6b4228" strokeWidth={4} />
      ))}
      <line
        x1={START}
        y1={R}
        x2={START}
        y2={H - R}
        stroke="#6b4228"
        strokeOpacity={band ? 0.6 : 0.25}
        strokeWidth={4}
        strokeDasharray="4 14"
        strokeLinecap="round"
      />
      <rect x={0} y={0} width={W} height={H} fill="none" stroke="var(--z-ink)" strokeWidth={4} />
    </g>
  );
}

const numbers = () =>
  LINES.map((x, i) => ({
    at: [(x + (LINES[i + 1] ?? W)) / 2, H / 2] as Point,
    under: true,
    art: (
      <text className="shuffle-zone" textAnchor="middle" dominantBaseline="central">
        {i + 1}
      </text>
    ),
  }));

const points = (n: number) => (n === 1 ? '1 point' : `${n} points`);
const kept = (spots: Spots): Spots => spots.map((p) => (p && worth(p) ? p : null));

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, TABLE, {
    speed: 1.1,
    sounds: { launch: 'slideLong', out: 'clatter' },
    outcome: (p) => (p.tally ? 'good' : null),
    linger: (p) => (p.tally ? 2.6 : 0.5),
  });
  const { play, clip } = shots;
  const live = table.active && !shots.busy;

  const scores = play ? play.scores.slice() : state.scores;
  if (play?.tally && shots.landed) scores[play.tally.seat] += play.tally.points;
  const left = play ? play.left.map((n, i) => (i === play.seat ? n - 1 : n)) : state.left;

  const body = state.over ? 0 : nextPuck(state);
  const spots = state.over
    ? state.spots
    : state.spots.map((p, i): Point | null => (i === body && live ? [START, H / 2] : p));
  const resting = clip ? (shots.landed ? kept(clip.spots) : null) : state.spots;
  const lead = resting ? tally(resting).pucks : [];

  const look = (i: number): Ball => {
    const p = resting?.[i];
    return {
      seat: owner(i),
      puck: true,
      label: p && lead.includes(i) ? worth(p) : undefined,
      name: `${table.whose(owner(i))} puck`,
    };
  };

  const told = (p: Play) => {
    if (p.tally) {
      const { seat, points: n } = p.tally;
      return n ? `${table.say(seat, 'score', 'scores')} ${points(n)}.` : 'Nobody scores.';
    }
    return p.short ? 'Too short.' : '';
  };

  const leading = () => {
    const t = tally(resting ?? []);
    return t.points
      ? `${table.say(t.seat, 'lead', 'leads')} with ${points(t.points)}.`
      : 'The table is clear.';
  };

  let hint: string;
  if (play) {
    if (shots.landed) hint = told(play) || leading();
    else hint = shots.waiting || 'Sliding…';
  } else if (state.over) {
    const [a, b] = state.scores;
    hint =
      a === b
        ? `Tied at ${a}.`
        : `${table.say(winners(state)[0], 'win', 'wins')} ${Math.max(a, b)} to ${Math.min(a, b)}.`;
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const last = shots.last;
    const before = last ? told(last) : '';
    let next = table.turnOf(state.turn);
    if (state.replays.count < 2) next = 'Drag toward the far end and let go to slide.';
    else if (state.replays.count < 4) next = `${next} Drag sideways to move your puck.`;
    else if (state.left[0] + state.left[1] === 1) next = `${next} Last puck.`;
    else if (!before) next = `${leading()} ${next}`;
    hint = before ? `${before} ${next}` : next;
  }

  const mine = state.replays.recent.findLast((p) => p.seat === state.turn);
  const power = (mine?.shot.power ?? TABLE.powerFor(800 - START)) / 1000;

  return (
    <Board accent="sand" width={960} className="shuffle">
      <Seats
        turn={shots.lit}
        label={`First to ${state.goal}`}
        scores={scores.map((n, i) => (
          <span className="shuffle-score">
            <span className="shuffle-left" title={`${left[i]} left`}>
              {Array.from({ length: EACH }, (_, k) => (
                <BallIcon key={k} seat={i} puck size={16} gone={k >= left[i]} />
              ))}
            </span>
            <b>
              {n}
              <small>/{state.goal}</small>
            </b>
          </span>
        ))}
      />
      <ShotTable
        {...shots.table}
        arena={TABLE}
        spots={spots}
        body={body}
        gesture="push"
        toward={[1, 0]}
        arc={40}
        range={RANGE}
        power={power}
        guide="line"
        sight={520}
        margin={GUTTER}
        verb="Slide"
        label="Shuffleboard table"
        ball={look}
        pins={numbers()}
        place={(p) => [START, lane(p[1])]}
        onShoot={
          live ? (shot, at) => send(() => move('slide', { ...shot, at: lane(at[1]) })) : undefined
        }
      >
        <Wood band={live} />
      </ShotTable>
      <Status turn={live && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
