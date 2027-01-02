import type { ReactNode } from 'react';
import {
  type Arena,
  type Ball,
  Board,
  Choice,
  defineGame,
  type Point,
  ROUND_WINS,
  Seats,
  ShotTable,
  Status,
  useDraft,
  useKeys,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Aim, Arrow, Grounds, HoopBar, Lawn, MARGIN, Mallet, Stake, Tag, tagAt } from './art';
import { choose, likelyKind, opening } from './bot';
import {
  type Course,
  courseOf,
  goalOf,
  groundFor,
  type Hoop,
  KINDS,
  type Kind,
  LONGEST_RUN,
  outcome,
  type Play,
  R,
  ready,
  type Stroke,
  start,
  strike,
  targetOf,
} from './lawn';
import './style.css';

export const game = defineGame({
  name: 'Croquet',
  description: 'Race through the hoops, earn extra shots, and knock your rivals off course.',
  seats: [2, 4],
  settings: {
    lawn: {
      type: 'choice',
      label: 'Lawn',
      description: 'A garden has new hoops, obstacles, and slopes every game.',
      default: 'garden',
      options: [
        { value: 'garden', label: 'Garden' },
        { value: 'classic', label: 'Classic' },
      ],
    },
    course: {
      type: 'choice',
      label: 'Course',
      description: 'The long course runs the six hoops twice, the second time in reverse.',
      default: 'full',
      options: [
        { value: 'short', label: '4 hoops' },
        { value: 'full', label: '6 hoops' },
        { value: 'long', label: '12 hoops' },
      ],
    },
  },
  setup: ({ seats, settings, random }) =>
    start(
      settings.course === 'short' || settings.course === 'long' ? settings.course : 'full',
      seats,
      random,
      settings.lawn !== 'classic',
    ),
  turn: (s) => s.turn,
  moves: {
    hit(s, stroke: Stroke) {
      strike(s, stroke);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['hit', choose(s, strength, random)],
  boards: { wins: ROUND_WINS },
});

const KIND_NAMES: Record<Kind, string> = { roll: 'Both', knock: 'Knock', slip: 'Solo' };
const KIND_SAYS: Record<Kind, string> = {
  roll: 'Both balls roll on together.',
  knock: 'Knock theirs away. Yours stays put.',
  slip: 'Only your ball moves.',
};

const SEEN = new WeakMap<Course, Arena>();
/**
 * The lawn as aiming sees it. On flat grass a tap near a hoop or the stake
 * aims at its middle. Among slopes only balls hold the aim, so a player can
 * aim off to one side of a hoop.
 */
function seen(c: Course) {
  if (c.garden) return c.lawn;
  let a = SEEN.get(c);
  if (!a) {
    const holes = [...c.hoops.map((h): Point => [h.x, h.y]), c.stake].map((at) => ({ at, r: 30 }));
    a = { ...c.lawn, options: { ...c.lawn.options, holes } };
    SEEN.set(c, a);
  }
  return a;
}

const same = (a: Hoop | undefined, b: Hoop) => !!a && a.x === b.x && a.y === b.y;
const shotsWord = (n: number) => (n === 1 ? '1 shot' : `${n} shots`);

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const c = courseOf(state);
  const goal = goalOf(c);
  const shots = useShots(state.replays, (p) => groundFor(c, p.kind), {
    speed: 1.15,
    lead: 0.7,
    sounds: { launch: 'knock', hit: 'clack', bump: 'clank' },
    outcome: (p) => {
      const first = p.scored[0];
      if (first) return { t: first.t, sound: first.n >= goal ? 'score' : 'chime' };
      return p.hit >= 0 ? 'bonus' : null;
    },
    linger: (p) => (p.scored.length || p.hit >= 0 ? 0.9 : 0.35),
  });
  const { play, t } = shots;
  const live = table.active && !shots.busy && !state.over;
  const [kind, setKind] = useDraft<Kind>(likelyKind(state), state.replays.count);
  const paired = state.beside >= 0 && !state.over;

  useKeys(
    live && paired
      ? (key) => {
          const k = KINDS[Number(key) - 1];
          if (!k) return;
          setKind(k);
          return true;
        }
      : undefined,
  );

  const scores = play ? play.scores.slice() : state.scores;
  if (play) for (const p of play.scored) if (p.t <= t || shots.landed) scores[p.ball] = p.n;
  const seat = play ? play.body : state.turn;
  const over = state.over && !play;
  const next: Hoop | undefined = over ? undefined : c.route[scores[seat]];

  const toward = opening(state, kind);
  const swing = live && paired;
  const spots = swing ? state.spots.map((p, i) => (i === state.turn ? null : p)) : state.spots;

  const goalName = (n: number) => (n < c.route.length ? `hoop ${n + 1}` : 'the stake');
  const look = (i: number): Ball => ({
    seat: i,
    name: `${table.whose(i)} ball, heading for ${goalName(scores[i])}`,
    target: live && !paired && i !== state.turn && !state.used.includes(i) && state.run > 0,
  });

  const told = (p: Play) => {
    const mine = p.scored.filter((x) => x.ball === p.body);
    const other = p.scored.find((x) => x.ball !== p.body);
    const who = table.name(p.seat) === 'You';
    if (mine.some((x) => x.n >= goal)) return `${table.say(p.seat, 'hit', 'hits')} the stake!`;
    if (other?.n === goal) return `${table.say(other.ball, 'were', 'was')} knocked into the stake!`;
    if (p.hit >= 0)
      return who
        ? 'Hit! Two more shots.'
        : `${table.say(p.seat, 'hit', 'hit')} a ball for extra shots.`;
    if (mine.length) {
      const what = mine.length > 1 ? 'Two hoops!' : `Through hoop ${mine[0].n}!`;
      return who ? what : `${table.say(p.seat, 'made', 'made')} hoop ${mine[mine.length - 1].n}.`;
    }
    if (other) return `Knocked ${table.their(other.ball)} ball through.`;
    return '';
  };

  let hint: string;
  if (play) hint = shots.landed ? told(play) || 'Turn over.' : shots.waiting || 'Rolling…';
  else if (state.over) {
    const w = state.winners;
    if (w.length > 1) hint = `Tied after ${c.rounds} rounds.`;
    else if (state.scores[w[0]] >= goal)
      hint = `${table.say(w[0], 'reached', 'reached')} the stake first.`;
    else hint = `${table.say(w[0], 'lead', 'leads')} after ${c.rounds} rounds.`;
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else if (paired) hint = KIND_SAYS[kind];
  else {
    const last = shots.last;
    const target = next ? `Hoop ${scores[seat] + 1}` : 'The stake';
    const go = next ? `Make hoop ${scores[seat] + 1}.` : 'Hit the stake to win.';
    if (state.replays.count === 0) hint = 'Tap to aim, then pull the power bar down.';
    else if (state.run > 0) {
      const news = last && last.hit < 0 ? told(last) : '';
      const final = state.run === LONGEST_RUN - 1;
      hint = `${news || 'One more shot.'} ${final ? 'Last shot this turn.' : go}`;
    } else {
      const news = last ? told(last) : '';
      const lead = table.shared ? `${table.turnOf(seat)} ` : '';
      const late = state.round === c.rounds ? 'Final round. ' : '';
      hint =
        news && !table.shared
          ? `${news} ${late}${go}`
          : `${lead}${late}${news ? `${target} next.` : go}`;
    }
  }

  const pins: { at: Point; art: ReactNode; under?: boolean }[] = [];
  const focus = over ? goal : scores[seat];
  for (const h of c.hoops) {
    // On the long course a hoop shows whichever of its numbers comes next.
    let n = c.route.findIndex((x, i) => i >= focus && same(x, h));
    if (n < 0) n = c.route.findLastIndex((x) => same(x, h));
    pins.push({
      at: tagAt(h, c),
      under: true,
      art: <Tag n={n + 1} lit={same(next, h)} done={n < focus} />,
    });
  }
  if (play)
    for (const p of play.scored) {
      const age = t - p.t;
      if (age < 0 || age > 1.4) continue;
      pins.push({
        at: targetOf(c, p.n - 1),
        art: (
          <text
            className="croq-call"
            y={-44 - Math.min(1, age * 3) * 16}
            textAnchor="middle"
            opacity={age > 1 ? (1.4 - age) / 0.4 : 1}
          >
            +1
          </text>
        ),
      });
    }

  const left = play ? (shots.landed ? play.left : play.had - 1) : state.over ? 0 : state.left;
  const round = play ? play.round : state.round;

  return (
    <Board accent="leaf" material="wood" width={940} className="croq">
      <Seats
        turn={shots.lit}
        scores={scores}
        goal={goal}
        compact={scores.length > 2}
        label={`First to ${goal}`}
      />
      <ShotTable
        {...shots.table}
        round={`${state.replays.count}:${kind}`}
        arena={seen(c)}
        spots={spots}
        body={swing ? state.beside : state.turn}
        ball={look}
        gesture="flick"
        toward={toward}
        power={0.4}
        margin={MARGIN}
        verb="Hit"
        label="Croquet lawn"
        pins={pins}
        preview={(shot, a) => (
          <Aim
            c={c}
            r={ready(state, shot, kind)}
            beside={state.beside}
            power={a.power}
            held={a.held}
          />
        )}
        over={
          <>
            {c.hoops.map((h) => (
              <HoopBar
                key={`${h.x},${h.y}`}
                h={h}
                lit={same(next, h)}
                clips={scores.flatMap((n, i) => (i !== seat && same(c.route[n], h) ? [i] : []))}
              />
            ))}
            {play && t < 0.05 && (
              <Mallet
                at={play.from[play.body]!}
                shot={play.shot}
                back={Math.max(0, Math.min(1, -t / 0.15)) * (play.shot.power / 1000)}
                seat={play.body}
              />
            )}
          </>
        }
        tools={
          swing ? (
            <Choice<Kind>
              label="Kind of shot"
              value={kind}
              onChange={setKind}
              options={KINDS.map((k) => ({ value: k, label: KIND_NAMES[k] }))}
            />
          ) : (
            <span className="croq-left">
              <span>{round >= c.rounds ? 'Last round' : `Round ${round}`}</span>
              <b data-left={left}>
                {Array.from({ length: Math.min(left, 3) }, (_, i) => (
                  <i key={i} />
                ))}
                {over
                  ? 'Finished'
                  : left
                    ? shotsWord(left)
                    : play && !shots.landed
                      ? 'Rolling'
                      : 'Next turn'}
              </b>
            </span>
          )
        }
        onShoot={
          live
            ? (shot) => {
                const stroke: Stroke = { x: shot.x, y: shot.y, power: shot.power };
                if (paired) stroke.kind = kind;
                send(() => move('hit', stroke));
              }
            : undefined
        }
      >
        <Lawn c={c} />
        {c.garden && <Grounds c={c} />}
        {c.hoops.map((h) => {
          if (same(next, h)) return <Arrow key={`${h.x},${h.y}`} h={next!} strong />;
          const n = c.route.findIndex((x, i) => i >= focus && same(x, h));
          return n < 0 ? null : <Arrow key={`${h.x},${h.y}`} h={c.route[n]} edged={!!c.garden} />;
        })}
        <Stake at={c.stake} lit={!over && !next} />
        {live && !paired && (
          <circle
            cx={state.spots[seat]![0]}
            cy={state.spots[seat]![1]}
            r={R + 7}
            fill="none"
            stroke="var(--z-paper)"
            strokeWidth={4}
          />
        )}
      </ShotTable>
      <p className="z-hidden">
        {`Round ${state.round} of ${c.rounds}. ${over ? '' : `Next: ${goalName(scores[seat])}.`}`}
      </p>
      <Status turn={live && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
