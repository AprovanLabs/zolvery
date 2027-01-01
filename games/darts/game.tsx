import {
  Board,
  type ClipSound,
  defineGame,
  type Point,
  Seats,
  Status,
  seatColor,
  useReplay,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  BULL,
  DOUBLE,
  EDGE,
  heading,
  hitAt,
  nameOf,
  ORDER,
  OUTER,
  spotFor,
  TREBLE,
  value,
} from './board';
import { choose } from './bot';
import { DARTS, finisher, start, suggest, type Throw, toss, winners } from './leg';
import { TargetBoard, WAVER } from './target';
import './style.css';

export const game = defineGame({
  name: 'Darts',
  description: 'Steady your aim and count down to exactly zero.',
  seats: [2, 4],
  settings: {
    from: {
      type: 'choice',
      label: 'Start at',
      description: 'Your starting score. Each dart takes its points off until you reach zero.',
      default: '301',
      options: [
        { value: '101', label: '101' },
        { value: '301', label: '301' },
        { value: '501', label: '501' },
      ],
    },
    finish: {
      type: 'choice',
      label: 'Finish on',
      description: 'A double means your last dart must hit the outer ring or the bullseye.',
      default: 'double',
      options: [
        { value: 'double', label: 'A double' },
        { value: 'any', label: 'Any dart' },
      ],
    },
  },
  setup: ({ seats, settings }) =>
    start(seats, Number(settings.from) || 301, settings.finish !== 'any'),
  turn: (s) => s.turn,
  moves: {
    throw(s, at: Point) {
      toss(s, at);
    },
  },
  end: (s) => (s.over ? { winners: winners(s) } : null),
  bot: (s, { strength, random }) => ['throw', choose(s, strength, random)],
  boards: {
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

const polar = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
};
const wedge = (i: number, r0: number, r1: number) => {
  const a = i * 18 - 9;
  const b = a + 18;
  return `M${polar(r0, a)}L${polar(r1, a)}A${r1} ${r1} 0 0 1 ${polar(r1, b)}L${polar(r0, b)}A${r0} ${r0} 0 0 0 ${polar(r0, a)}Z`;
};

const RED = '#ef5b4f';
const GREEN = '#3fa877';

function Face() {
  return (
    <g>
      <circle r={EDGE - 3} fill="#2a2a2e" stroke="var(--z-ink)" strokeWidth={5} />
      <g stroke="#2a2a2e" strokeWidth={1.5}>
        {ORDER.map((n, i) => {
          const dark = i % 2 === 0;
          const bed = dark ? '#3a3a40' : '#f6e7c8';
          const ring = dark ? RED : GREEN;
          return (
            <g key={n}>
              <path d={wedge(i, OUTER, TREBLE[0])} fill={bed} />
              <path d={wedge(i, TREBLE[0], TREBLE[1])} fill={ring} />
              <path d={wedge(i, TREBLE[1], DOUBLE[0])} fill={bed} />
              <path d={wedge(i, DOUBLE[0], DOUBLE[1])} fill={ring} />
            </g>
          );
        })}
        <circle r={OUTER} fill={GREEN} />
        <circle r={BULL} fill={RED} />
      </g>
      {ORDER.map((n, i) => {
        const [x, y] = heading(i);
        return (
          <text
            key={n}
            className="darts-number"
            x={x * 231}
            y={y * 231}
            textAnchor="middle"
            dominantBaseline="central"
          >
            {n}
          </text>
        );
      })}
    </g>
  );
}

function Dart({ at, seat, t = 1 }: { at: Point; seat: number; t?: number }) {
  // Flies in from below and settles.
  const k = Math.max(0, Math.min(1, t));
  const e = 1 - (1 - k) * (1 - k);
  const x = at[0] * (0.6 + 0.4 * e);
  const y = at[1] + (1 - e) * 260 - Math.sin(k * Math.PI) * 40;
  const s = 1 + (1 - e) * 1.6;
  return (
    <g
      className="darts-dart"
      transform={`translate(${x} ${y}) scale(${s})`}
      opacity={k <= 0 ? 0 : 1}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <circle r={4} fill="var(--z-ink)" />
      <path d="M0 0L16 22" stroke="var(--z-ink)" strokeWidth={9} />
      <path d="M0 0L16 22" stroke="#d8d8dc" strokeWidth={4} />
      <path
        d="M12 17L30 22L26 32L18 36Z"
        fill={seatColor(seat)}
        stroke="var(--z-ink)"
        strokeWidth={3.5}
      />
    </g>
  );
}

const FLIGHT = 0.35;

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const show = useReplay(
    state.replays,
    (p) => {
      const sounds: ClipSound[] = [
        { t: 0, sound: 'throw', force: 0.7 },
        { t: FLIGHT, sound: p.hit.n ? 'thunk' : 'knockLight' },
      ];
      if (p.end === 'bust') sounds.push({ t: FLIGHT, sound: 'bad', delay: 200 });
      else if (p.end === 'out') sounds.push({ t: FLIGHT, sound: 'score' });
      else if (p.end === 'turn' && p.sum > 0) sounds.push({ t: FLIGHT, sound: 'good', delay: 200 });
      return { time: FLIGHT, sounds };
    },
    {
      lead: 0.3,
      rest: 0.45,
    },
  );
  const { play } = show;
  const live = table.active && !show.busy;

  let scores = state.scores;
  let darts = state.darts;
  let seat = state.turn;
  if (play) {
    seat = play.seat;
    darts = show.landed ? [...play.before, play.at] : play.before;
    scores = play.scores.slice();
    if (show.landed)
      scores[seat] =
        play.scores[seat] + play.before.reduce((n, d) => n + value(hitAt(d)), 0) - play.sum;
  }
  const sum = darts.reduce((n, d) => n + value(hitAt(d)), 0);

  const told = (p: Throw) => {
    if (p.end === 'bust') return `${table.say(p.seat, 'went', 'went')} bust.`;
    if (p.end === 'turn') return `${table.say(p.seat, 'scored', 'scored')} ${p.sum}.`;
    if (p.end === 'out') return `${table.say(p.seat, 'check', 'checks')} out!`;
    return '';
  };

  const left = state.scores[state.turn];
  const aim = spotFor(suggest(left, state.double));
  const finish = finisher(left, state.double);

  let hint: string;
  if (play) {
    if (show.landed)
      hint = told(play) || (play.hit.n ? `${nameOf(play.hit)} · ${value(play.hit)}` : 'Missed.');
    else hint = show.waiting || 'Throwing…';
  } else if (state.over) {
    const w = winners(state);
    hint =
      w.length > 1
        ? `Tied on ${state.scores[w[0]]}.`
        : state.scores[w[0]] === 0
          ? `${table.say(w[0], 'check', 'checks')} out to win.`
          : `${table.say(w[0], 'win', 'wins')} with the lowest score.`;
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const before = show.last ? told(show.last) : '';
    let next = table.turnOf(state.turn);
    if (state.replays.count < 3) next = 'Hold to aim and let go to throw.';
    else if (finish)
      next = `${next} Hit ${finish.n === 25 && finish.times === 2 ? 'the bull' : nameOf(finish)} to win.`;
    else if (state.double && left <= 60) next = `${next} Finish on a double.`;
    hint = before ? `${before} ${next}` : next;
  }

  const bust = !!play && show.landed && play.end === 'bust';
  return (
    <Board accent="stone" width={560} className="darts">
      <Seats compact={state.scores.length > 2} turn={show.lit} scores={scores} />
      <div className="darts-turn">
        {Array.from({ length: DARTS }, (_, i) => {
          const d = darts[i];
          const h = d && hitAt(d);
          return (
            <span key={i} className="darts-slot" data-filled={h ? true : undefined}>
              {h ? nameOf(h) : ''}
            </span>
          );
        })}
        <b className="darts-sum" data-bust={bust || undefined}>
          {bust ? 'Bust' : sum}
        </b>
      </div>
      <TargetBoard
        size={EDGE}
        waver={WAVER}
        toward={aim}
        label="Dartboard"
        describe={(p) => nameOf(hitAt(p))}
        busy={show.busy}
        onSkip={show.skip}
        onThrow={live ? (p) => send(() => move('throw', p)) : undefined}
      >
        <Face />
        {(play ? play.before : darts).map((d, i) => (
          <Dart key={i} at={d} seat={seat} />
        ))}
        {play && <Dart at={play.at} seat={seat} t={show.t / FLIGHT} />}
      </TargetBoard>
      <Status turn={live && state.turn} done={!!result && !show.busy}>
        {hint}
      </Status>
    </Board>
  );
}
