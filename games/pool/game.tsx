import { useMemo } from 'react';
import {
  type Ball,
  BallIcon,
  Board,
  defineGame,
  type Point,
  Seats,
  ShotTable,
  Status,
  spotsAt,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose, opening } from './bot';
import {
  CUSHION,
  CUSHIONS,
  clampPlace,
  type Group,
  H,
  HEAD,
  type Kind,
  left,
  type Play,
  POCKETS,
  type Stroke,
  shoot,
  start,
  TABLE,
  targets,
  W,
} from './table';
import './style.css';

export const game = defineGame({
  name: 'Pool',
  description: 'Line up your shots, sink your balls, and finish with the 8.',
  seats: 2,
  settings: {
    game: {
      type: 'choice',
      label: 'Game',
      description:
        'In eight-ball, clear solids or stripes. In nine-ball, hit the lowest ball first and sink the 9.',
      default: 'eight',
      options: [
        { value: 'eight', label: 'Eight-ball' },
        { value: 'nine', label: 'Nine-ball' },
      ],
    },
  },
  setup: ({ settings, random }) => start(settings.game as Kind, random),
  turn: (s) => s.turn,
  moves: {
    shoot(s, stroke: Stroke) {
      shoot(s, stroke);
    },
  },
  end: (s) => (s.over ? { winners: s.winner === null ? [] : [s.winner] } : null),
  bot: (s, { strength, random }) => ['shoot', choose(s, strength, random)],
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

const COLORS = ['#ffd23f', '#3f7cf0', '#ef4b3f', '#9a62e0', '#ff8f2e', '#2f9e5b', '#a8433a'];

const look = (n: number): Ball =>
  n === 0
    ? { name: 'Cue ball' }
    : {
        name: `Ball ${n}`,
        label: n,
        color: n === 8 ? '#161616' : COLORS[(n - 1) % 8],
        stripe: n > 8,
      };

const RAIL = 46;
const pts = (list: Point[]) => list.map((p) => p.join(',')).join(' ');
const DIAMONDS: Point[] = [
  ...[125, 250, 375, 625, 750, 875].flatMap((x): Point[] => [
    [x, -32],
    [x, H + 32],
  ]),
  ...[125, 250, 375].flatMap((y): Point[] => [
    [-32, y],
    [W + 32, y],
  ]),
];

function Cloth({ kitchen }: { kitchen: boolean }) {
  return (
    <g>
      <rect
        x={-RAIL + 2}
        y={-RAIL + 2}
        width={W + 2 * RAIL - 4}
        height={H + 2 * RAIL - 4}
        rx={34}
        fill="#c98b55"
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <rect
        x={-CUSHION - 6}
        y={-CUSHION - 6}
        width={W + 2 * CUSHION + 12}
        height={H + 2 * CUSHION + 12}
        rx={18}
        fill="#3fa877"
        stroke="var(--z-ink)"
        strokeWidth={3}
      />
      {kitchen && <rect x={0} y={0} width={HEAD} height={H} fill="#fff" fillOpacity={0.12} />}
      <line
        x1={HEAD}
        y1={0}
        x2={HEAD}
        y2={H}
        stroke="#fff"
        strokeOpacity={kitchen ? 0.8 : 0.3}
        strokeWidth={2.5}
      />
      {DIAMONDS.map(([x, y]) => (
        <path key={`${x},${y}`} d={`M${x} ${y - 5}l5 5-5 5-5-5z`} fill="#fff4dc" />
      ))}
      {POCKETS.map((p, i) => {
        const side = i % 3 === 1;
        const x = side ? p.at[0] : p.at[0] < 0 ? -4 : W + 4;
        const y = side ? (p.at[1] < 0 ? -14 : H + 14) : p.at[1] < 0 ? -4 : H + 4;
        return <circle key={i} cx={x} cy={y} r={side ? 27 : 32} fill="var(--z-ink)" />;
      })}
      {CUSHIONS.map((c) => (
        <polygon
          key={c[1].join()}
          points={pts(c)}
          fill="#2c8a5e"
          stroke="var(--z-ink)"
          strokeWidth={3}
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

const list = (ns: number[]) =>
  ns.length < 3 ? ns.join(' and ') : `${ns.slice(0, -1).join(', ')}, and ${ns[ns.length - 1]}`;

const FOULS = {
  scratch: 'scratched',
  miss: 'missed every ball',
  wrong: 'hit the wrong ball first',
};

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, TABLE, {
    speed: 1.15,
    sounds: { launch: 'tok', hit: 'clack' },
    outcome: (p) => (p.foul ? 'bad' : null),
  });
  const { play, clip } = shots;
  const live = table.active && !shots.busy;

  const spots = clip ? spotsAt(clip, shots.t) : state.spots;
  const groups = !play
    ? state.groups
    : play.took && shots.landed
      ? play.groups.map(
          (_, i): Group =>
            i === play.seat ? play.took! : play.took === 'solids' ? 'stripes' : 'solids',
        )
      : play.groups;
  const legal = targets(state.kind, state.spots, state.groups[state.turn]);
  const toward = useMemo(() => opening(state), [state.shots, state.kind]);

  const told = (p: Play) => {
    const who = (verb: string) => table.say(p.seat, verb, verb);
    if (p.foul) return `${who(FOULS[p.foul])}.`;
    if (!p.potted.length) return '';
    const back = p.back ? ` The ${p.back} goes back on the table.` : '';
    const took = p.took ? ` ${table.say(p.seat, 'have', 'has')} ${p.took}.` : '';
    return `${who('sank')} the ${list(p.potted)}.${took}${back}`;
  };

  let hint: string;
  if (shots.busy && play) {
    hint = shots.landed ? told(play) : shots.waiting || 'Rolling…';
    if (!hint) hint = `${table.say(play.seat, 'missed', 'missed')}.`;
  } else if (state.over) hint = `${state.why}.`;
  else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const last = shots.last;
    const before = last ? told(last) : '';
    let next: string;
    if (state.breaking) next = 'Pull the power bar down and let go to break.';
    else if (state.hand) next = 'Drag the cue ball anywhere.';
    else if (last?.again && last.seat === state.turn)
      next = `${table.say(state.turn, 'go', 'goes')} again.`;
    else next = table.turnOf(state.turn);
    if (!state.breaking && state.kind === 'nine') next += ` Hit the ${legal[0]} first.`;
    else if (!state.breaking && legal[0] === 8) next += ' Sink the 8 to win.';
    else if (!state.breaking && !last?.foul && state.shots < 3) next += ' Drag to aim.';
    hint = before ? `${before} ${next}` : next;
  }

  const rack = (g: Group) => {
    const balls = [1, 2, 3, 4, 5, 6, 7].map((n) => (g === 'solids' ? n : n + 8));
    return (
      <span className="pool-rack">
        {balls.map((n) => (
          <BallIcon key={n} {...look(n)} label={undefined} size={16} gone={!spots[n]} />
        ))}
      </span>
    );
  };
  const eight = state.kind === 'eight';

  return (
    <Board accent="leaf" width={940} className="pool">
      <Seats
        turn={shots.lit}
        scores={
          eight
            ? groups.map((g) => {
                if (!g)
                  return (
                    <span className="pool-left">
                      <span className="pool-rack">
                        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                          <i key={n} />
                        ))}
                      </span>
                    </span>
                  );
                const n = left(spots, g);
                return (
                  <span className="pool-left" title={`${g}: ${n} left`}>
                    {n ? rack(g) : <BallIcon {...look(8)} size={18} />}
                    <b>{n}</b>
                  </span>
                );
              })
            : undefined
        }
      />
      <ShotTable
        {...shots.table}
        arena={TABLE}
        spots={state.spots}
        margin={RAIL}
        label="Pool table"
        spin
        toward={toward}
        power={state.breaking ? 1 : 0.5}
        ball={(n) =>
          !eight && n === legal[0] && !state.breaking ? { ...look(n), target: true } : look(n)
        }
        foul={(n) => !state.breaking && !legal.includes(n)}
        place={state.hand ? (p) => clampPlace(state, p) : undefined}
        onShoot={
          live
            ? (shot, at) => {
                const cue = state.spots[0]!;
                const moved = state.hand && (at[0] !== cue[0] || at[1] !== cue[1]);
                send(() => move('shoot', moved ? { ...shot, at } : shot));
              }
            : undefined
        }
      >
        <Cloth kitchen={live && state.hand === 'kitchen'} />
      </ShotTable>
      <Status turn={live && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
