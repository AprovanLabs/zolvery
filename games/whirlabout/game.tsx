import {
  Board,
  defineGame,
  type FieldView,
  FreeRunner,
  fieldAngle,
  type PadInput,
  Playfield,
  type Runner,
  RunnerLayer,
  SeatEmblem,
  SeatKey,
  Seats,
  SportCountdown,
  SportNote,
  SportTrail,
  seatColor,
  TargetMark,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { ARENAS, CX, H, MID, SIZE, W } from './arenas';
import { Brambles, Edge, Gust, Lawn, Puff, Sign, Streak, Whirl, Zip, ZipMark } from './art';
import { choose } from './bot';
import {
  AFTER,
  action,
  armed,
  BURST,
  BURST_R,
  CALM,
  CREEP,
  creep,
  DASH,
  dashTarget,
  EV,
  FUSE,
  GIANT,
  groundOf,
  LENGTHS,
  live,
  OVERTIME,
  POWERS,
  PRICK,
  RATE,
  REST,
  RUN,
  SEEKER,
  type Spinner,
  STREAK,
  type State,
  SWAT,
  SWING,
  sport,
  start,
  step,
  THROW,
  TRIO,
  WIND,
} from './play';
import { lawnSounds } from './sounds';

export const game = defineGame({
  name: 'Whirlabout',
  description: 'Throw a spinner that flies back to you and be the last one standing in the garden.',
  seats: [2, 6],
  settings: {
    arena: {
      type: 'choice',
      label: 'Arena',
      default: 'mix',
      options: [
        { value: 'mix', label: 'A new one each round' },
        ...ARENAS.map((a) => ({ value: a.id, label: a.name })),
      ],
    },
    length: {
      type: 'choice',
      label: 'Length',
      default: 'usual',
      options: [
        ...Object.entries(LENGTHS).map(([value, [goal]]) => ({
          value,
          label: `${value[0].toUpperCase()}${value.slice(1)}: ${goal} points`,
        })),
      ],
    },
  },
  setup: ({ settings, random, seats }) =>
    start(String(settings.length), String(settings.arena), seats, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: sport.maxSteps,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: sport.end,
});

const GLIDE = sport.glide(['f.*.x', 'f.*.y']);
const HINT = {
  touch:
    'Drag to run. Throw your spinner, then Recall to pull it back. Dash through a rival to bonk them.',
  keys: 'Move with the arrow keys or mouse. Space or click throws. E or right-click dashes through rivals.',
};

const grow = (v: FieldView) => Math.max(1, Math.min(1.3, v.px / 1.5));

function Figure({
  s,
  p,
  i,
  v,
  mine,
}: {
  s: State;
  p: Runner;
  i: number;
  v: FieldView;
  mine: boolean;
}) {
  const [x, y] = v.at(p.x, p.y);
  const h = s.h[i];
  const has = armed(s, i);
  const swing = h.w > 0 ? 1 - h.w / SWING : -1;
  const size = h.k === GIANT ? 1.1 : 0.78;
  const wind = h.a > 0 ? 1 - h.a / WIND : -1;
  const dashing = p.dash > 0;
  return (
    <g
      data-player={i}
      data-me={mine || undefined}
      data-armed={has || undefined}
      data-dash={p.dash > 0 || undefined}
    >
      {wind >= 0 && (
        <circle
          cx={x}
          cy={y}
          r={SIZE + 22 - wind * 14}
          fill="none"
          stroke={seatColor(i)}
          strokeWidth={7}
        />
      )}
      {swing >= 0 && (
        <g
          transform={`translate(${x} ${y}) rotate(${fieldAngle(v, p.x, p.y, p.fx, p.fy) - 70 + swing * 100})`}
        >
          <path
            d={`M${SWAT * 0.5} ${-SWAT * 0.6}A${SWAT * 0.78} ${SWAT * 0.78} 0 0 1 ${SWAT * 0.5} ${SWAT * 0.6}`}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={14}
            strokeLinecap="round"
          />
          <path
            d={`M${SWAT * 0.5} ${-SWAT * 0.6}A${SWAT * 0.78} ${SWAT * 0.78} 0 0 1 ${SWAT * 0.5} ${SWAT * 0.6}`}
            fill="none"
            stroke={seatColor(i)}
            strokeWidth={7}
            strokeLinecap="round"
          />
        </g>
      )}
      <FreeRunner
        view={v}
        at={p}
        side={i}
        r={SIZE}
        ring={mine ? 'mine' : null}
        dim={h.w < 0}
        held={
          dashing ? (
            <g>
              <Gust seat={i} k={p.dash / DASH} />
              {has && (
                <g transform="translate(38 0)">
                  <Whirl fill={seatColor(i)} scale={size * 0.85} turn={s.t * 40} />
                </g>
              )}
            </g>
          ) : (
            <g>
              <circle cx={14} cy={-19} r={6.5} fill="var(--z-ink)" />
              {has && swing < 0 ? (
                <g
                  transform={`translate(${24 + (size - 0.78) * 30 - (wind >= 0 ? 22 * wind : 0)} 20)`}
                >
                  <Whirl
                    fill={h.q > 0 ? 'var(--z-hold)' : seatColor(i)}
                    scale={size}
                    turn={wind >= 0 ? s.t * 30 : 20}
                  />
                </g>
              ) : (
                <circle cx={14} cy={19} r={6.5} fill="var(--z-ink)" />
              )}
            </g>
          )
        }
      />
      {h.b > 0 && (
        <g data-bubble fill="none">
          <circle
            cx={x}
            cy={y}
            r={SIZE + 18}
            fill="#6fd3e0"
            fillOpacity={0.25}
            stroke="var(--z-ink)"
            strokeWidth={3.5}
          />
          <path
            d={`M${x - 28} ${y - 8}A29 29 0 0 1 ${x - 10} ${y - 27}`}
            stroke="var(--z-paper)"
            strokeWidth={5}
            strokeLinecap="round"
          />
        </g>
      )}
      {h.k >= 0 && <Badge x={x + 26} y={y - 28} k={h.k} left={h.u} scale={grow(v)} />}
    </g>
  );
}

/** The power-up a player holds, with a pip for each throw left. */
function Badge({
  x,
  y,
  k,
  left,
  scale,
}: {
  x: number;
  y: number;
  k: number;
  left: number;
  scale: number;
}) {
  return (
    <g data-power={POWERS[k]} transform={`translate(${x} ${y}) scale(${scale})`}>
      <circle r={15} fill="var(--z-hold)" stroke="var(--z-ink)" strokeWidth={3} />
      <g transform="scale(0.6)">
        <Sign k={k} />
      </g>
      {Array.from({ length: left }, (_, n) => (
        <circle
          key={n}
          cx={(n - (left - 1) / 2) * 10}
          cy={-22}
          r={4}
          fill="var(--z-ink)"
          stroke="var(--z-paper)"
          strokeWidth={2}
        />
      ))}
    </g>
  );
}

function Flying({ b, v, t }: { b: Spinner; v: FieldView; t: number }) {
  const [x, y] = v.at(b.x, b.y);
  const on = live(b);
  const scale = (b.k === GIANT ? 1.9 : b.k === TRIO ? 0.85 : 1) * grow(v);
  return (
    <g data-spinner={b.o} data-leg={b.leg} transform={`translate(${x} ${y})`} pointerEvents="none">
      {on && (
        <circle
          r={25 * scale}
          fill={seatColor(b.o)}
          fillOpacity={0.3}
          stroke={b.k === BURST || b.k === SEEKER ? 'var(--z-ink)' : 'none'}
          strokeWidth={3}
          strokeDasharray={b.k === BURST ? '5 6' : '14 10'}
        />
      )}
      <g opacity={on ? 1 : 0.45}>
        <Whirl fill={seatColor(b.o)} scale={scale} turn={(t * 28 + b.o * 40) % 360} />
      </g>
    </g>
  );
}

function Gift({ x, y, k, v, t }: { x: number; y: number; k: number; v: FieldView; t: number }) {
  const [ax, ay] = v.at(x, y);
  const g = grow(v);
  const bob = Math.sin(t * 0.08 + x) * 3;
  const px = Math.max(20, 12 * v.px);
  return (
    <g data-gift={POWERS[k]} pointerEvents="none">
      <g transform={`translate(${ax} ${ay + bob}) scale(${g})`}>
        <rect x={-25} y={-21} width={50} height={50} rx={14} fill="var(--z-ink)" />
        <rect
          x={-25}
          y={-25}
          width={50}
          height={50}
          rx={14}
          fill="var(--z-hold)"
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
        <Sign k={k} />
      </g>
      <text
        x={ax}
        y={ay + 30 * g + px}
        textAnchor="middle"
        fill="var(--z-ink)"
        stroke="var(--z-paper)"
        strokeWidth={6}
        strokeLinejoin="round"
        paintOrder="stroke"
        style={{ font: `700 ${px}px var(--z-body)` }}
      >
        {POWERS[k]}
      </text>
    </g>
  );
}

function noteOf(s: State, me: number | null) {
  const [i, e, , detail] = s.note;
  if (i < 0) return '';
  if (e === EV.bonk) return i === me ? 'Bonked!' : detail === me && me !== null ? '+1' : 'Bonk!';
  if (e === EV.zip) return i === me ? 'Zipped!' : detail === me && me !== null ? 'Zip! +1' : 'Zip!';
  if (e === EV.bump) return 'Boing!';
  if (e === EV.block) return 'Blocked!';
  if (e === EV.pop) return 'Pop!';
  if (e === EV.gift) return `${POWERS[detail]}!`;
  return '';
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1200, ...lawnSounds(me) });
  const s = run.state;
  const table = useTable();
  const done = !!result || s.over;
  const going = s.phase === 'play' && !done && !run.hold;
  const mine = me !== null ? s.p[me] : undefined;
  const hand = me !== null ? s.h[me] : undefined;
  const can = going && !!mine && !mine.out;
  const to = can && armed(s, me!) ? s.seats[me!].to : -1;
  const main = me !== null && mine ? action(s, me) : 'Throw';
  const [bx, by] = creep(s);
  const zipTo =
    can && mine && mine.rest === 0 && mine.dash === 0
      ? dashTarget(s, me!, [mine.vx / RUN, mine.vy / RUN])
      : -1;
  const full = s.extra ? OVERTIME * RATE : s.full;
  const creeping = s.rt >= CALM;

  let call: string | null = null;
  let callSeat: number | null = null;
  if (!result) {
    if (s.call === 'round' && s.last >= 0) {
      call = `${table.say(s.last, 'win', 'wins')} the round!`;
      callSeat = s.last;
    } else if (s.call === 'even')
      call = s.extra && !s.over ? 'Overtime! One more round' : 'Nobody left standing';
    else if (s.call === 'creep') call = 'Brambles closing in!';
    else if (s.over) call = "Time's up";
    else if (s.phase === 'ready' && !run.hold) call = `Round ${s.round}: ${groundOf(s).name}`;
  }

  let note = noteOf(s, me);
  let noted: Runner | undefined = s.p[s.note[0]];
  if (!note && can && hand && hand.z > 0) {
    noted = mine;
    note = 'Get out!';
  }

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} points`}
        compact
        scores={s.scores}
        goal={s.goal}
        notes={s.p.map((p, i) => {
          const h = s.h[i];
          const word = result ? '' : p.out ? 'Out' : h.k >= 0 ? POWERS[h.k] : h.b ? 'Bubble' : '';
          return (
            <SeatKey key={i} seat={i}>
              {word}
            </SeatKey>
          );
        })}
        turn={result ? undefined : s.phase === 'pause' && s.last >= 0 ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={16}
        label={`${groundOf(s).name}, round ${s.round}. ${s.scores.map((n, i) => `${table.name(i)} ${n}`).join(', ')}`}
        controls="steer"
        button={main}
        altButton="Dash"
        showKeys
        onInput={run.input}
        hint={HINT}
        call={call}
        callSeat={callSeat}
        overlay={(v) => {
          const [w, h] = v.size ?? [W, H];
          const [mx, my] = mine ? v.at(mine.x, mine.y) : [0, 0];
          // Keep the timer clear of a note that sits below its spot near the top edge.
          const [nx, ny] = note && noted ? v.at(noted.x, noted.y) : [0, h];
          const crowded = ny < 100 && Math.abs(nx - mx) < 140 && Math.abs(ny - my) < 100;
          const beside = my > h - 110 || crowded;
          const away =
            crowded && Math.abs(nx - mx) > 8 && mx > 110 && mx < w - 110
              ? mx > nx
                ? 1
                : -1
              : mx > w / 2
                ? -1
                : 1;
          return (
            <g>
              {s.gifts.at.map(
                (a, n) => a.k >= 0 && <Gift key={n} x={a.x} y={a.y} k={a.k} v={v} t={s.t} />,
              )}
              {s.p.map((p, i) => {
                if (!p.out) return null;
                const [x, y] = v.at(p.x, p.y);
                const d = s.h[i].d;
                return (
                  <g key={i} data-out={i}>
                    <g opacity={0.35}>
                      <SeatEmblem seat={i} x={x} y={y} r={11} fill={seatColor(i)} />
                    </g>
                    {d < 36 &&
                      (s.h[i].g ? (
                        <Zip
                          x={x}
                          y={y}
                          seat={i}
                          k={d / 36}
                          turn={fieldAngle(v, p.x, p.y, s.h[i].g![0], s.h[i].g![1])}
                        />
                      ) : (
                        <Puff x={x} y={y} seat={i} k={d / 36} />
                      ))}
                  </g>
                );
              })}
              <RunnerLayer view={v} runners={s.p}>
                {(p, i) => <Figure s={s} p={p} i={i} v={v} mine={i === me && !done} />}
              </RunnerLayer>
              {s.f.map((b, n) => b.leg > 0 && <Flying key={n} b={b} v={v} t={s.t} />)}
              {mine && !done && s.phase === 'ready' && <SportNote view={v} at={mine} text="You" />}
              {!result && (
                <SportCountdown
                  view={v}
                  steps={s.clock}
                  total={full}
                  rate={RATE}
                  label={s.extra ? 'OT' : undefined}
                  offset={[-w, 0]}
                  data-timer="match"
                />
              )}
              {!done && s.phase === 'play' && s.rt > CALM - 6 * RATE && s.rt < CALM + CREEP && (
                <SportCountdown
                  view={v}
                  steps={creeping ? CALM + CREEP - s.rt : CALM - s.rt}
                  total={creeping ? CREEP : 6 * RATE}
                  rate={RATE}
                  label={creeping ? 'Closing' : 'Brambles'}
                  low={creeping ? 12 : 3}
                  offset={[w, 0]}
                  data-timer="brambles"
                />
              )}
              {can && mine && hand && hand.z > 0 ? (
                <SportCountdown
                  view={v}
                  at={mine}
                  steps={PRICK - hand.z}
                  total={PRICK}
                  rate={RATE}
                  small
                  offset={beside ? [away * (SIZE + 56), 0] : [0, SIZE + 44]}
                  data-timer="prick"
                />
              ) : (
                can &&
                mine &&
                mine.rest > 0 &&
                mine.dash === 0 && (
                  <SportCountdown
                    view={v}
                    at={mine}
                    steps={mine.rest}
                    total={REST}
                    rate={RATE}
                    small
                    low={0}
                    offset={beside ? [away * (SIZE + 56), 0] : [0, SIZE + 44]}
                    data-timer="dash"
                  />
                )
              )}
              {going && mine?.out && (
                <SportNote view={v} at={{ x: CX, y: MID }} text="Out until next round" size={26} />
              )}
              {note && noted && !result && <SportNote view={v} at={noted} text={note} />}
            </g>
          );
        }}
      >
        <g data-phase={s.phase}>
          <Lawn map={s.map} />
        </g>
        <Brambles x={bx} y={by} />
        <Edge />
        {s.boom.map(([x, y, o, left], n) =>
          left > 0 ? (
            <g key={n} data-burst>
              <circle
                cx={x}
                cy={y}
                r={BURST_R}
                fill={seatColor(o)}
                fillOpacity={0.25}
                stroke="var(--z-ink)"
                strokeWidth={3.5}
                strokeDasharray="10 8"
              />
              <circle
                cx={x}
                cy={y}
                r={BURST_R * (1 - left / FUSE)}
                fill={seatColor(o)}
                fillOpacity={0.6}
              />
            </g>
          ) : (
            <circle
              key={n}
              cx={x}
              cy={y}
              r={BURST_R * (1 - left / AFTER / 4)}
              fill="var(--z-hold)"
              fillOpacity={0.7 * (1 + left / AFTER)}
              stroke="var(--z-ink)"
              strokeWidth={8 * (1 + left / AFTER)}
            />
          ),
        )}
        {s.p.map((p, i) => {
          if (s.h[i].a <= 0 || p.out) return null;
          const aim = s.p[s.seats[i].to] ?? { x: p.x + p.fx * 220, y: p.y + p.fy * 220 };
          return (
            <line
              key={i}
              data-wind={i}
              x1={p.x}
              y1={p.y}
              x2={aim.x}
              y2={aim.y}
              stroke={seatColor(i)}
              strokeWidth={10}
              strokeLinecap="round"
              strokeDasharray="18 16"
            />
          );
        })}
        {to >= 0 && mine && main === 'Throw' && (
          <TargetMark data-to={to} at={s.p[to]} from={mine} r={SIZE + 14} />
        )}
        {zipTo >= 0 && mine && (
          <ZipMark ax={mine.x} ay={mine.y} bx={s.p[zipTo].x} by={s.p[zipTo].y} seat={me!} />
        )}
        {s.h.map(
          ({ m }, i) =>
            m && (
              <Streak
                key={i}
                ax={m[0]}
                ay={m[1]}
                bx={s.p[i].dash > 0 ? s.p[i].x : m[2]}
                by={s.p[i].dash > 0 ? s.p[i].y : m[3]}
                seat={i}
                k={Math.min(1, m[4] / STREAK)}
              />
            ),
        )}
        {s.f.map(
          (b, n) =>
            live(b) && (
              <SportTrail
                key={n}
                ball={b}
                r={b.k === GIANT ? 20 : 10}
                from={200}
                bright={b.v > THROW + 50}
              />
            ),
        )}
      </Playfield>
    </Board>
  );
}
