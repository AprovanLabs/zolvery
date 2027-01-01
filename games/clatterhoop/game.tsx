import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  type ClipSound,
  defineGame,
  leaders,
  type Point,
  playSound,
  Seats,
  type Shot,
  Stat,
  Stats,
  Status,
  seatColor,
  toShot,
  useReplay,
  useRoom,
  useSend,
  useSoundLoop,
  useTable,
  type ViewProps,
} from 'zolvery';
import { type Flight, fly, holeOf, LEAN, LIP, START, W } from './alley';
import { choose } from './bot';
import { useFlick } from './control';
import { BALLS, PER_TURN, type Play, roll, start } from './match';
import { Alley, Gauge, Guide, HoopBall, Mark, Tray, VIEW, Won } from './table';
import './style.css';

export const game = defineGame({
  name: 'Clatterhoop',
  description: 'Flick balls up the ramp and drop them into the rings.',
  seats: [1, 2],
  setup: ({ seats }) => start(seats),
  turn: (s) => s.turn,
  moves: {
    roll(s, shot: Shot) {
      roll(s, shot);
    },
  },
  end: (s) => {
    if (!s.over) return null;
    if (s.scores.length === 1) return { winners: [0], label: `Scored ${s.scores[0]} points` };
    return { winners: leaders(s.scores) };
  },
  bot: (s, { strength, random }) => ['roll', choose(s, strength, random)],
  boards: {
    best: {
      title: 'Best score',
      period: 'all',
      when: (_, f) => f.seats === 1,
      score: (s) => s.scores[0],
    },
    week: {
      title: 'Best this week',
      period: 'week',
      when: (_, f) => f.seats === 1,
      score: (s) => s.scores[0],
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

const SPEED = 1.15;
const SINK = 0.16;
const GLOW = 0.9;
const PITCH: Record<number, number> = { 20: -3, 30: 0, 40: 4, 50: 7 };

type Clip = Flight & { sounds: ClipSound[]; rest: number; wait: number };

/** A flight to show, after `wait` seconds so another player's roll can be followed. */
function clipOf(p: Play, wait: number): Clip {
  const f = fly(p.shot, true);
  for (let i = 0; i < f.track.length; i += 4) f.track[i] += wait;
  for (let i = 0; i < f.knocks.length; i += 2) f.knocks[i] += wait;
  f.lift += wait;
  f.land += wait;
  f.time += wait;
  const power = p.shot.power / 1000;
  const sounds: ClipSound[] = [
    { t: wait, sound: 'rollAlong', force: 0.5 + 0.5 * power, pitch: Math.round(power * 6) - 2 },
    { t: f.lift, sound: 'tok', force: 0.3 + 0.3 * power },
    { t: f.land, sound: 'knock', force: 0.5 + 0.4 * power },
  ];
  for (let i = 0; i < f.knocks.length; i += 2)
    sounds.push({ t: f.knocks[i], sound: 'clack', force: 0.3 + 0.6 * f.knocks[i + 1] });
  sounds.push({ t: f.time, sound: 'drop' });
  if (p.points >= 100)
    sounds.push(
      { t: f.time, sound: 'bonus', delay: 120 },
      { t: f.time, sound: 'cheer', force: 0.6, delay: 200 },
    );
  else if (p.points >= 20)
    sounds.push({ t: f.time, sound: 'note', pitch: PITCH[p.points], delay: 100 });
  sounds.sort((a, b) => a.t - b.t);
  const rest = p.points >= 100 ? 1.1 : p.extra ? 1.4 : p.ends ? 0.8 : wait ? 0.45 : GLOW;
  return { ...f, sounds, rest, wait };
}

/** Where the ball is `t` seconds into a flight. */
function along(f: Flight, t: number): [number, number, number] {
  const k = f.track;
  const n = k.length / 4;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (k[mid * 4] <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = lo * 4;
  const b = Math.min(n - 1, lo + 1) * 4;
  const span = k[b] - k[a];
  const u = span > 0 ? Math.max(0, Math.min(1, (t - k[a]) / span)) : 0;
  return [
    k[a + 1] + (k[b + 1] - k[a + 1]) * u,
    k[a + 2] + (k[b + 2] - k[a + 2]) * u,
    k[a + 3] + (k[b + 3] - k[a + 3]) * u,
  ];
}

interface Loose {
  id: number;
  play: Play;
  clip: Clip;
  t: number;
}

/** Balls left rolling when the next one is thrown early. */
function useLoose() {
  const [list, setList] = useState<Loose[]>([]);
  const now = useRef<Loose[]>([]);
  const on = list.length > 0;
  useEffect(() => {
    if (!on) return;
    let before = performance.now();
    let id = requestAnimationFrame(function tick(stamp) {
      const dt = (Math.min(100, Math.max(0, stamp - before)) / 1000) * SPEED;
      before = stamp;
      now.current = now.current
        .map((l) => {
          const t = l.t + dt;
          for (const { t: at, sound, ...o } of l.clip.sounds)
            if (at > l.t && at <= t) playSound(sound, o);
          return { ...l, t };
        })
        .filter((l) => l.t < l.clip.time + GLOW);
      setList(now.current);
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [on]);
  const add = (l: Loose) => {
    now.current = [...now.current, l].slice(-3);
    setList(now.current);
  };
  return { list, add };
}

const way = (lean: number) => {
  const side = lean < 0 ? 'left' : 'right';
  const a = Math.abs(lean);
  if (a < 0.02) return 'straight ahead';
  if (a < 0.12) return `slightly ${side}`;
  if (a < 0.22) return side;
  if (a < 0.3) return `toward the ${side} corner`;
  return `far ${side}`;
};

export default function View({ state, result, move, me }: ViewProps<typeof game>) {
  const table = useTable();
  const room = useRoom();
  const [sent, setSent] = useState(-1);
  const [missed, setMissed] = useState(false);
  const send = useSend((o) => {
    if (!o.ok) setSent(-1);
  });
  const show = useReplay(
    state.replays,
    (p) => clipOf(p, table.shared || p.seat === me ? 0 : 0.45),
    { lead: 0, rest: 0.3, speed: SPEED },
  );
  const loose = useLoose();
  const { play, clip } = show;
  const solo = state.scores.length === 1;
  const count = state.replays.count;

  // The next ball can go while this one is still rolling.
  const early = !!play && !!clip && table.active && !play.ends && play.seat === state.turn;
  const pending = sent === count;
  const live = table.active && !pending && (!show.busy || early);

  const { bind, aiming, keys } = useFlick({
    lean: LEAN,
    gain: 0.8,
    onFlick: live
      ? ({ lean, power }) => {
          if (play && clip) {
            loose.add({ id: count, play, clip, t: show.t });
            show.skip();
          }
          setMissed(false);
          setSent(count);
          send(() => move('roll', toShot(lean, -1, power)));
        }
      : undefined,
    onMiss: () => setMissed(true),
    onSkip: show.busy && !table.active ? show.skip : undefined,
  });

  const balls: Loose[] =
    play && clip ? [...loose.list, { id: count, play, clip, t: show.t }] : loose.list;
  const flying = balls.filter((b) => b.t < b.clip.time);
  const scores = state.scores.map((n, i) =>
    flying.reduce((m, b) => (b.play.seat === i ? m - b.play.points : m), n),
  );
  const seat = play ? play.seat : state.turn;
  const color = (i: number) => (solo ? '#c98a52' : seatColor(i));
  const used = play ? play.n + 1 : state.rolls[seat].length + (pending ? 1 : 0);
  const total = play?.extra && !show.landed ? state.balls - PER_TURN : state.balls;
  const left = Math.max(0, total - used);
  const ready =
    !result && !state.over && !pending && (!play || (early && !!clip && show.t >= clip.lift));
  const glowing = balls.filter((b) => b.t >= b.clip.time).at(-1);
  const rolling = flying.some((b) => b.t > b.clip.land);
  useSoundLoop('rolling', rolling ? 0.35 : 0);

  const done =
    state.rolls[state.turn].length - flying.filter((b) => b.play.seat === state.turn).length;
  const mine = state.replays.recent.findLast((p) => p.seat === state.turn && p.n < done);
  const shot = mine?.shot;
  const landed = useMemo(() => (shot ? fly(shot).at : null), [shot?.x, shot?.y, shot?.power]);
  const fresh = state.rolls[state.turn].length === 0;

  let hint: string;
  if (play && show.landed && play.extra) hint = `Tied! ${PER_TURN} more balls each.`;
  else if (play && !live && !early) {
    if (show.landed)
      hint = play.points >= 100 ? 'Corner bonus! 100 points.' : `${play.points} points.`;
    else hint = show.waiting || 'Rolling…';
  } else if (state.over) {
    const [a, b] = state.scores;
    hint = solo
      ? `Best roll: ${Math.max(...state.rolls[0])} points.`
      : a === b
        ? `Tied at ${a}.`
        : `${table.say(leaders(state.scores)[0], 'win', 'wins')} ${Math.max(a, b)} to ${Math.min(a, b)}.`;
  } else if (result) hint = 'The game is over.';
  else if (!live && !pending) hint = table.waiting;
  else if (keys)
    hint =
      (aiming?.power ?? null) === null
        ? 'Arrows aim. Space starts the meter.'
        : 'Press Space again to roll.';
  else if (missed) hint = 'Swipe up quickly and let go.';
  else if (fresh && (solo || state.replays.count < PER_TURN * 2))
    hint = 'Flick up to roll. Faster goes farther.';
  else if (left === 1) hint = 'Last ball.';
  else if (left === 0) hint = 'Rolling…';
  else if (glowing && glowing.play.points >= 100) hint = 'Corner bonus! 100 points.';
  else if (state.balls > BALLS && used === state.balls - PER_TURN)
    hint = 'Extra balls to break the tie.';
  else if (solo) hint = used < 3 ? 'Corner holes are worth 100.' : '';
  else hint = table.turnOf(state.turn);

  const wide = !room.portrait;
  const tall = wide ? Math.min(860, room.height - 24) : Math.max(340, room.height - 150);
  const width = Math.round(Math.max(230, (tall * VIEW.w) / VIEW.h));
  const push = aiming ? Math.min(70, aiming.push * 260) : 0;

  return (
    <Board
      accent="sea"
      fill={false}
      steady={false}
      width={wide ? width + 320 : Math.max(width, 360) + 24}
      className="hoop"
    >
      <div className="hoop-play" data-wide={wide || undefined}>
        <div className="hoop-head">
          {solo ? (
            <Stats className="hoop-stats">
              <Stat label="Score" value={<span data-score>{scores[0]}</span>} />
              <Stat label="Balls" value={<span data-left>{left}</span>} />
            </Stats>
          ) : (
            <Seats
              turn={show.lit}
              scores={scores}
              notes={state.rolls.map((r, i) => {
                const n = Math.max(0, total - (play && i === seat ? used : r.length));
                return n === 1 ? '1 ball' : `${n} balls`;
              })}
            />
          )}
        </div>
        <div
          {...bind}
          className="hoop-stage"
          style={{ width }}
          role="application"
          aria-label="Alley"
          aria-roledescription="rolling alley"
          data-live={live || undefined}
          data-busy={show.busy || pending || undefined}
          data-rolls={count - flying.length}
        >
          <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} aria-hidden="true">
            <Alley lit={glowing ? glowing.play.ring : null} />
            <Tray left={ready ? left - 1 : left} color={color(seat)} />
            {live && landed && <Mark at={landed} />}
            {aiming?.keys && (
              <Gauge power={aiming.power ?? 0} last={mine ? mine.shot.power / 1000 : null} />
            )}
            {aiming && (aiming.keys || aiming.push > 0.03) && (
              <Guide lean={aiming.lean} far={aiming.keys ? START - LIP + 150 : START - LIP} />
            )}
            {ready && (
              <g key={count} className="hoop-ready">
                <HoopBall
                  x={W / 2 + (aiming?.lean ?? 0) * push}
                  y={START - push}
                  color={color(seat)}
                />
              </g>
            )}
            {balls.map((b) => {
              const after = b.t - b.clip.time;
              if (after > SINK) return null;
              const [x, y, z] = along(b.clip, b.t);
              const trail: Point[] = [];
              if (z > 0)
                for (let i = 1; i <= 4; i++) {
                  const u = b.t - 0.04 - i * 0.04;
                  if (u < b.clip.lift) break;
                  const [a, c] = along(b.clip, u);
                  trail.push([a, c]);
                }
              return (
                <HoopBall
                  key={b.id}
                  x={x}
                  y={y}
                  z={z}
                  trail={trail}
                  color={color(b.play.seat)}
                  size={after > 0 ? 1 - (after / SINK) * 0.8 : 1}
                />
              );
            })}
            {glowing && (
              <Won key={glowing.id} at={holeOf(glowing.play.ring)} points={glowing.play.points} />
            )}
          </svg>
          <p className="z-hidden" aria-live="polite">
            {aiming?.keys ? `Aiming ${way(aiming.lean)}.` : ''}
          </p>
        </div>
        <Status
          className="hoop-hint"
          turn={!solo && (live || pending) && state.turn}
          done={!!result && !show.busy}
        >
          {hint}
        </Status>
      </div>
    </Board>
  );
}
