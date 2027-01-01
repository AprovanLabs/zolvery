import { type ReactNode, useState } from 'react';
import {
  Board,
  Choice,
  type Clip,
  type ClipSound,
  defineGame,
  type Point,
  Seats,
  type Spots,
  Status,
  seatColor,
  spotsAt,
  useKeys,
  useReplay,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  Bag,
  BagFace,
  Dots,
  floorAt,
  Lawn,
  Plank,
  ring,
  Shadow,
  see,
  tilt,
  topAt,
  unsee,
  VH,
  VW,
} from './art';
import {
  aimAt,
  arcOf,
  EACH,
  fly,
  grassAt,
  HAND,
  HOLE,
  L,
  landing,
  MOUTH,
  markOf,
  nextBag,
  owner,
  type Play,
  R,
  type Style,
  start,
  styleOf,
  type Throw,
  TOSSER,
  tally,
  toss,
  W,
  winners,
} from './board';
import { choose } from './bot';
import { type Aim, ThrowField } from './field';
import type { Flight, Tossed } from './toss';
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

const LIFT = 60;

/** Height above the grass of a bag in flight. */
function inAir(f: Flight, t: number) {
  const q = TOSSER.along(f, t);
  const k = Math.max(0, Math.min(1, t / f.time));
  const floor = floorAt(f.at[0], f.at[1]);
  const base = f.body.z;
  // The rules fly from `lift` to 0. The picture starts lower and ends on the board.
  const z = q.z - base * (1 - k) + LIFT * (1 - k) + floor * k;
  return { x: q.x, y: q.y, z };
}

/** How far an aim wanders across and along the lane. */
const DRIFT: Record<Style, Point> = { slide: [44, 95], lob: [42, 76] };

/** How far up and down the lane each style aims. */
const REACH: Record<Style, Point> = { slide: [-170, 470], lob: [-60, 520] };
const bound =
  (style: Style) =>
  (p: Point): Point => [
    Math.max(-60, Math.min(W + 60, p[0])),
    Math.max(REACH[style][0], Math.min(REACH[style][1], p[1])),
  ];

/** The throw released while the aim has wandered. */
function released({ at, drift }: Aim, style: Style): Throw {
  const d = DRIFT[style];
  return aimAt([at[0] + drift[0] * d[0], at[1] + drift[1] * d[1]], style);
}

/** Says where an aim lies. */
function place([x, y]: Point) {
  if (y < 0) return 'Aiming past the board.';
  if (y > L) return 'Aiming short of the board.';
  if (x < 0 || x > W) return 'Aiming beside the board.';
  const dx = x - HOLE[0];
  const dy = y - HOLE[1];
  if (Math.abs(dx) < 14 && Math.abs(dy) < 20) return 'Aiming at the hole.';
  const side = Math.abs(dx) < 14 ? '' : dx < 0 ? 'left' : 'right';
  if (Math.abs(dy) < 20) return `Aiming ${side} of the hole.`;
  return `Aiming ${dy < 0 ? 'beyond' : 'short of'} the hole${side && `, to the ${side}`}.`;
}

/** Height of the plane the target moves on: the board, carried on past its edges. */
const plane = (y: number) => (y > L ? Math.max(0, topAt(L) * (1 - (y - L) / 60)) : topAt(y));

