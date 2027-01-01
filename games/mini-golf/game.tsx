import { useMemo } from 'react';
import {
  Board,
  defineGame,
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
import { ballOf, cupArt, flag, MARGIN, scenery } from './art';
import { choose, wayAhead } from './bot';
import { COURSES, ground } from './course';
import { makeCourse } from './make';
import { dist, MOST, type Putt, parOf, putt, start, total, totals, winners } from './round';
import './style.css';

const strokes = (n: number) => (n === 1 ? '1 stroke' : `${n} strokes`);

export const game = defineGame({
  name: 'Mini Golf',
  description: 'Putt a fresh course of bumpers, sand, and ponds, and finish in the fewest strokes.',
  seats: [1, 4],
  settings: {
    holes: {
      type: 'choice',
      label: 'Holes',
      default: '5',
      options: [
        { value: '3', label: '3 holes' },
        { value: '5', label: '5 holes' },
        { value: '9', label: '9 holes' },
      ],
    },
    course: {
      type: 'choice',
      label: 'Course',
      default: 'new',
      options: [
        { value: 'new', label: 'New every round' },
        { value: 'classic', label: 'Classic holes' },
      ],
    },
  },
  daily: { optional: true, attempts: 1 },
  setup: ({ seats, settings, random, daily }) => {
    if (daily) return start(seats, makeCourse(random, 5));
    const n = Number(settings.holes) || 5;
    if (settings.course !== 'classic') return start(seats, makeCourse(random, n));
    const picked = random
      .shuffle(COURSES.map((_, i) => i))
      .slice(0, n)
      .sort((a, b) => a - b);
    return start(
      seats,
      picked.map((i) => COURSES[i]),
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
  const shots = useShots(state.replays, (p) => ground(state.holes[p.hole]), {
    speed: 1.2,
    sounds: { launch: 'tok', out: 'splash' },
    outcome: (p) => (p.end === 'in' ? 'good' : p.end === 'out' ? 'oops' : null),
    linger: (p) => (p.end === 'in' || p.end === 'out' ? 1.4 : p.end ? 1 : 0.3),
  });
  const { play } = shots;
  const live = table.active && !shots.busy;
  const solo = state.cards.length === 1;
  const index = play ? play.hole : state.at;
  const c = state.holes[index];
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
    [state.replays.count, state.holes[state.at].name, state.holes[state.at].cup.join()],
  );

  const look = (i: number) => (solo ? ballOf('Ball') : ballOf(`${table.whose(i)} ball`, i));

  const told = (p: Putt) => {
    const who = solo || table.name(p.seat) === 'You' ? '' : `${table.name(p.seat)}: `;
    if (p.end === 'in') return who + call(p.strokes, state.holes[p.hole].par);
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
      const prior = state.at - 1;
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
    <Board accent="leaf" width={1000} className="golf">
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
              label: `${k + 1}. ${h.name}`,
              value: [h.par, ...state.cards.map((card) => card[k])],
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
          arena={ground(c)}
          spots={[ball]}
          gesture="pull"
          guide="path"
          sight={300}
          verb="Putt"
          label={`Hole ${index + 1}, ${c.name}`}
          margin={MARGIN}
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
          pins={[
            { at: c.cup, art: cupArt(), under: true },
            ...(near && live ? [] : [{ at: c.cup, art: flag(index + 1, c.cup) }]),
          ]}
          toward={ball && ahead ? [ahead[0] - ball[0], ahead[1] - ball[1]] : undefined}
          power={
            ball && ahead
              ? ground(c).powerFor(dist(ball, ahead) + (ahead === c.cup ? 60 : 0)) / 1000
              : 0.5
          }
          onShoot={live ? (shot) => send(() => move('putt', shot)) : undefined}
        >
          {scenery(c)}
        </ShotTable>
      )}
      <Status turn={live && !solo && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
