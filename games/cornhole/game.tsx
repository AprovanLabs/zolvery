import { type ReactNode, useRef, useState } from 'react';
import {
  BallIcon,
  Board,
  Choice,
  type Clip,
  type ClipSound,
  Drifting,
  type DriftWave,
  defineGame,
  type Point,
  Seats,
  ShotTable,
  type Spots,
  Status,
  seatColor,
  spotsAt,
  TableBar,
  useDrift,
  useKeys,
  useReplay,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { ARC, aimFor, BREADTH, HAND_AT, markFor, onTable, released, TABLE } from './aim';
import { Aloft, BagFace, EDGE, Guide, Lawn, lie, tilt } from './art';
import {
  EACH,
  fly,
  grassAt,
  HOLE,
  L,
  MOUTH,
  nextBag,
  owner,
  type Play,
  type Style,
  start,
  styleOf,
  type Throw,
  tally,
  toss,
  W,
  winners,
} from './board';
import { choose } from './bot';
import type { Tossed } from './toss';
import './style.css';

export const game = defineGame({
  name: 'Cornhole',
  description: 'Toss bags at the board, slide them into the hole, and knock your rival off.',
  seats: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'Play to',
      description: 'The full game goes to 21.',
      default: '7',
      options: [
        { value: '7', label: '7 points' },
        { value: '11', label: '11 points' },
        { value: '21', label: '21 points' },
      ],
    },
  },
  setup: ({ settings }) => start(Number(settings.goal) || 7),
  turn: (s) => s.turn,
  moves: {
    toss(s, t: Throw) {
      toss(s, t);
    },
  },
  end: (s) => (s.over ? { winners: winners(s) } : null),
  bot: (s, { strength, random }) => ['toss', choose(s, strength, random)],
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

type Shown = Tossed & Clip & { settled: number };

const FALL = 0.3;

function clipOf(p: Play): Shown {
  const r = fly(p.from, p.body, p.shot, true);
  const t0 = r.flight.time;
  const sounds: ClipSound[] = [{ t: 0, sound: 'throw', force: 0.5 + p.shot.power / 2000 }];
  if (r.touch === 'land') {
    sounds.push({ t: t0, sound: 'knock', force: p.shot.lob ? 1 : 0.75, pitch: -2 });
    sounds.push({ t: t0, sound: 'thud', force: 0.6 });
    if (!p.shot.lob) sounds.push({ t: t0 + 0.05, sound: 'slide', force: 0.6 });
  } else if (r.touch === 'ground') sounds.push({ t: t0, sound: 'thud', force: 0.7 });
  let heard = -1;
  for (const h of r.hits) {
    if (h.force < 0.04 || h.t - heard < 0.12) continue;
    heard = h.t;
    sounds.push({ t: h.t, sound: 'hit', material: 'soft', force: Math.min(1, 0.4 + h.force * 2) });
  }
  let end = r.time;
  for (const d of r.drops) {
    end = Math.max(end, d.t + FALL);
    if (d.hole >= 0) {
      sounds.push({ t: d.t, sound: 'drop' });
      if (owner(d.body) === p.seat) sounds.push({ t: d.t + 0.12, sound: 'good', force: 0.8 });
    } else if (!(r.touch === 'ground' && d.body === p.body))
      sounds.push({ t: d.t + 0.15, sound: 'thud', force: 0.5 });
  }
  if (p.tally) sounds.push({ t: end, sound: p.tally.points ? 'score' : 'sweep', delay: 350 });
  sounds.sort((a, b) => a.t - b.t);
  const rest = p.tally ? 2.6 : r.drops.some((d) => d.hole >= 0) ? 0.7 : 0.4;
  return { ...r, settled: r.time, time: end, sounds, rest };
}

const WAVES: [DriftWave, DriftWave] = [
  [0.7, 2.6, 0.3, 4.3],
  [0.75, 2.1, 0.25, 3.9],
];

const calm = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The same toss drawn on the table. The thrown bag is drawn apart while in the air. */
function onLawn(r: Tossed, body: number): Tossed {
  const lead = Math.round(r.flight.time * r.track!.rate);
  const frames = r.track!.frames.map((f, k) => {
    const out: number[] = [];
    for (let i = 0; i < f.length; i += 2) {
      if (Number.isNaN(f[i]) || (k < lead && i === body * 2)) out.push(NaN, NaN);
      else out.push(...onTable([f[i], f[i + 1]]));
    }
    return out;
  });
  return {
    ...r,
    spots: r.spots.map((p) => p && onTable(p)),
    drops: r.drops.filter((d) => d.hole >= 0).map((d) => ({ ...d, hole: -1, at: onTable(HOLE) })),
    track: { rate: r.track!.rate, frames },
  };
}

const points = (n: number) => (n === 1 ? '1 point' : `${n} points`);

const NEWS: Record<Play['news'], string> = {
  air: 'Straight in!',
  in: 'In the hole!',
  on: 'On the board.',
  short: 'Too short.',
  long: 'Too long.',
  wide: 'Wide.',
  off: 'Off the board.',
};

/** The aim opens at the middle of the board. */
const OPENING: Point = [HOLE[0], 270];

type Pin = { at: Point; art: ReactNode; under?: boolean };

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const show = useReplay(
    state.replays,
    (p) => {
      const c = clipOf(p);
      return { ...c, drawn: onLawn(c, p.body) };
    },
    { lead: 0.5, rest: 0.4, speed: 1.2 },
  );
  const { play, clip, t } = show;
  const live = table.active && !show.busy;
  const [styles, setStyles] = useState<Record<number, Style>>({});
  const [aims, setAims] = useState<Record<number, Point>>({});
  const style = styles[state.turn] ?? 'slide';
  const pick = (s: Style) => live && setStyles({ ...styles, [state.turn]: s });
  const drift = useDrift({ waves: WAVES, seed: state.replays.count + 1, always: true });
  const aimed = useRef<{ at: Point; held: boolean }>({ at: OPENING, held: false });
  const still = calm();

  useKeys(
    live
      ? (key) => {
          if (key === '1') pick('slide');
          else if (key === '2') pick('lob');
          else if (key === 'l' || key === 'L') pick(style === 'lob' ? 'slide' : 'lob');
          else return;
          return true;
        }
      : undefined,
  );

  const scores = play ? play.scores.slice() : state.scores;
  if (play?.tally && show.landed) scores[play.tally.seat] += play.tally.points;
  const left = play ? play.left.map((n, i) => (i === play.seat ? n - 1 : n)) : state.left;
  const sunk = play ? play.sunk.slice() : state.sunk;
  let lying: Spots = state.spots;
  let down: Spots = state.down;
  if (play && clip) {
    lying = t >= clip.settled ? clip.spots : spotsAt(clip, t);
    down = play.down.slice();
    for (const d of clip.drops) {
      if (d.t > t) continue;
      if (d.hole >= 0) sunk[owner(d.body)]++;
      else if (t >= d.t + FALL) down[d.body] = grassAt(clip, d.body);
    }
  }
  const flying = !!play && !!clip && t < clip.flight.time;
  const counted = play && clip && !show.landed ? (flying ? play.from : lying) : lying;
  const now = tally(counted, sunk);
  const seat = play ? play.seat : state.turn;
  const body = play ? play.body : state.over ? 0 : nextBag(state);
  const final = play ? !!play.tally && show.landed : state.over;
  const spots: Spots = state.spots.map((p, i) =>
    i === body && !state.over && !result ? HAND_AT : p && onTable(p),
  );
  const look = (i: number) => ({
    seat: owner(i),
    name: `${table.whose(owner(i))} bag`,
    art: <BagFace seat={owner(i)} turn={tilt(i)} label={final ? '1' : undefined} />,
  });

  const over: ReactNode[] = [];
  const pins: Pin[] = [];
  if (clip)
    for (const d of clip.drops) {
      const age = t - d.t;
      if (age < 0) continue;
      if (d.hole >= 0) {
        if (age > 1.1) continue;
        const [hx, hy] = onTable(HOLE);
        if (!still && age < 0.5)
          over.push(
            <circle
              key={`r${d.body}`}
              cx={hx}
              cy={hy}
              r={MOUTH + age * 120}
              fill="none"
              stroke={seatColor(owner(d.body))}
              strokeWidth={8}
              opacity={1 - age * 2}
            />,
          );
        pins.push({
          at: [hx, hy],
          art: (
            <text
              className="corn-call"
              y={-50 - (still ? 0 : Math.min(1, age * 3) * 24)}
              textAnchor="middle"
              opacity={age > 0.8 ? (1.1 - age) / 0.3 : 1}
            >
              +3
            </text>
          ),
        });
      } else if (age < FALL) {
        const k = age / FALL;
        const a = onTable(d.at);
        const b = lie(grassAt(clip, d.body));
        over.push(
          <g
            key={`f${d.body}`}
            transform={`translate(${a[0] + (b[0] - a[0]) * k} ${a[1] + (b[1] - a[1]) * k})`}
            opacity={1 - k * 0.55}
          >
            <BagFace seat={owner(d.body)} turn={tilt(d.body)} />
          </g>,
        );
      }
    }

  if (play && clip && flying) {
    const f = clip.flight;
    const k = Math.max(0, t) / f.time;
    const path = (u: number) =>
      onTable([f.from[0] + (f.at[0] - f.from[0]) * u, f.from[1] + (f.at[1] - f.from[1]) * u]);
    const trail: Point[] = [];
    if (!still)
      for (let i = 1; i <= 5 && k - i * 0.08 - 0.04 > 0; i++) trail.push(path(k - i * 0.08 - 0.04));
    over.push(
      <Aloft
        key="air"
        at={path(k)}
        seat={seat}
        turn={tilt(body) + (still ? 0 : (1 - k) * -300)}
        lift={Math.sin(k * Math.PI) * (play.shot.lob ? 1 : 0.6)}
        trail={trail}
      />,
    );
  }
  if (live)
    over.push(
      <Drifting key="guide" drift={drift}>
        {(d) => (
          <Guide
            at={aimed.current.at}
            t={released(aimed.current.at, d, style)}
            style={style}
            seat={state.turn}
            held={aimed.current.held}
          />
        )}
      </Drifting>,
    );
  if (play?.tally && show.landed)
    pins.push({ at: [230, BREADTH / 2], art: <Settled t={play.tally} /> });

  const told = (p: Play) => {
    if (p.tally)
      return p.tally.points
        ? `${table.say(p.tally.seat, 'score', 'scores')} ${points(p.tally.points)}.`
        : p.tally.totals[0]
          ? 'Points cancel out.'
          : 'Nobody scores.';
    const mine = (i: number) => owner(i) === p.seat;
    if (p.pushed.some(mine)) return p.news === 'in' ? 'Two in!' : 'Pushed one in!';
    if (p.pushed.length) return 'Pushed a rival bag in.';
    if (p.knocked.some((i) => !mine(i))) return 'Knocked one off!';
    if (p.knocked.length) return 'Oops, a friendly bag is off.';
    return NEWS[p.news];
  };

  let hint: string;
  if (play) hint = show.landed ? told(play) : show.waiting || 'Throwing…';
  else if (state.over) {
    const [a, b] = state.scores;
    hint =
      a === b
        ? `Tied at ${a}.`
        : `${table.say(winners(state)[0], 'win', 'wins')} ${Math.max(a, b)} to ${Math.min(a, b)}.`;
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const before = show.last ? told(show.last) : '';
    const who = table.shared ? table.turnOf(state.turn) : '';
    let next = '';
    const n = state.replays.count;
    if (n < 2) next = 'Drag toward the board and let go to throw.';
    else if (n < 4) next = 'Let go as the mark crosses your spot.';
    else if (n < 6) next = 'A lob flies over bags in the way.';
    else if (state.left[state.turn] === 1) next = 'Last bag.';
    else if (!before && !who) next = table.turnOf(state.turn);
    hint = [n < 6 ? '' : before, who, next].filter(Boolean).join(' ');
  }

  const opening = aimFor(aims[state.turn] ?? OPENING);
  const round = state.round - (play?.tally && !state.over ? 1 : 0);

  return (
    <Board accent="stone" material="soft" width={900} className="corn">
      <Seats turn={show.lit} label={`First to ${state.goal}`} scores={scores} goal={state.goal} />
      <TableBar className="corn-bar">
        <span className="corn-round">Round {round}</span>
        <span className="corn-now">
          {[0, 1].map((s) => (
            <span key={s} className="corn-side">
              <span className="corn-left" data-left={left[s]} title={`${left[s]} left`}>
                {Array.from({ length: EACH }, (_, k) => (
                  <BallIcon
                    key={k}
                    size={15}
                    gone={k >= left[s]}
                    art={<BagFace seat={s} r={9} />}
                  />
                ))}
              </span>
              <b data-tally={s} style={{ background: seatColor(s) }}>
                {now.totals[s]}
              </b>
            </span>
          ))}
        </span>
      </TableBar>
      <ShotTable
        arena={TABLE}
        spots={spots}
        body={body}
        ball={look}
        ghosts={down.flatMap((p, i) =>
          p ? [{ at: lie(p), ball: { art: <BagFace seat={owner(i)} turn={tilt(i)} /> } }] : [],
        )}
        gesture="push"
        toward={opening.toward}
        power={opening.power}
        arc={ARC}
        freehand
        round={state.replays.count}
        preview={(shot, { held }) => {
          aimed.current = { at: markFor(shot), held };
          return null;
        }}
        roll={clip?.drawn ?? null}
        t={t}
        onSkip={show.busy ? show.skip : undefined}
        margin={EDGE}
        verb="Throw"
        label="Cornhole lane"
        over={over}
        pins={pins}
        onShoot={
          live
            ? (shot) => {
                const at = markFor(shot);
                if (at[0] > 0 && at[0] < W && at[1] > 0 && at[1] < L)
                  setAims({ ...aims, [state.turn]: at });
                const thrown = released(at, drift.now(), style);
                send(() => move('toss', thrown));
              }
            : undefined
        }
        tools={
          <Choice<Style>
            label="Kind of throw"
            disabled={!live}
            value={play ? styleOf(play.shot) : style}
            onChange={pick}
            options={[
              { value: 'slide', label: 'Slide' },
              { value: 'lob', label: 'Lob' },
            ]}
          />
        }
      >
        <Lawn />
      </ShotTable>
      <p className="z-hidden">
        {`This round: ${table.name(0)} ${now.totals[0]} with ${left[0]} left, ${table.name(1)} ${now.totals[1]} with ${left[1]} left.`}
      </p>
      <Status turn={live && state.turn} done={!!result && !show.busy}>
        {hint}
      </Status>
    </Board>
  );
}

function Settled({ t }: { t: NonNullable<Play['tally']> }) {
  const other = 1 - t.seat;
  return (
    <g className="corn-settled">
      <rect
        x={-190}
        y={-52}
        width={380}
        height={104}
        rx={22}
        fill="var(--z-paper)"
        stroke="var(--z-ink)"
        strokeWidth={5}
      />
      <circle
        cx={-140}
        cy={0}
        r={24}
        fill={seatColor(t.seat)}
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <circle
        cx={-30}
        cy={0}
        r={24}
        fill={seatColor(other)}
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <text className="corn-sum" x={-140} textAnchor="middle" dominantBaseline="central">
        {t.totals[t.seat]}
      </text>
      <text className="corn-sum" x={-85} textAnchor="middle" dominantBaseline="central">
        −
      </text>
      <text className="corn-sum" x={-30} textAnchor="middle" dominantBaseline="central">
        {t.totals[other]}
      </text>
      <text className="corn-sum" x={25} textAnchor="middle" dominantBaseline="central">
        =
      </text>
      <text className="corn-big" x={110} textAnchor="middle" dominantBaseline="central">
        {t.points ? `+${t.points}` : '0'}
      </text>
    </g>
  );
}