function Guide({ aim, style, seat }: { aim: Aim; style: Style; seat: number }) {
  const { at: mid, held } = aim;
  const lob = style === 'lob';
  const real = released(aim, style);
  const f = TOSSER.flight(HAND, landing(real), arcOf(real));
  const end = markOf(real);
  const off = end[0] < 0 || end[0] > W || end[1] < 0 || end[1] > L;
  const pts: Point[] = [];
  for (let i = 2; i < 12; i++) {
    const q = inAir(f, (f.time * i) / 12);
    pts.push(see(q.x, q.y, q.z));
  }
  const a = see(f.at[0], f.at[1], plane(f.at[1]));
  const b = see(end[0], end[1], plane(end[1]));
  const mark = ring(end[0], end[1], R * 0.85, plane);
  const run = `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;
  const d = DRIFT[style];
  const zone = Array.from({ length: 28 }, (_, i) => {
    const k = (i / 28) * Math.PI * 2;
    const y = mid[1] + Math.sin(k) * d[1] * 0.9;
    return see(mid[0] + Math.cos(k) * d[0] * 0.9, y, plane(y)).join(' ');
  });
  const tone = !off ? seatColor(seat) : !lob && end[1] < 0 ? 'var(--z-hold)' : 'var(--z-bad)';
  return (
    <g className="corn-guide" pointerEvents="none" opacity={held ? 1 : 0.6} strokeLinecap="round">
      {held && <Dots pts={pts} />}
      {held && (
        <path
          d={`M${zone.join('L')}Z`}
          fill="var(--z-paper)"
          fillOpacity={0.25}
          stroke="var(--z-ink)"
          strokeOpacity={0.45}
          strokeWidth={3}
          strokeDasharray="6 8"
        />
      )}
      {!lob && (
        <>
          <path d={run} stroke="var(--z-ink)" strokeWidth={16} strokeOpacity={0.4} />
          <path d={run} stroke="var(--z-paper)" strokeWidth={5} strokeDasharray="2 12" />
        </>
      )}
      <path
        d={mark}
        fill={tone}
        fillOpacity={off ? 0.8 : 0.55}
        stroke="var(--z-ink)"
        strokeWidth={9}
      />
      <path d={mark} fill="none" stroke="var(--z-paper)" strokeWidth={4} />
      <circle
        cx={b[0]}
        cy={b[1]}
        r={5}
        fill="var(--z-paper)"
        stroke="var(--z-ink)"
        strokeWidth={3}
      />
    </g>
  );
}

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

const calm = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const show = useReplay(state.replays, clipOf, { lead: 0.5, rest: 0.4, speed: 1.2 });
  const { play, clip, t } = show;
  const live = table.active && !show.busy;
  const [styles, setStyles] = useState<Record<number, Style>>({});
  const [aims, setAims] = useState<Record<number, Point>>({});
  const style = styles[state.turn] ?? 'slide';
  const pick = (s: Style) => live && setStyles({ ...styles, [state.turn]: s });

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
  const still = calm();

  // Everything on the lane, far to near.
  const behind: ReactNode[] = [];
  const above: { y: number; el: ReactNode }[] = [];
  const final = play ? !!play.tally && show.landed : state.over;
  down.forEach((p, i) => {
    if (!p) return;
    const el = <Bag key={`d${i}`} i={i} seat={owner(i)} x={p[0]} y={p[1]} z={0} fade={0.55} />;
    if (p[1] < 0) behind.push(el);
    else above.push({ y: p[1], el });
  });
  lying.forEach((p, i) => {
    if (!p || (flying && i === body)) return;
    const since = clip && i === body ? t - clip.flight.time : 9;
    const squash = !still && since < 0.18 ? Math.sin((since / 0.18) * Math.PI) : 0;
    above.push({
      y: p[1],
      el: (
        <Bag
          key={i}
          i={i}
          seat={owner(i)}
          x={p[0]}
          y={p[1]}
          z={topAt(p[1])}
          squash={squash}
          label={final ? '1' : undefined}
        />
      ),
    });
  });
  const calls: ReactNode[] = [];
  if (clip)
    for (const d of clip.drops) {
      const k = (t - d.t) / FALL;
      if (k < 0) continue;
      if (d.hole >= 0) {
        if (k < 1 && !still)
          above.push({
            y: HOLE[1],
            el: (
              <Bag
                key={`f${d.body}`}
                i={d.body}
                seat={owner(d.body)}
                x={d.at[0] + (HOLE[0] - d.at[0]) * k}
                y={d.at[1] + (HOLE[1] - d.at[1]) * k}
                z={topAt(HOLE[1])}
                size={1 - k * 0.75}
                fade={1 - k * 0.6}
              />
            ),
          });
        const age = t - d.t;
        if (age < 1.1 && !play?.tally) {
          const [cx, cy] = see(HOLE[0], HOLE[1], topAt(HOLE[1]));
          calls.push(
            <g key={`c${d.body}`}>
              {!still && age < 0.5 && (
                <path
                  d={ring(HOLE[0], HOLE[1], MOUTH + age * 90)}
                  fill="none"
                  stroke={seatColor(owner(d.body))}
                  strokeWidth={8}
                  opacity={1 - age * 2}
                />
              )}
              <text
                className="corn-call"
                x={cx}
                y={cy - 50 - (still ? 0 : Math.min(1, age * 3) * 24)}
                textAnchor="middle"
                opacity={age > 0.8 ? (1.1 - age) / 0.3 : 1}
              >
                +3
              </text>
            </g>,
          );
        }
      } else if (k < 1) {
        const g = grassAt(clip, d.body);
        const from = clip.touch === 'ground' && d.body === body ? 0 : topAt(d.at[1]);
        const el = (
          <Bag
            key={`f${d.body}`}
            i={d.body}
            seat={owner(d.body)}
            x={d.at[0] + (g[0] - d.at[0]) * k}
            y={d.at[1] + (g[1] - d.at[1]) * k}
            z={from * (1 - k * k)}
            fade={1 - k * 0.45}
          />
        );
        if (g[1] < 0 && k > 0.5) behind.push(el);
        else above.push({ y: d.at[1], el });
      }
    }
  above.sort((a, b) => a.y - b.y);

  let aloft: ReactNode = null;
  if (play && clip && flying) {
    const f = clip.flight;
    const q = inAir(f, Math.max(0, t));
    const air = Math.max(1, q.z - floorAt(q.x, q.y));
    const trail: Point[] = [];
    if (!still)
      for (let i = 1; i <= 5; i++) {
        const u = t - i * 0.035;
        if (u < 0) break;
        const w = inAir(f, u);
        trail.push(see(w.x, w.y, w.z));
      }
    const spin = still ? 0 : (1 - Math.max(0, t) / f.time) * -300;
    // Before another player throws, the bag draws back a little.
    const wind = t < 0 && !still ? Math.sin(Math.min(1, -t / 0.5) * Math.PI) * 40 : 0;
    aloft = (
      <g>
        <Dots pts={trail} faint />
        <Shadow x={q.x} y={q.y + wind} air={air} />
        <Bag
          i={body}
          seat={seat}
          x={q.x}
          y={q.y + wind}
          z={q.z}
          air={air}
          turn={tilt(body) + spin}
        />
      </g>
    );
  } else if (!play && !state.over && !result && !live) {
    aloft = (
      <g opacity={0.5}>
        <Shadow x={HAND[0]} y={HAND[1]} air={LIFT} />
        <Bag i={body} seat={seat} x={HAND[0]} y={HAND[1]} z={LIFT} air={LIFT} />
      </g>
    );
  }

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
    if (n < 2) next = 'Drag up to aim and let go to throw.';
    else if (n < 4) next = 'Let go as the mark crosses your spot.';
    else if (n < 6) next = 'A lob flies over bags in the way.';
    else if (state.left[state.turn] === 1) next = 'Last bag.';
    else if (!before && !who) next = table.turnOf(state.turn);
    hint = [n < 6 ? '' : before, who, next].filter(Boolean).join(' ');
  }

  const release = (aim: Aim) => {
    const [x, y] = aim.at;
    if (x > 0 && x < W && y > 0 && y < L) setAims({ ...aims, [state.turn]: aim.at });
    const thrown = released(aim, style);
    send(() => move('toss', thrown));
  };
  const round = state.round - (play?.tally && !state.over ? 1 : 0);

  const described = state.spots
    .map((p, i) =>
      p
        ? `${table.whose(owner(i))} bag ${Math.round((p[0] / W) * 100)}% across, ${Math.round((p[1] / L) * 100)}% down the board.`
        : '',
    )
    .join(' ');

  return (
    <Board accent="stone" material="soft" width={600} fill={false} className="corn">
      <Seats turn={show.lit} label={`First to ${state.goal}`} scores={scores} goal={state.goal} />
      <ThrowField
        width={VW}
        height={VH}
        around={130}
        label="Cornhole lane"
        from={aims[state.turn] ?? OPENING}
        round={state.replays.count}
        near={[W / 2, L]}
        gain={[1, 1.6]}
        step={[13, 30]}
        bound={bound(style)}
        pick={(p) => {
          const q = unsee(p, plane);
          return q[0] > -40 && q[0] < W + 40 && q[1] > -60 && q[1] < L ? q : null;
        }}
        onThrow={live ? release : undefined}
        onSkip={show.busy ? show.skip : undefined}
        describe={place}
        guide={(aim) => {
          const lean = aim.held ? (aim.at[0] - W / 2) * 0.12 : 0;
          const back = aim.held && !still ? Math.max(0, (L - aim.at[1]) / 14) : 0;
          return (
            <g pointerEvents="none">
              <Guide aim={aim} style={style} seat={state.turn} />
              <Shadow x={HAND[0] + lean} y={HAND[1] + back} air={LIFT} />
              <Bag
                i={body}
                seat={seat}
                x={HAND[0] + lean}
                y={HAND[1] + back}
                z={LIFT}
                air={LIFT}
                turn={tilt(body) + lean}
              />
            </g>
          );
        }}
        tools={
          !final && (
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
          )
        }
        over={
          <>
            {aloft}
            {calls}
            <g transform={`translate(${VW / 2} 56)`}>
              <rect
                x={-272}
                y={-32}
                width={544}
                height={64}
                rx={32}
                fill="var(--z-paper)"
                stroke="var(--z-ink)"
                strokeWidth={4}
              />
              {[0, 1].map((s) => (
                <g key={s}>
                  <g data-left={left[s]}>
                    {Array.from({ length: EACH }, (_, k) => (
                      <g
                        key={k}
                        transform={`translate(${(s ? 1 : -1) * (246 - k * 27)} 0)`}
                        opacity={k < left[s] ? 1 : 0.2}
                      >
                        <BagFace seat={s} r={11} />
                      </g>
                    ))}
                  </g>
                  <g transform={`translate(${s ? 112 : -112} 0)`} data-tally={s}>
                    <rect
                      x={-36}
                      y={-32}
                      width={72}
                      height={64}
                      rx={32}
                      fill={seatColor(s)}
                      stroke="var(--z-ink)"
                      strokeWidth={4}
                    />
                    <text
                      className="corn-tally"
                      y={2}
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {now.totals[s]}
                    </text>
                  </g>
                </g>
              ))}
              <text className="corn-round" y={1} textAnchor="middle" dominantBaseline="central">
                Round {round}
              </text>
            </g>
            {play?.tally && show.landed && <Settled t={play.tally} />}
          </>
        }
      >
        <Lawn />
        {behind}
        <Plank />
        {above.map((a) => a.el)}
      </ThrowField>
      <p className="z-hidden">
        {`This round: ${table.name(0)} ${now.totals[0]} with ${left[0]} left, ${table.name(1)} ${now.totals[1]} with ${left[1]} left. ${show.busy ? '' : described}`}
      </p>
      <Status turn={live && state.turn} done={!!result && !show.busy}>
        {hint}
      </Status>
    </Board>
  );
}

function Settled({ t }: { t: NonNullable<Play['tally']> }) {
  const y = 640;
  const other = 1 - t.seat;
  return (
    <g className="corn-settled" transform={`translate(${VW / 2} ${y})`}>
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
