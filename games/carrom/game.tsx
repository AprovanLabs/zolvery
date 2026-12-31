import { type ReactNode, useMemo, useRef } from 'react';
import {
  type Ball,
  BallIcon,
  Board,
  defineGame,
  type Point,
  type Roll,
  Seats,
  ShotTable,
  type Spots,
  Stat,
  Stats,
  Status,
  seatColor,
  useSend,
  useShots,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose, opening } from './bot';
import {
  EACH,
  type Flick,
  first,
  flick,
  HI,
  LO,
  left,
  lineY,
  MID,
  MOST,
  nearest,
  owner,
  type Play,
  POCKETS,
  QUEEN,
  R,
  SIZE,
  start,
  sunk,
  TABLE,
  TOP,
  TRICKS,
  TRIES,
  type Trick,
} from './rules';
import { makeTricks } from './tricks';
import './style.css';

const points = (n: number) => (n === 1 ? '1 point' : `${n} points`);

export const game = defineGame({
  name: 'Carrom',
  description: 'Slide your striker, flick your discs into the corner pockets, and cover the queen.',
  seats: [1, 2],
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ seats, random }) => start(random, seats === 1 ? makeTricks(random) : undefined),
  turn: (s) => s.turn,
  moves: {
    flick(s, shot: Flick) {
      flick(s, shot);
    },
  },
  end: (s) => {
    if (!s.over) return null;
    if (s.solo) return { winners: [0], label: `${s.solo.points} of ${TOP} points` };
    return { winners: [s.winner!] };
  },
  bot: (s, { strength, random }) => ['flick', choose(s, strength, random)],
  boards: {
    today: {
      title: "Today's trick shots",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => s.solo?.points ?? null,
    },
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

const FRAME = 28;
const RANGE: [number, number] = [0.15, 1];
const STRIKER: Ball = { name: 'Striker', puck: true, mark: 'diamond' };
// The crown is painted into the queen's fill, so it travels and drops with her.
const CROWN: Ball = { name: 'Queen', color: 'url(#flick-queen)' };
const CROWN_PATH = 'M-12 9L-14 -8L-6 -1L0 -11L6 -1L14 -8L12 9Z';

function Crown() {
  return (
    <g>
      <circle r={R} fill="var(--z-ink)" />
      <path
        d={CROWN_PATH}
        fill="var(--z-gold)"
        stroke="var(--z-gold)"
        strokeWidth={3}
        strokeLinejoin="round"
      />
    </g>
  );
}
const HELPER: Ball = { name: 'Orange disc', seat: 1, puck: true };
const BLOCKER: Ball = { name: 'Blocker', color: 'var(--z-faint)', puck: true, mark: 'bar' };

const HINTS: Record<Trick['kind'], string> = {
  straight: 'Line up behind the disc and flick it in.',
  cut: 'Cut the disc into the pocket.',
  gap: 'Find the gap between the blockers.',
  pair: 'Hit the orange disc to drive the blue one in.',
  bank: 'Rebound off the far wall into a near pocket.',
};

// Turns the board around for the player who sits at the top.
const flip = (p: Point): Point => [SIZE - p[0], SIZE - p[1]];
const flipAll = (spots: Spots): Spots => spots.map((p) => p && flip(p));
const turnBack = (d: Point): Point => [-d[0], -d[1]];
const flipped = new WeakMap<Roll, Roll>();
function flipRoll(r: Roll): Roll {
  let out = flipped.get(r);
  if (!out) {
    out = {
      ...r,
      spots: flipAll(r.spots),
      drops: r.drops.map((d) => ({ ...d, at: flip(d.at), hole: 3 - d.hole })),
      track: r.track && { ...r.track, frames: r.track.frames.map((f) => f.map((v) => SIZE - v)) },
    };
    flipped.set(r, out);
  }
  return out;
}

function Baseline({ y, seat, on }: { y: number; seat: number; on: boolean }) {
  return (
    <g opacity={on ? 1 : 0.5}>
      <rect
        x={LO - R}
        y={y - R}
        width={HI - LO + 2 * R}
        height={2 * R}
        rx={R}
        fill={seatColor(seat)}
        fillOpacity={on ? 0.6 : 0.4}
        stroke="var(--z-ink)"
        strokeWidth={3}
      />
      {[LO, HI].map((x) => (
        <circle
          key={x}
          cx={x}
          cy={y}
          r={R * 0.45}
          fill={seatColor(seat)}
          stroke="var(--z-ink)"
          strokeWidth={3}
        />
      ))}
    </g>
  );
}

function Surface({ lines }: { lines: { y: number; seat: number; on: boolean }[] }) {
  return (
    <g>
      <defs>
        <pattern id="flick-queen" width={1} height={1} viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`}>
          <rect x={-R} y={-R} width={2 * R} height={2 * R} fill="var(--z-ink)" />
          <Crown />
        </pattern>
      </defs>
      <rect
        x={-FRAME + 2}
        y={-FRAME + 2}
        width={SIZE + 2 * FRAME - 4}
        height={SIZE + 2 * FRAME - 4}
        rx={30}
        fill="var(--z-deep)"
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <rect
        width={SIZE}
        height={SIZE}
        rx={8}
        fill="#cfd6e2"
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <g fill="none" stroke="var(--z-deep)" strokeOpacity={0.28} strokeWidth={3}>
        <circle cx={MID} cy={MID} r={160} />
        <circle cx={MID} cy={MID} r={R + 6} />
      </g>
      {lines.map((l) => (
        <Baseline key={l.seat} {...l} />
      ))}
      {POCKETS.map((h) => (
        <circle key={h.at.join()} cx={h.at[0]} cy={h.at[1]} r={h.r + 2} fill="var(--z-ink)" />
      ))}
    </g>
  );
}

const discs = (n: number) => (n === 1 ? 'a disc' : `${n} discs`);

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, TABLE, {
    speed: 1.15,
    linger: (p) => (p.solo || p.foul || p.queen || p.early ? 1.2 : 0.5),
  });
  const { play } = shots;
  const live = table.active && !shots.busy;
  const solo = state.solo;
  const turned = table.bottom === 1;
  const count = state.replays.count;

  const spots = useMemo(() => (turned ? flipAll(state.spots) : state.spots), [state.spots, turned]);
  const toward = useMemo(() => {
    const d = opening(state);
    return turned ? turnBack(d) : d;
  }, [count, turned]);

  // Where the striker was last slid to, so a step can hop over a disc in the way.
  const slid = useRef({ count, x: 0 });
  const place = (p: Point): Point => {
    const [x] = turned ? flip(p) : p;
    const was =
      slid.current.count === count && slid.current.x ? slid.current.x : state.spots[0]![0];
    const step = x - was;
    const way = Math.abs(step) <= R + 1 ? Math.sign(step) : 0;
    const to = nearest(state.spots, state.turn, x, way);
    slid.current = { count, x: to };
    const q: Point = [to, lineY(state.turn)];
    return turned ? flip(q) : q;
  };

  const look = (n: number): Ball => {
    if (n === 0) return STRIKER;
    if (n === QUEEN) return CROWN;
    const seat = owner(n);
    if (solo) {
      if (!seat) return { seat: 0, puck: true, name: 'Target disc', target: true };
      const kind = solo.tricks[play?.solo?.at ?? solo.at].kind;
      return kind === 'pair' && n === first(1) ? HELPER : BLOCKER;
    }
    return { seat, puck: true, name: `${table.whose(seat)} disc` };
  };

  const told = (p: Play): string => {
    const say = (verb: string) => table.say(p.seat, verb, verb);
    if (p.solo) {
      if (p.sunk.length) return `In! ${points(TRIES - p.solo.tries)}.`;
      const miss = p.foul ? 'Foul.' : 'Missed.';
      return p.solo.tries + 1 >= TRIES ? `${miss} Out of tries.` : miss;
    }
    const mine = p.sunk.filter((n) => owner(n) === p.seat).length;
    const theirs = p.sunk.length - mine;
    if (p.foul) {
      const back = p.back.filter((n) => n !== QUEEN).length;
      const what = [back ? discs(back) : '', p.queen ? 'the queen' : ''].filter(Boolean);
      return `${say('fouled')}.${what.length ? ` ${cap(what.join(' and '))} ${back + (p.queen ? 1 : 0) > 1 ? 'go' : 'goes'} back.` : ''}`;
    }
    if (p.queen === 'kept') return `${say('covered')} the queen.`;
    if (p.queen === 'cover') return `${say('pocketed')} the queen.`;
    if (p.queen === 'back') return 'The queen goes back.';
    if (p.early) return 'Cover the queen before the last disc.';
    if (mine) return `${say('pocketed')} ${discs(mine)}.`;
    if (theirs)
      return `${say('pocketed')} ${discs(theirs)} for ${table.name(1 - p.seat) === 'You' ? 'you' : table.name(1 - p.seat)}.`;
    return '';
  };

  const last = shots.last;
  const before = last ? told(last) : '';
  let hint: string;
  if (play)
    hint = shots.landed
      ? told(play) || `${table.say(play.seat, 'missed', 'missed')}.`
      : shots.waiting || 'Sliding…';
  else if (state.over)
    hint = solo
      ? before || 'Out of tries.'
      : `${table.say(state.winner!, 'win', 'wins')}. ${state.why}.`;
  else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else if (solo) {
    const kind = solo.tricks[solo.at].kind;
    hint = `${before} ${HINTS[kind]}`.trim();
  } else {
    const me = state.turn;
    const spare = MOST - state.shots[me];
    let next =
      last?.again && last.seat === me ? `${table.say(me, 'go', 'goes')} again.` : table.turnOf(me);
    if (count === 0) next = 'Drag the striker along the line, aim, then pull the power bar.';
    else if (state.cover) next = 'Pocket one of your discs to cover it.';
    else if (spare === 1) next += ' Last flick.';
    else if (state.spots[QUEEN] && left(state.spots, me) === 1 && !last?.early)
      next += ' Cover the queen first.';
    else if (state.shots[me] < 2 && !before) next += ' Drag the striker to slide it.';
    hint = before ? `${before} ${next}` : next;
  }

  const seatNow = play ? play.seat : state.turn;
  const lines = (solo ? [0] : [0, 1]).map((seat) => ({
    seat,
    y: lineY(turned ? 1 - seat : seat),
    on: seat === seatNow && !(state.over && !play),
  }));

  const playback =
    turned && shots.table.roll
      ? {
          ...shots.table,
          roll: flipRoll(shots.table.roll),
          coming: shots.table.coming && {
            ...shots.table.coming,
            shot: {
              ...shots.table.coming.shot,
              x: -shots.table.coming.shot.x,
              y: -shots.table.coming.shot.y,
            },
          },
        }
      : shots.table;

  let head: ReactNode;
  let tools: ReactNode;
  if (solo) {
    const was = play?.solo;
    const gain = play && shots.landed && play.sunk.length ? TRIES - was!.tries : 0;
    const at = was ? was.at : solo.at;
    const tries = was ? was.tries + 1 : solo.tries;
    head = (
      <Stats>
        <Stat label="Trick shot" value={`${at + 1}/${TRICKS}`} />
        <Stat label="Tries left" value={TRIES - tries} />
        <Stat label="Points" value={was ? was.points + gain : solo.points} />
      </Stats>
    );
  } else {
    const score = [0, 1].map((i) =>
      play
        ? sunk(play.from, i) +
          (shots.landed
            ? play.sunk.filter((n) => owner(n) === i).length -
              play.back.filter((n) => owner(n) === i && !play.from[n]).length
            : 0)
        : sunk(state.spots, i),
    );
    const held = !play
      ? state.queen
      : shots.landed && play.queen === 'kept'
        ? play.seat
        : play.held;
    head = (
      <Seats
        turn={shots.lit}
        label="Discs pocketed"
        scores={score.map((n, i) => (
          <span className="flick-score" title={`${n} of ${EACH} discs pocketed`}>
            <span className="flick-chips">
              <BallIcon seat={i} puck size={16} />
              {held === i && (
                <svg
                  className="z-ball-icon"
                  viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`}
                  width={16}
                  height={16}
                  role="img"
                  aria-label="Queen"
                >
                  <Crown />
                </svg>
              )}
            </span>
            <b>
              {n}
              <small>/{EACH}</small>
            </b>
          </span>
        ))}
      />
    );
    const spare = play ? (play.spare ?? 0) : MOST - state.shots[state.turn];
    tools = (
      <span className="flick-spare" title={`Each player gets ${MOST} flicks`}>
        <b>{spare}</b> {spare === 1 ? 'flick' : 'flicks'} left
      </span>
    );
  }
  const breaking = !solo && count === 0;

  return (
    <Board accent="stone" width={720} className="flick">
      {head}
      <ShotTable
        {...playback}
        arena={TABLE}
        spots={spots}
        margin={FRAME}
        label="Game board"
        verb="Flick"
        sight={solo?.tricks[solo.at].kind === 'bank' ? 900 : 260}
        range={RANGE}
        toward={toward}
        power={breaking ? 1 : 0.6}
        ball={look}
        place={place}
        tools={tools}
        onShoot={
          live
            ? (shot, at) => {
                const [x] = turned ? flip(at) : at;
                const s = turned ? { ...shot, x: -shot.x + 0, y: -shot.y + 0 } : shot;
                send(() => move('flick', { ...s, at: x }));
              }
            : undefined
        }
      >
        <Surface lines={lines} />
      </ShotTable>
      <Status turn={live && !solo && state.turn} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}

function cap(t: string) {
  return t[0].toUpperCase() + t.slice(1);
}
