import { useMemo, useState } from 'react';
import {
  Board,
  Choice,
  defineGame,
  type Point,
  Scorecard,
  Seats,
  type Shot,
  ShotTable,
  Stat,
  Stats,
  Status,
  seatColor,
  spotsAt,
  useKeys,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Basketball, Dots, Gym, Net, ORANGE, Shooter, spotUnder } from './art';
import { choose } from './bot';
import {
  type Attempt,
  EACH,
  pickCourts,
  shoot,
  start,
  streakBonus,
  type Throw,
  winners,
} from './contest';
import {
  arenaOf,
  COURTS,
  type Court,
  type Flight,
  flight,
  HOOP_X,
  handOf,
  type Outcome,
  R,
  RATE,
  rangeOf,
  SPOTS,
  sureShot,
  WORTH,
} from './hoop';
import './style.css';

export const game = defineGame({
  name: 'Basketball',
  description: 'Pick your spot, arc the ball through the hoop, and keep a streak alive.',
  seats: [1, 4],
  settings: {
    shots: {
      type: 'choice',
      label: 'Shots',
      default: '10',
      options: [
        { value: '6', label: '6 shots' },
        { value: '10', label: '10 shots' },
        { value: '16', label: '16 shots' },
      ],
    },
  },
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ seats, settings, random, daily }) =>
    start(seats, pickCourts((daily ? 10 : Number(settings.shots) || 10) / EACH, random)),
  turn: (s) => s.turn,
  moves: {
    shoot(s, shot: Attempt) {
      shoot(s, shot);
    },
  },
  end: (s) => {
    if (!s.over) return null;
    if (s.scores.length > 1) return { winners: winners(s) };
    return { winners: [0], label: `${points(s.scores[0])} in ${s.courts.length * EACH} shots` };
  },
  bot: (s, { strength, random }) => ['shoot', choose(s, strength, random)],
  boards: {
    today: {
      title: "Today's shootout",
      period: 'day',
      keep: 'first',
      when: (_, f) => f.daily,
      score: (s) => s.scores[0],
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

function points(n: number) {
  return n === 1 ? '1 point' : `${n} points`;
}

const CALLS: Record<Outcome, string> = {
  swish: 'Swish!',
  bank: 'Bank shot!',
  roll: 'It drops!',
  rim: 'Off the rim.',
  board: 'Off the glass.',
  block: 'Blocked!',
  short: 'Too short.',
  long: 'Too long.',
};

/** Seconds of flight the guide shows from each spot. */
const SIGHT = [0.62, 0.52, 0.46];
const ORDER = [2, 1, 0];

function pathOf(f: Flight, until: number, every: number, skip = 0): Point[] {
  const frames = f.track!.frames;
  const out: Point[] = [];
  const end = Math.min(frames.length - 1, Math.round(until * RATE));
  for (let i = skip; i <= end; i += every) out.push([frames[i][0], frames[i][1]]);
  return out;
}

/** Where the aim starts: a fair arc, just short of or past the strength that scores. */
function opening(court: number, spot: number, round: number) {
  const c = COURTS[court];
  const s = sureShot(c, spot);
  const [lo, hi] = rangeOf(c, spot);
  const step = ((hi - lo) / 20) * 1000 * ((round + spot) % 2 ? 1 : -1);
  let power = s.power;
  let clear = 0;
  for (let i = 0; i < 14 && clear < 2; i++) {
    power += step;
    clear = flight(court, spot, { ...s, power: Math.round(power) }).made ? 0 : clear + 1;
  }
  return { toward: [s.x, s.y] as Point, power: power / 1000 };
}

function Preview({
  court,
  spot,
  shot,
  from,
  power,
  held,
}: {
  court: number;
  spot: number;
  shot: Shot;
  from: Point;
  power: number;
  held: boolean;
}) {
  const len = Math.hypot(shot.x, shot.y) || 1;
  const d: Point = [shot.x / len, shot.y / len];
  if (!held) {
    // A short hint of the way up.
    const a: Point = [from[0] + d[0] * (R + 10), from[1] + d[1] * (R + 10)];
    const b: Point = [from[0] + d[0] * (R + 40), from[1] + d[1] * (R + 40)];
    const n: Point = [-d[1] * 9, d[0] * 9];
    const k: Point = [b[0] - d[0] * 10, b[1] - d[1] * 10];
    return (
      <path
        d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}M${k[0] + n[0]} ${k[1] + n[1]}L${b[0]} ${b[1]}L${k[0] - n[0]} ${k[1] - n[1]}`}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  const f = flight(court, spot, shot, { record: true, until: SIGHT[spot] });
  const first = f.hits[0]?.t ?? f.at;
  const back = R + 14 + power * 50;
  return (
    <g>
      <path
        d={`M${from[0]} ${from[1]}L${from[0] - d[0] * back} ${from[1] - d[1] * back}`}
        stroke="var(--z-ink)"
        strokeOpacity={0.35}
        strokeWidth={4}
        strokeDasharray="1 9"
        strokeLinecap="round"
      />
      <Dots pts={pathOf(f, Math.min(SIGHT[spot], first), 4, 4)} />
    </g>
  );
}

const callOf = (p: Throw) =>
  p.outcome === 'block' && COURTS[p.court].beam ? 'Hit the beam.' : CALLS[p.outcome];

function Callout({ p, c, since }: { p: Throw; c: Court; since: number }) {
  if (since < 0) return null;
  const rise = Math.min(1, since / 0.25);
  const pop = 0.7 + 0.3 * rise + Math.sin(rise * Math.PI) * 0.12;
  const [x, top] = !c.beam ? [HOOP_X - 130, 150] : c.beam[0] > 200 ? [160, 170] : [440, 90];
  const y = top - rise * 10;
  const made = p.points > 0;
  const extra = [
    p.outcome === 'swish' ? 'swish +1' : '',
    streakBonus(p.streaks[p.seat]) ? `streak +${streakBonus(p.streaks[p.seat])}` : '',
  ].filter(Boolean);
  return (
    <g transform={`translate(${x} ${y}) scale(${pop})`} opacity={rise} textAnchor="middle">
      {made && (
        <text className="hoops-call hoops-big" y={0}>
          +{p.points}
        </text>
      )}
      <text className="hoops-call" y={made ? 36 : 20}>
        {callOf(p)}
      </text>
      {made && extra.length > 0 && (
        <text className="hoops-call hoops-small" y={64}>
          {extra.join(' · ')}
        </text>
      )}
    </g>
  );
}

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, (p) => arenaOf(p.court), {
    lead: 0.7,
    linger: (p) => (p.outcome === 'long' ? 0.9 : 0.4),
  });
  const { play, t } = shots;
  const clip = shots.clip as Flight | null;
  const live = table.active && !shots.busy;
  const solo = state.scores.length === 1;
  const total = state.courts.length * EACH;

  const [picked, setPicked] = useState<Record<number, number>>({});
  const seat = play ? play.seat : state.turn;
  const round = play ? play.round : state.round;
  const nth = play ? play.nth : state.nth;
  const court = state.courts[round];
  const c = COURTS[court];
  const mine = state.replays.recent.findLast((p) => p.seat === seat);
  const spot = play ? play.spot : (picked[seat] ?? mine?.spot ?? 0);
  const pick = (i: number) => live && setPicked({ ...picked, [seat]: i });

  const known = !!clip && t >= clip.at;
  const scores = play ? play.scores.slice() : state.scores;
  const streaks = play ? play.streaks.slice() : state.streaks;
  if (play && known) {
    scores[seat] += play.points;
    streaks[seat] = play.points ? streaks[seat] + 1 : 0;
  }
  const bonus = streakBonus(streaks[seat]);
  const number = round * EACH + nth + 1;

  useKeys(
    live
      ? (key) => {
          const i = ['1', '2', '3'].indexOf(key);
          if (i < 0) return;
          pick(i);
          return true;
        }
      : undefined,
  );

  const prior =
    !play && mine && mine.round === round && mine.spot === spot && state.nth > 0 ? mine : null;
  const trace = useMemo(() => {
    if (!prior) return [];
    const f = flight(prior.court, prior.spot, prior.shot, { record: true });
    return pathOf(f, Math.min(f.at, f.hits[0]?.t ?? f.at), 3);
  }, [prior && state.replays.count]);

  const aim = useMemo(() => opening(court, spot, round), [court, spot, round]);
  const fill = solo ? ORANGE : seatColor(seat);
  const since = play ? t : -1;
  const after = clip ? t - clip.at : -1;
  const hit = clip?.hits[0];
  const ball = clip ? spotsAt(clip, t)[0] : null;
  const done = state.over && !shots.busy;

  const told = (p: Throw) => {
    const who = solo || table.name(p.seat) === 'You' ? '' : `${table.name(p.seat)}: `;
    return `${who}${callOf(p)}${p.points ? ` +${p.points}.` : ''}`;
  };

  let hint: string;
  if (play) hint = known ? told(play) : shots.waiting || 'In the air…';
  else if (state.over) {
    if (solo) hint = `${state.made[0]} of ${total} baskets.`;
    else {
      const w = winners(state);
      const sorted = state.scores.slice().sort((a, b) => b - a);
      hint =
        w.length > 1
          ? `Tied at ${sorted[0]}.`
          : `${table.say(w[0], 'win', 'wins')} ${sorted[0]} to ${sorted[1]}.`;
    }
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = [shots.last ? told(shots.last) : '', table.waiting].join(' ').trim();
  else if (!mine && state.replays.count === 0) hint = 'Drag back anywhere and let go to shoot.';
  else if (!mine) hint = `${table.turnOf(seat)} Drag back and let go.`;
  else {
    const last = shots.last!;
    const lead = !solo && last.seat !== seat ? table.turnOf(seat) : '';
    const next =
      number === total
        ? 'Last shot!'
        : state.replays.count <= 2 && last.seat === seat
          ? 'Tap a number to change spots.'
          : '';
    hint = [told(last), lead, next].filter(Boolean).join(' ');
  }

  const streakText = (n: number) => (streakBonus(n) ? `Streak +${streakBonus(n)}` : 'No streak');

  return (
    <Board accent={solo ? 'clay' : 'stone'} width={760} className="hoops">
      {solo ? (
        <Stats>
          <Stat label="Score" value={scores[0]} />
          <Stat label="Shot" value={`${done ? total : number}/${total}`} />
          <Stat
            label="Streak"
            value={`+${bonus}`}
            figure={bonus ? 'flame' : undefined}
            tone={bonus ? 'hold' : undefined}
          />
        </Stats>
      ) : (
        <Seats
          turn={shots.lit}
          scores={scores}
          notes={streaks.map((n, i) => (done ? `${state.made[i]}/${total} made` : streakText(n)))}
        />
      )}
      {done ? (
        <Scorecard
          className="hoops-card"
          columns={solo ? undefined : state.scores.map((_, i) => table.name(i))}
          rows={[
            ['Baskets', state.made.map((n) => `${n}/${total}`)],
            ['Swishes', state.swishes],
            ['Best streak', state.best],
            ['Points', state.scores],
          ].map(([label, v], i) => ({
            label: label as string,
            value: solo ? (v as (number | string)[])[0] : (v as (number | string)[]),
            total: i === 3,
          }))}
        />
      ) : (
        <ShotTable
          {...shots.table}
          round={`${state.replays.count}:${spot}`}
          arena={arenaOf(court)}
          spots={[handOf(spot)]}
          gesture="pull"
          turn={false}
          margin={0}
          arc={20}
          toward={prior ? [prior.shot.x, prior.shot.y] : aim.toward}
          power={prior ? prior.shot.power / 1000 : aim.power}
          range={rangeOf(c, spot)}
          label="Basketball court"
          ball={() => ({
            name: 'Ball',
            art: <Basketball turn={since > 0 ? -since * 420 : 0} />,
          })}
          preview={(shot, a) => <Preview court={court} spot={spot} shot={shot} {...a} />}
          onTap={(p) => {
            const i = spotUnder(p);
            if (i >= 0) pick(i);
            return true;
          }}
          onShoot={live ? (shot) => send(() => move('shoot', { ...shot, spot })) : undefined}
          tools={
            <Choice
              label="Shooting spot"
              disabled={!live}
              value={spot}
              onChange={pick}
              options={ORDER.map((i) => ({ value: i, label: `${WORTH[i]} pt${i ? 's' : ''}` }))}
            />
          }
          over={
            <>
              <Net
                y={c.hoop}
                since={clip?.made ? after : -1}
                shake={hit && hit.t < clip!.at ? t - hit.t : -1}
              />
              {ball && ball[1] < -R && (
                <path
                  d={`M${ball[0] - 12} 22L${ball[0]} 8L${ball[0] + 12} 22Z`}
                  fill={ORANGE}
                  stroke="var(--z-ink)"
                  strokeWidth={3}
                  strokeLinejoin="round"
                />
              )}
              {play && <Callout p={play} c={c} since={after} />}
            </>
          }
        >
          <Gym c={c} spot={spot} pickable={live} />
          <g transform="translate(18 18)">
            <rect
              width={250}
              height={74}
              rx={14}
              fill="var(--z-paper)"
              stroke="var(--z-ink)"
              strokeWidth={3}
            />
            <text className="hoops-name" x={16} y={32}>
              {c.name}
            </text>
            <text className="hoops-sub" x={16} y={59}>
              {solo
                ? `Worth ${points(WORTH[spot] + bonus)}`
                : `Shot ${number}/${total} · worth ${WORTH[spot] + bonus}`}
            </text>
          </g>
          {trace.length > 0 && <Dots pts={trace} faint />}
          <Shooter x={SPOTS[spot]} fill={fill} since={since} />
        </ShotTable>
      )}
      <Status turn={live && !solo && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
