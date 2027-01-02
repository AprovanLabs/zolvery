import type { ReactNode } from 'react';
import {
  type Arena,
  alternateSides,
  type Ball,
  BallIcon,
  Board,
  Choice,
  defineGame,
  type Point,
  type Roll,
  Seats,
  ShotTable,
  SportTrail,
  type Spots,
  Status,
  spotsAt,
  TableBar,
  TEAM_NAMES,
  teamOf,
  useDraft,
  useKeys,
  useSend,
  useShots,
  useSoundLoop,
  useTable,
  type ViewProps,
} from 'zolvery';
import { BallFace, Court, EDGE, Guide, JackFace, Ring } from './art';
import { choose } from './bot';
import { GROUND, gap, H, heightAt, JACK, play, R, START, type Thrown, TOUCH } from './ground';
import {
  EACH,
  lane,
  nextBody,
  outcome,
  type Play,
  sideLeft,
  sideOf,
  start,
  type Throw,
  tally,
  toss,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Bocce',
  description:
    'Roll your balls closer to the little pallino than your opponent, or knock theirs away.',
  seats: [2, 4],
  teams: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'Play to',
      description: 'A traditional game goes to 12.',
      default: '5',
      options: [
        { value: '5', label: '5 points' },
        { value: '7', label: '7 points' },
        { value: '12', label: '12 points' },
      ],
    },
  },
  setup: ({ settings, seats, random }) => start(Number(settings.goal) || 5, seats, random),
  turn: (s) => s.turn,
  moves: {
    toss(s, t: Throw, { random }) {
      toss(s, t, random);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['toss', choose(s, strength, random)],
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

type Style = 'roll' | 'lob';
type Shown = Thrown & { drawn: Roll };

/** The court as replays see it. A ball in the air is drawn apart. */
const SEEN: Arena = {
  ...GROUND,
  roll(spots, body, shot) {
    const r = play(spots, body, shot, true);
    const f = r.flight;
    if (f) r.hits.unshift({ body, other: -1, t: f.time, force: 0.5 });
    let drawn: Roll = r;
    if (f && r.track) {
      const lead = Math.round(f.time * r.track.rate);
      const frames = r.track.frames.map((row, k) => {
        if (k >= lead) return row;
        const out = row.slice();
        out[body * 2] = NaN;
        out[body * 2 + 1] = NaN;
        return out;
      });
      drawn = { ...r, track: { rate: r.track.rate, frames } };
    }
    const shown: Shown = { ...r, drawn };
    return shown;
  },
};

const points = (n: number) => (n === 1 ? '1 point' : `${n} points`);
const calm = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const shots = useShots(state.replays, SEEN, {
    speed: 1.15,
    sounds: { launch: 'throw', hit: 'clack', bump: 'knock' },
    outcome: (p) => (p.tally ? (p.tally.points ? 'score' : 'sweep') : null),
    linger: (p) => (p.tally ? 2.8 : 0.6),
  });
  const { play: now, t } = shots;
  const clip = shots.clip as Shown | null;
  const live = table.active && !shots.busy;
  const [style, setStyle] = useDraft<Style>('roll', state.replays.count);
  const n = state.left.length;
  const alone = !table.shared && table.name(table.bottom) === 'You';
  const mySide = teamOf(table.bottom);

  useKeys(
    live
      ? (key) => {
          if (key === '1') setStyle('roll');
          else if (key === '2') setStyle('lob');
          else if (key === 'l' || key === 'L') setStyle(style === 'lob' ? 'roll' : 'lob');
          else return;
          return true;
        }
      : undefined,
  );

  const flight = clip?.flight;
  const flying = !!flight && t < flight.time;
  const lying: Spots = clip ? spotsAt(clip, t) : state.spots;
  let speed = 0;
  let mover = -1;
  let vel: Point = [0, 0];
  if (clip && t > 0 && !shots.landed && !flying) {
    const before = spotsAt(clip, Math.max(flight?.time ?? 0, t - 0.05));
    lying.forEach((p, i) => {
      const q = before[i];
      if (!p || !q) return;
      const v = gap(p, q) * 20;
      if (v > speed) {
        speed = v;
        mover = i;
        vel = [(p[0] - q[0]) * 20, (p[1] - q[1]) * 20];
      }
    });
  }
  useSoundLoop('rolling', speed > 60 ? Math.min(0.6, 0.15 + speed / 1200) : 0);

  const scores = now ? now.scores.slice() : state.scores;
  if (now?.tally && shots.landed) scores[now.tally.side] += now.tally.points;
  const left = now ? now.left.map((v, i) => (i === now.seat ? v - 1 : v)) : state.left;
  const resting: Spots | null = now ? (shots.landed && clip ? clip.spots : null) : state.spots;
  const held = tally(resting ?? now?.from ?? []);
  const final = now ? !!now.tally && shots.landed : state.over;

  const does = (side: number, plain: string, third: string) => {
    if (n === 2) return table.say(side, plain, third);
    if (alone) return side === mySide ? `You ${plain}` : `They ${plain}`;
    return `${TEAM_NAMES[side]} ${third}`;
  };
  const owner = (side: number) =>
    n === 2
      ? table.whose(side)
      : alone
        ? side === mySide
          ? "Your team's"
          : "Other team's"
        : `${TEAM_NAMES[side]} team's`;
  const standing = () =>
    held.points ? `${does(held.side, 'hold', 'holds')} ${points(held.points)}.` : '';
  const scored = (p: Play) =>
    !p.tally
      ? ''
      : p.tally.points
        ? `${does(p.tally.side, 'score', 'scores')} ${points(p.tally.points)}.`
        : 'Nobody scores.';

  const body = state.over ? 1 : nextBody(state);
  const side = teamOf(state.turn);
  const jack = state.spots[JACK]!;
  const last = state.replays.recent[state.replays.recent.length - 1];
  const mine = state.replays.recent.filter((p) => p.seat === state.turn);

  const home: Point = [START, lane(mine[mine.length - 1]?.shot.at ?? H / 2)];
  const ready = table.active && !state.over;
  const spots = ready ? state.spots.map((p, i) => (i === body ? home : p)) : state.spots;
  const blocked = () => {
    const c = GROUND.cast(
      state.spots.map((p, i) => (i === JACK ? null : p)),
      body,
      jack[0] - home[0],
      jack[1] - home[1],
      home,
    );
    return c.body > 0 && c.distance < gap(home, jack) - 4 * R;
  };

  let hint: string;
  if (now) {
    if (!shots.landed) hint = shots.waiting || (now.shot.lob ? 'Lobbing…' : 'Rolling…');
    else hint = scored(now) || standing() || 'Dead level.';
  } else if (state.over) {
    const [a, b] = state.scores;
    hint =
      a === b
        ? `Tied at ${a}.`
        : `${does(a > b ? 0 : 1, 'win', 'wins')} ${Math.max(a, b)} to ${Math.min(a, b)}.`;
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const who = table.shared ? table.turnOf(state.turn) : '';
    const before = shots.last ? scored(shots.last) : '';
    const early = state.round === 1;
    const again = !!last && last.seat === state.turn && !last.tally;
    let next: string;
    if (early && !mine.length) next = 'Aim near the pallino. The guide shows halfway.';
    else if (!held.points) next = before ? 'Throw first.' : 'Get close to the pallino.';
    else if (early && again && mine.length < 2) next = 'Still behind. Throw again.';
    else if (early && style === 'roll' && held.side !== side && blocked())
      next = 'Blocked? Try a lob over them.';
    else {
      const lastBall = sideLeft(state.left, side) === 1;
      const act = held.side === side ? 'Add another.' : 'Get inside the ring.';
      next = `${standing()} ${lastBall ? 'Last ball.' : act}`;
    }
    hint = [before, who, next].filter(Boolean).join(' ');
  }

  const look = (i: number): Ball => {
    if (i === JACK) return { name: 'Pallino', art: <JackFace /> };
    const s = sideOf(i);
    const p = resting?.[i];
    const counts = !!p && held.balls.includes(i);
    const kiss = !!p && resting?.[JACK] && gap(p, resting[JACK]) < TOUCH + 6;
    return {
      seat: s,
      name: `${owner(s)} ball${counts ? ', scoring' : ''}${kiss ? ', touching the pallino' : ''}`,
      art: <BallFace side={s} turn={(i * 47) % 90} label={counts && final ? '1' : undefined} />,
    };
  };

  const pins: { at: Point; art: ReactNode; under?: boolean }[] = [];
  const over: ReactNode[] = [];
  if (now && flight && flying) {
    const p = lying[now.body]!;
    const z = heightAt(flight, t);
    const grow = calm() ? 1 : 1 + Math.min(0.45, z / 320);
    if (!calm())
      for (let i = 1; i <= 5; i++) {
        const back = t - i * 0.07;
        if (back <= 0) break;
        const q = spotsAt(clip!, back)[now.body]!;
        over.push(
          <circle key={i} cx={q[0]} cy={q[1]} r={6 - i * 0.7} fill="var(--z-ink)" opacity={0.3} />,
        );
      }
    pins.push({
      at: p,
      art: (
        <g className="bocce-aloft">
          <circle cx={z * 0.12} cy={z * 0.16} r={R} fill="var(--z-ink)" opacity={0.18} />
          <g transform={`scale(${grow})`}>
            <BallFace side={sideOf(now.body)} turn={calm() ? 0 : t * 240} />
          </g>
        </g>
      ),
    });
  }
  if (now?.tally && shots.landed && now.tally.points)
    pins.push({
      at: [300, H / 2],
      art: (
        <g className="bocce-call">
          <rect
            x={-130}
            y={-58}
            width={260}
            height={116}
            rx={58}
            fill="var(--z-paper)"
            stroke="var(--z-ink)"
            strokeWidth={5}
          />
          <g transform="translate(-70 0)">
            <BallFace side={now.tally.side} r={30} />
          </g>
          <text x={30} textAnchor="middle" dominantBaseline="central">
            +{now.tally.points}
          </text>
        </g>
      ),
    });

  const ringAt = resting?.[JACK];
  const round = now ? now.round : state.round;
  const toward: Point = [jack[0] - home[0], jack[1] - home[1]];
  const lastThrow = mine[mine.length - 1];
  const power = (lastThrow?.shot.power ?? 300) / 1000;
  const shownStyle: Style = now ? (now.shot.lob ? 'lob' : 'roll') : style;

  return (
    <Board accent="stone" material="wood" width={960} className="bocce">
      <Seats
        sides={alternateSides(n)}
        turn={now ? [teamOf(now.seat)] : undefined}
        label={`First to ${state.goal}`}
        scores={scores}
        goal={state.goal}
      />
      <TableBar className="bocce-bar">
        <span>Round {round}</span>
        <span className="bocce-now">
          {[0, 1].map((s) => {
            const k = sideLeft(left, s);
            const won = held.side === s ? held.points : 0;
            return (
              <span key={s} className="bocce-side" data-side={s}>
                <span className="bocce-left" data-left={k} title={`${k} left`}>
                  {Array.from({ length: EACH }, (_, i) => (
                    <BallIcon key={i} size={15} gone={i >= k} art={<BallFace side={s} r={10} />} />
                  ))}
                </span>
                <b data-tally={s} data-on={won ? true : undefined}>
                  {`+${won}`}
                </b>
              </span>
            );
          })}
        </span>
      </TableBar>
      <ShotTable
        {...shots.table}
        roll={clip ? clip.drawn : null}
        round={`${shots.table.round}:${ready ? 1 : 0}`}
        arena={GROUND}
        spots={spots}
        body={body}
        ball={look}
        gesture="flick"
        freehand
        toward={toward}
        arc={40}
        power={power}
        margin={EDGE}
        verb="Throw"
        label="Bocce court"
        place={(p) => (Math.abs(p[0] - START) < 70 || p[0] < START ? [START, lane(p[1])] : null)}
        preview={(shot, aim) => (
          <Guide
            shot={shot}
            from={aim.from}
            spots={state.spots}
            body={body}
            lob={style === 'lob'}
            held={aim.held}
          />
        )}
        onShoot={
          live
            ? (shot, at) => {
                const thrown: Throw = { x: shot.x, y: shot.y, power: shot.power, at: lane(at[1]) };
                if (thrown.x <= 0 || Math.abs(thrown.y) > thrown.x * 4) {
                  thrown.x = 2500;
                  thrown.y = Math.sign(thrown.y) * 10000;
                }
                if (style === 'lob') thrown.lob = true;
                send(() => move('toss', thrown));
              }
            : undefined
        }
        tools={
          <Choice<Style>
            label="Kind of throw"
            disabled={!live}
            value={shownStyle}
            onChange={setStyle}
            options={[
              { value: 'roll', label: 'Roll' },
              { value: 'lob', label: 'Lob' },
            ]}
          />
        }
        over={over}
        pins={pins}
      >
        <Court live={live} />
        {ringAt && held.points > 0 && held.edge > 0 && (
          <Ring at={ringAt} r={held.edge} side={held.side} />
        )}
        {resting &&
          !final &&
          held.balls.map((i) => (
            <circle
              key={i}
              cx={resting[i]![0]}
              cy={resting[i]![1]}
              r={R + 5}
              fill="none"
              stroke="var(--z-ink)"
              strokeWidth={3.5}
            />
          ))}
        {mover > 0 && (
          <SportTrail
            ball={{ x: lying[mover]![0], y: lying[mover]![1], vx: vel[0], vy: vel[1] }}
            r={R * 0.8}
            from={450}
          />
        )}
      </ShotTable>
      <p className="z-hidden">
        {[0, 1]
          .map(
            (s) =>
              `${does(s, 'hold', 'holds')} ${points(held.side === s ? held.points : 0)} this round, with ${sideLeft(left, s)} left to throw.`,
          )
          .join(' ')}
      </p>
      <Status turn={live && side} done={!!result && !shots.busy}>
        {hint}
      </Status>
    </Board>
  );
}
