import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  defineGame,
  type FieldView,
  type Glide,
  leaders,
  Meter,
  type PadInput,
  Panel,
  Playfield,
  readPad,
  Seats,
  SeatTag,
  seatColor,
  Tile,
  useKeys,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Diagram, Football, LookDiagram, Player } from './art';
import { choose } from './bot';
import {
  ALL,
  BRIEF_STEP,
  CMD,
  canKick,
  drivesLeft,
  eligible,
  FREE,
  H,
  type Input,
  input,
  KICK,
  kickLength,
  kickOdds,
  LENGTH,
  MOST_PLAYS,
  overtime,
  PICK_TIME,
  PLAN_TIME,
  RATE,
  room,
  routeOf,
  SIDE,
  SPAN,
  type State,
  spotOf,
  start,
  step,
  toGo,
  UNIT,
  W,
} from './field';
import { KIND_NAMES, LOOKS, MID, PLAYS, WIDE } from './plays';
import './style.css';

export const game = defineGame({
  name: 'American Football',
  description:
    'Call a play, find the open receiver, and dodge tacklers on the way to the end zone.',
  seats: 2,
  settings: {
    drives: {
      type: 'choice',
      label: 'Drives each',
      description: 'How many turns each side gets with the ball.',
      default: '2',
      options: [
        { value: '1', label: '1 drive' },
        { value: '2', label: '2 drives' },
        { value: '3', label: '3 drives' },
      ],
    },
    defense: {
      type: 'choice',
      label: "Computer's drives",
      description:
        "Quick settles the computer's drive with one call. Play defense lets you play it live.",
      default: 'quick',
      options: [
        { value: 'quick', label: 'Quick' },
        { value: 'live', label: 'Play defense' },
      ],
    },
  },
  setup: ({ settings, random }) => start(Number(settings.drives) || 2, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: (Input | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength, random }) => choose(s, seat, strength, random),
  },
  end: (s) => (s.over ? { winners: leaders(s.scores) } : null),
});

const GLIDE: Glide = { paths: ['x.*', 'y.*', 'bx', 'by', 'cam'], jump: 8 };
const HINT = {
  touch: 'Pick a play, tap a receiver to throw, and drag to steer your runner.',
  keys: 'Pick a play, click a receiver to throw, and steer your runner with the mouse or arrow keys.',
};
/** View units kept above a wide field for the scoreboard. */
const BAND = 44;
const DOWNS = ['1st', '2nd', '3rd', '4th'];
const yards = (n: number) => `${n} ${Math.abs(n) === 1 ? 'yard' : 'yards'}`;
const signed = (n: number) => (n > 0 ? `+${yards(n)}` : n < 0 ? `−${yards(-n)}` : 'No gain');

function callOf(s: State) {
  switch (s.call) {
    case 'touchdown':
      return 'Touchdown! +7';
    case 'kick':
      return "It's good! +3";
    case 'miss':
      return 'No good';
    case 'picked':
      return 'Intercepted';
    case 'downs':
      return 'Turnover on downs';
    case 'time':
      return 'Out of plays';
    case 'stopped':
      return 'Stopped';
    case 'first':
      return `First down · ${signed(s.gain)}`;
    case 'sack':
      return `Sacked · ${signed(s.gain)}`;
    case 'broken':
      return 'Broken up';
    case 'incomplete':
      return 'Incomplete';
    default:
      return signed(s.gain);
  }
}

const downText = (s: State) => `${DOWNS[s.down - 1]} & ${s.first >= 100 ? 'goal' : toGo(s)}`;
const spotText = (x: number) => (x === 50 ? 'Midfield' : x < 50 ? `Own ${x}` : `Opp ${100 - x}`);

const brief = (s: State) =>
  s.phase === 'plan' || s.phase === 'quick' || (s.phase === 'dead' && s.ball === 4);

/** Turf, lines, and end zones in field units. Each end zone takes its defender's color. */
function Turf({ s, show }: { s: State; show: boolean }) {
  const X = (x: number) => (x - s.cam) * UNIT;
  const from = Math.max(0, Math.floor(s.cam / 5) * 5);
  let lines = '';
  let hash = '';
  const bands: ReactNode[] = [];
  for (let x = from; x <= Math.min(100, s.cam + SPAN + 5); x += 5) {
    if (x % 10 === 0 && x < 100)
      bands.push(
        <rect
          key={x}
          x={X(x)}
          y={0}
          width={5 * UNIT}
          height={H}
          fill="var(--z-soft)"
          opacity={0.6}
        />,
      );
    if (x > 0 && x < 100) lines += `M${X(x)} 0V${H}`;
    for (let k = 1; k < 5 && x < 100; k++)
      hash += `M${X(x + k)} ${12 * UNIT}v10M${X(x + k)} ${24 * UNIT - 10}v10`;
  }
  const zone = (x: number, seat: number) => (
    <g>
      <rect x={X(x)} y={0} width={10 * UNIT} height={H} fill={seatColor(seat)} opacity={0.3} />
      <path d={`M${X(x)} 0V${H}M${X(x + 10)} 0V${H}`} stroke="var(--z-ink)" strokeWidth={4} />
    </g>
  );
  return (
    <g>
      <rect width={W} height={H} fill="var(--z-paper)" />
      {bands}
      <path d={lines} stroke="var(--z-used)" strokeWidth={3} />
      <path d={hash} stroke="var(--z-used)" strokeWidth={3} strokeLinecap="round" />
      {s.cam + SPAN > 100 && zone(100, 1 - s.poss)}
      {s.cam < 0 && zone(-10, s.poss)}
      {s.cam + SPAN > 110 && (
        <g>
          <rect x={X(110)} y={0} width={SPAN * UNIT} height={H} fill="var(--z-used)" />
          <path d={`M${X(110)} 0V${H}`} stroke="var(--z-ink)" strokeWidth={4} />
        </g>
      )}
      {show && (
        <>
          <path d={`M${X(s.los)} 0V${H}`} stroke="var(--z-deep)" strokeWidth={4} />
          {s.first < 100 && (
            <>
              <path d={`M${X(s.first)} 0V${H}`} stroke="var(--z-ink)" strokeWidth={11} />
              <path d={`M${X(s.first)} 0V${H}`} stroke="var(--z-hold)" strokeWidth={6} />
            </>
          )}
        </>
      )}
    </g>
  );
}

function arrow(pts: [number, number][]) {
  const [ax, ay] = pts[pts.length - 2];
  const [bx, by] = pts[pts.length - 1];
  const a = Math.atan2(by - ay, bx - ax);
  const h = (o: number) => `${bx - 16 * Math.cos(a + o)} ${by - 16 * Math.sin(a + o)}`;
  return `M${pts.map((p) => p.join(' ')).join('L')}M${h(0.55)}L${bx} ${by}L${h(-0.55)}`;
}

export default function View({ me, seats, result, settings }: ViewProps<typeof game>) {
  const table = useTable();
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1200 });
  const s = run.state;
  const mine = me ?? 0;
  const rival = 1 - mine;
  const quick = settings.defense !== 'live' && seats[rival]?.bot && !run.online ? 1 : 0;
  const live = me !== null && !run.hold && !run.over && !result && !s.over;
  const attacking = s.poss === mine;
  const [touch] = useState(
    () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  );
  const [preview, setPreview] = useState(-1);
  const [aim, setAim] = useState(-1);

  const c = useRef({
    pad: [0, 0, 0, 0] as PadInput,
    taps: 0,
    seen: 0,
    cmd: 0,
    n: s.counts[mine] ?? 0,
    engaged: false,
    mode: '',
    from: [0, 0],
    aim: -1,
    turned: false,
  }).current;
  const now = useRef(s);
  now.current = s;

  const modeOf = (st: State) =>
    st.phase !== 'live' ? st.phase : st.poss !== mine ? 'defend' : st.ball === 2 ? 'carry' : 'pass';
  const enter = (m: string) => {
    if (m === c.mode) return;
    c.mode = m;
    c.engaged = false;
    c.from = [c.pad[0], c.pad[1]];
    c.aim = -1;
  };

  const send = () => {
    const p = readPad(c.pad);
    const m = modeOf(now.current);
    let pad: { x?: number; y?: number; pointing?: boolean; held?: boolean } = p;
    if (p.pointing && !c.turned) pad = { ...p, y: Math.max(0, ((p.y - BAND) * H) / (H - BAND)) };
    // A resting mouse leaves the runner alone until it moves.
    if (p.pointing && !((m === 'carry' || m === 'defend') && c.engaged)) pad = {};
    run.input(input({ ...pad, taps: c.taps }, c.cmd, c.n, 0, quick));
  };
  const command = (cmd: number) => {
    if (!live) return;
    c.cmd = cmd;
    c.n = Math.max(c.n, now.current.counts[mine]) + 1;
    setPreview(-1);
    send();
  };

  const mode = modeOf(s);
  useEffect(() => {
    if (live) send();
  }, [live]);
  useEffect(() => {
    enter(mode);
    setAim(-1);
    if (live) send();
  }, [mode]);

  const onPad = (raw: PadInput) => {
    const st = now.current;
    const p = readPad(raw);
    const tapped = raw[3] !== c.seen;
    c.seen = raw[3];
    c.pad = raw;
    const m = modeOf(st);
    enter(m);
    if (m === 'carry' || m === 'defend') {
      if (p.pointing && (tapped || Math.hypot(raw[0] - c.from[0], raw[1] - c.from[1]) > 6))
        c.engaged = true;
      if (tapped && m === 'carry') c.taps++;
      return send();
    }
    if (m === 'pass' && !p.pointing) {
      if (p.x || p.y) {
        c.aim = pickToward(st, p.x, p.y);
        setAim(c.aim);
      }
      if (tapped) {
        if (c.aim > 0) return command(CMD.pass + c.aim);
        // The first press only marks a receiver.
        c.aim = 2;
        setAim(2);
      }
    } else if (m === 'pass' && tapped) {
      const i = pickAt(st, p.x, p.y, c.turned);
      if (i > 0) return command(CMD.pass + i);
    } else if (tapped) c.taps++;
    send();
  };

  // Choices for this moment, shared by buttons and number keys.
  type Option = {
    key: string;
    label: string;
    caption: string;
    art: ReactNode;
    cmd: number;
    play?: number;
  };
  let options: Option[] = [];
  if (live && s.phase === 'pick' && attacking) {
    options = s.menu.map((p, i) => ({
      key: `p${i}`,
      label: PLAYS[p].name,
      caption: KIND_NAMES[PLAYS[p].kind],
      art: <Diagram play={p} mirror={s.mirror} />,
      cmd: CMD.pick + i,
      play: p,
    }));
    if (canKick(s))
      options.push({
        key: 'kick',
        label: 'Field goal',
        caption: `${kickLength(s)} yd · ${Math.round(kickOdds(s) * 100)}%`,
        art: (
          <svg className="fb-diagram" viewBox="-1 -2 38 32" aria-hidden="true">
            <path
              d="M10 2v14h16V2M18 16v12"
              fill="none"
              stroke="var(--z-ink)"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ),
        cmd: CMD.kick,
      });
  } else if (live && !attacking && (s.phase === 'plan' || (s.phase === 'pick' && !quick))) {
    const plan = s.phase === 'plan';
    options = LOOKS.map((l, i) => ({
      key: `l${i}`,
      label: l.call,
      caption: ['Stops runs', 'Rushes the passer', 'Covers deep'][i],
      art: <LookDiagram look={i} />,
      cmd: (plan ? CMD.plan : CMD.look) + i,
    }));
  }

  const juking = live && mode === 'carry';
  /** Draws the routes of the play under the pointer or focus. */
  const show = (target: EventTarget, group: HTMLElement) => {
    const tile = (target as Element).closest('button');
    const i = tile ? Array.from(group.querySelectorAll('button')).indexOf(tile) : -1;
    setPreview(options[i]?.play ?? -1);
  };

  useKeys((key, e) => {
    if (!live || e.repeat) return;
    const n = Number(key);
    if (!Number.isInteger(n) || n < 1) return;
    if (options[n - 1]) {
      command(options[n - 1].cmd);
      return true;
    }
    if (mode === 'pass' && s.ball === 0 && eligible(s, n)) {
      command(CMD.pass + n);
      return true;
    }
  });

  let prompt = '';
  if (live) {
    if (s.phase === 'pick' && !attacking) prompt = 'Waiting for their play…';
    else if (s.phase === 'set') prompt = attacking ? PLAYS[s.play].name : 'Get set';
    else if (s.phase === 'live') {
      if (!attacking)
        prompt = touch ? 'Drag to move your defender' : 'Move your defender with mouse or arrows';
      else if (s.ball === 2) prompt = touch ? 'Drag to steer' : 'Steer with mouse or arrows';
      else if (s.ball === 0)
        prompt = touch ? 'Tap a receiver to throw' : 'Click a receiver or press 1–4';
    }
  }

  const summary = brief(s);
  const timer =
    live && attacking && s.phase === 'pick'
      ? Math.ceil((PICK_TIME - s.t) / RATE)
      : live && !attacking && s.phase === 'plan'
        ? Math.ceil((PLAN_TIME - s.t) / RATE)
        : 99;
  const hurry = timer <= 5 ? <Badge tone="hold">{`${timer}s`}</Badge> : undefined;

  const note = (i: number) => {
    if (s.over || result) return '\u00a0';
    const n = drivesLeft(s, i);
    if (overtime(s)) return i === s.poss ? 'Overtime · ball' : 'Overtime';
    const left = `${n} ${n === 1 ? 'drive' : 'drives'} left`;
    return i === s.poss ? `Ball · ${left}` : left;
  };

  const shown = s.phase === 'set' ? s.play : s.phase === 'pick' && attacking ? preview : -1;
  const call = s.phase === 'dead' && !result ? callOf(s) : null;
  const callSeat = s.mood > 0 ? s.poss : s.mood < 0 ? 1 - s.poss : null;

  const draw = (v: FieldView) => {
    c.turned = v.turned;
    const at = (x: number, y: number) => v.at((x - s.cam) * UNIT, across(y, v.turned));
    if (summary) return null;
    const size = sizeOf(v.turned);
    const forward = Math.sign(at(s.cam + 1, MID)[0] - at(s.cam, MID)[0]) || 1;
    const things: ReactNode[] = [];

    for (let x = 10; x <= 90; x += 10) {
      if (x < s.cam - 2 || x > s.cam + SPAN + 2) continue;
      for (const y of v.turned ? [2.6, WIDE - 2.6] : [WIDE - 1.8]) {
        const [px, py] = at(x, y);
        things.push(
          <text
            key={`n${x}-${y}`}
            className="fb-num"
            transform={`translate(${px} ${py}) rotate(${v.turned ? (y < MID ? 90 : -90) : 0})`}
          >
            <tspan x={-15}>{Math.floor((x > 50 ? 100 - x : x) / 10)}</tspan>
            <tspan x={15}>0</tspan>
          </text>,
        );
      }
    }
    if (s.cam + SPAN > 108) {
      const [px, py] = at(v.turned ? 108.5 : 111, MID);
      const d = 'M-44 -110V-58q0 8 8 8h72q8 0 8-8V-110M0 -50V0';
      things.push(
        <g
          key="posts"
          transform={`translate(${px} ${py}) scale(${v.turned ? 0.75 : 1})`}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={d} stroke="var(--z-ink)" strokeWidth={13} />
          <path d={d} stroke="var(--z-paper)" strokeWidth={6} />
        </g>,
      );
    }
    if (shown >= 0 && attacking) {
      for (let i = 1; i <= 4; i++) {
        const route = PLAYS[shown].routes[i - 1];
        if (!route.length) continue;
        const d = arrow([
          at(s.x[i], s.y[i]),
          ...route.map((_, k) => at(...spotOf(s, shown, i, k))),
        ]);
        things.push(
          <path
            key={`r${i}`}
            d={d}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />,
        );
      }
    }
    const passing = s.phase === 'live' && s.ball === 0 && attacking;
    const flying = s.phase === 'live' && s.ball === 1;
    if (flying) {
      const [px, py] = at(s.tx, s.ty);
      things.push(
        <circle
          key="t"
          cx={px}
          cy={py}
          r={16}
          fill="var(--z-paper)"
          fillOpacity={0.6}
          stroke="var(--z-ink)"
          strokeWidth={3.5}
          strokeDasharray="7 7"
          strokeLinecap="round"
        />,
      );
    }
    const order = Array.from({ length: ALL }, (_, i) => i).sort(
      (a, b) => at(s.x[a], s.y[a])[1] - at(s.x[b], s.y[b])[1],
    );
    const feet = (y: number) => y + 12 * size;
    for (const i of order) {
      const [px, py] = at(s.x[i], s.y[i]);
      const ring = { cx: px, cy: feet(py), rx: 23 * size, ry: 10 * size };
      if (passing && eligible(s, i)) {
        const open = room(s, i) > 2.6;
        const held = i === aim;
        things.push(
          <ellipse
            key={`o${i}`}
            {...ring}
            fill={held ? 'var(--z-hold)' : open ? 'var(--z-good)' : 'none'}
            stroke="var(--z-ink)"
            strokeWidth={held ? 4 : 3}
            strokeDasharray={open ? undefined : '5 6'}
            strokeLinecap="round"
          />,
        );
      }
      const lit =
        (s.phase === 'live' && s.ball === 2 && i === s.carrier && attacking) ||
        (s.phase === 'live' && !attacking && i === (s.mine || FREE));
      if (lit)
        things.push(
          <ellipse
            key={`l${i}`}
            {...ring}
            fill="var(--z-hold)"
            stroke="var(--z-ink)"
            strokeWidth={3}
          />,
        );
    }
    for (const i of order) {
      const [px, py] = at(s.x[i], s.y[i]);
      const seat = i < SIDE ? s.poss : 1 - s.poss;
      const speed = Math.hypot(s.vx[i], s.vy[i]);
      const moving = s.phase === 'live' && speed > 1.5;
      const stride = moving ? Math.sin(s.clock / 2.2 + i * 1.7) : 0;
      const [qx] = at(s.x[i] + s.vx[i] * 0.1, s.y[i] + s.vy[i] * 0.1);
      const face =
        moving && Math.abs(qx - px) > 2 ? Math.sign(qx - px) : i < SIDE ? forward : -forward;
      const down = s.phase === 'dead' && s.ball === 2 && i === s.carrier && s.call !== 'touchdown';
      const sacked = s.phase === 'dead' && s.ball === 0 && i === 0;
      const cheer = s.phase === 'dead' && s.call === 'touchdown' && i < SIDE;
      const hop = cheer ? Math.abs(Math.sin(s.t / 4 + i)) * 8 : Math.abs(stride) * 2;
      things.push(
        <g
          key={i}
          data-man={i}
          data-x={s.x[i].toFixed(1)}
          data-y={s.y[i].toFixed(1)}
          transform={`translate(${px.toFixed(1)} ${py.toFixed(1)})`}
        >
          <path
            d={`M${-9 * size} ${feet(2)}h${18 * size}`}
            stroke="var(--z-ink)"
            strokeOpacity={0.15}
            strokeWidth={6}
            strokeLinecap="round"
          />
          <g
            transform={`translate(0 ${(-hop).toFixed(1)}) scale(${face * size} ${size}) rotate(${moving ? 6 : 0})`}
          >
            <Player
              seat={seat}
              stride={stride}
              pose={down || sacked ? 'down' : cheer ? 'cheer' : 'stand'}
            />
            {i === s.carrier && s.ball !== 1 && s.phase !== 'kick' && !down && !sacked && (
              <Football x={cheer ? 18 : 12} y={cheer ? -24 : -3} angle={-35} size={0.9} />
            )}
          </g>
        </g>,
      );
    }
    if (passing)
      for (let i = 1; i <= 4; i++) {
        if (!eligible(s, i)) continue;
        const [px, py] = at(s.x[i], s.y[i]);
        const open = room(s, i) > 2.6;
        things.push(
          <g
            key={`b${i}`}
            data-target={i}
            transform={`translate(${px + 24 * size} ${Math.max((v.turned ? 0 : BAND) + 14, py - 30 * size)})`}
          >
            <circle
              r={12}
              fill={i === aim ? 'var(--z-hold)' : open ? 'var(--z-ink)' : 'var(--z-paper)'}
              stroke="var(--z-ink)"
              strokeWidth={2.5}
            />
            <text
              className="fb-badge"
              y={1}
              fill={open && i !== aim ? 'var(--z-paper)' : 'var(--z-ink)'}
            >
              {i}
            </text>
          </g>,
        );
      }
    if (flying || s.phase === 'kick') {
      const [px, py] = at(s.bx, s.by);
      const u = flying ? s.air / s.flight : Math.min(1, s.t / (KICK * 0.7));
      const far = flying ? Math.hypot(s.tx - s.fx, s.ty - s.fy) : 40;
      const z = Math.sin(Math.PI * u) * (14 + far * 1.8);
      const [ex, ey] = flying ? at(s.tx, s.ty) : at(s.bx + 1, s.by);
      const [sx, sy] = flying ? at(s.fx, s.fy) : [px, py];
      const angle = (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI;
      things.push(
        <g key="ball">
          <ellipse cx={px} cy={py} rx={9} ry={4} fill="var(--z-ink)" opacity={0.2} />
          <Football
            x={px}
            y={py - 10 - z * (v.turned ? 0.6 : 1) - (flying ? 0 : u * (v.turned ? 30 : 60))}
            angle={angle}
            size={1.3 + z / 150}
          />
        </g>,
      );
    }
    return <g>{things}</g>;
  };

  const hud = (v: FieldView) => {
    const over = !!result || s.over;
    return (
      <div
        className="fb-hud"
        data-turned={v.turned || undefined}
        data-plan={s.phase === 'plan' || undefined}
      >
        {!summary && (
          <div className="fb-bar" style={{ height: BAND / v.px }}>
            {over ? (
              <Badge>Final</Badge>
            ) : s.phase === 'dead' && s.ended ? (
              <Badge>Drive over</Badge>
            ) : (
              <>
                <SeatTag seat={s.poss}>{downText(s)}</SeatTag>
                {prompt ? (
                  <span className="fb-prompt" role="status">
                    {prompt}
                  </span>
                ) : (
                  <span className="fb-prompt">
                    {v.turned && s.left === 1 ? 'Last play' : spotText(s.los)}
                  </span>
                )}
                {!(v.turned && prompt) && (
                  <span className="fb-left">
                    <Meter
                      label={s.left === 1 ? 'Last play' : 'Plays left'}
                      hideLabel={v.turned}
                      value={s.left}
                      max={MOST_PLAYS}
                    />
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {options.length > 0 && (
          <Panel
            className="fb-menu z-rise"
            title={attacking ? `${LOOKS[s.look].name} defense` : 'Call your defense'}
            aside={hurry}
          >
            <p className="fb-hint">
              {attacking
                ? LOOKS[s.look].hint
                : s.phase === 'plan'
                  ? 'One call covers their whole drive'
                  : `${yards(toGo(s))} to go`}
            </p>
            <fieldset
              className="fb-options"
              data-count={options.length}
              onPointerOver={(e) => {
                if (e.pointerType === 'mouse') show(e.target, e.currentTarget);
              }}
              onPointerLeave={() => setPreview(-1)}
              onFocus={(e) => show(e.target, e.currentTarget)}
              onBlur={() => setPreview(-1)}
            >
              <legend className="z-hidden">{attacking ? 'Plays' : 'Defense'}</legend>
              {options.map((o, i) => (
                <Tile
                  key={o.key}
                  className="fb-option"
                  label={`${o.label}, ${o.caption}`}
                  caption={o.caption}
                  selected={
                    !attacking && s.phase === 'pick' ? !!s.called && s.look === i : undefined
                  }
                  onClick={() => {
                    // Leaves Space free for the play.
                    (document.activeElement as HTMLElement | null)?.blur();
                    command(o.cmd);
                  }}
                >
                  {o.art}
                  <span>{o.label}</span>
                  {!touch && <kbd>{i + 1}</kbd>}
                </Tile>
              ))}
            </fieldset>
          </Panel>
        )}
        {summary && s.phase !== 'plan' && (
          <div className="fb-brief" data-brief>
            <Panel title="Their drive" aside={<Badge>{`Your call: ${LOOKS[s.look].call}`}</Badge>}>
              <Brief s={s} />
              <strong
                data-on={s.phase === 'dead' || undefined}
                style={{
                  background:
                    s.phase === 'dead' && callSeat !== null ? seatColor(callSeat) : undefined,
                }}
              >
                {s.phase === 'dead' ? callOf(s) : `${100 - Math.round(s.bx)} yards to go`}
              </strong>
            </Panel>
          </div>
        )}
        {juking && (
          <Button
            className="fb-juke"
            primary
            disabled={s.juke > 0}
            onPointerDown={(e) => {
              e.preventDefault();
              if (!s.juke) command(CMD.juke);
            }}
            onClick={(e) => e.detail === 0 && command(CMD.juke)}
          >
            {s.juke ? 'Juke used' : 'Juke'}
            {!touch && !s.juke && <small>Space</small>}
          </Button>
        )}
      </div>
    );
  };

  return (
    <Board accent="stone" width={960} className="fb">
      <Seats
        label={`${s.each} ${s.each === 1 ? 'drive' : 'drives'} each`}
        scores={s.scores}
        notes={[note(0), note(1)]}
        turn={result ? undefined : []}
      />
      <div className="fb-stage" data-phase={s.phase} data-ball={s.ball}>
        <Playfield
          width={W}
          height={H}
          label={`Football field. ${table.name(0)} ${s.scores[0]}, ${table.name(1)} ${s.scores[1]}. ${s.over ? 'Final.' : `${table.whose(s.poss)} ball, ${downText(s)}.`}`}
          background="var(--z-paper)"
          tap
          controls={mode === 'carry' || mode === 'defend' ? 'steer' : 'point'}
          onInput={onPad}
          hint={HINT}
          call={summary ? null : call}
          callSeat={callSeat}
          overlay={draw}
          hud={hud}
        >
          {(v) => (
            <g
              transform={
                v.turned || summary ? undefined : `translate(0 ${BAND}) scale(1 ${(H - BAND) / H})`
              }
            >
              <Turf s={s} show={!summary && !(s.phase === 'dead' && s.ended)} />
            </g>
          )}
        </Playfield>
      </div>
    </Board>
  );
}

/** Where `y` yards across the field is drawn. */
const across = (y: number, turned: boolean) =>
  turned ? y * UNIT : BAND + (y * UNIT * (H - BAND)) / H;
const sizeOf = (turned: boolean) => (turned ? 1.25 : 1.1);

/** The receiver whose body or badge is nearest a press, in view units. */
function pickAt(s: State, x: number, y: number, turned: boolean) {
  let best = -1;
  let near = 9 * UNIT;
  const up = 12 * sizeOf(turned);
  for (let i = 1; i <= 4; i++) {
    if (!eligible(s, i)) continue;
    const mx = (s.x[i] - s.cam) * UNIT + (turned ? up : 0);
    const my = across(s.y[i], turned) - (turned ? 0 : up);
    const d = Math.hypot(mx - x, my - y);
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return best;
}

/** The receiver lying most in the direction pushed. */
function pickToward(s: State, dx: number, dy: number) {
  let best = -1;
  let top = -Infinity;
  for (let i = 1; i <= 4; i++) {
    if (!routeOf(s, i).length) continue;
    const rx = s.x[i] - s.x[0];
    const ry = s.y[i] - s.y[0];
    const d = Math.hypot(rx, ry) || 1;
    const v = (rx * dx + ry * dy) / d;
    if (v > top) {
      top = v;
      best = i;
    }
  }
  return best;
}

/** A computer's drive drawn on a small field. */
function Brief({ s }: { s: State }) {
  const lo = 30;
  const X = (x: number) => ((Math.max(lo, Math.min(100, x)) - lo) / (100 - lo)) * 300;
  const Y = (k: number) => (k === 0 ? 50 : k % 2 ? 34 : 66);
  const path = s.path;
  const going = s.phase === 'quick';
  const n = going ? Math.min(path.length - 1, Math.floor(s.t / BRIEF_STEP)) : path.length - 1;
  const pts = path.slice(0, n + 1).map((x, k) => [X(x), Y(k)]);
  if (going && n < path.length - 1) {
    const u = (s.t % BRIEF_STEP) / BRIEF_STEP;
    pts.push([X(s.bx), Y(n) + (Y(n + 1) - Y(n)) * u]);
  }
  const [hx, hy] = pts[pts.length - 1];
  const d = `M${pts.map((p) => p.join(' ')).join('L')}`;
  return (
    <svg viewBox="-4 -4 338 108" aria-hidden="true">
      <rect width={330} height={100} rx={8} fill="var(--z-paper)" />
      <path d="M300 0h22q8 0 8 8v84q0 8-8 8h-22Z" fill={seatColor(1 - s.poss)} opacity={0.3} />
      <path
        d={[40, 50, 60, 70, 80, 90].map((x) => `M${X(x)} 0V100`).join('')}
        stroke="var(--z-used)"
        strokeWidth={2}
      />
      <path d="M300 0V100" stroke="var(--z-ink)" strokeWidth={2.5} />
      <rect width={330} height={100} rx={8} fill="none" stroke="var(--z-ink)" strokeWidth={3} />
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={d} stroke="var(--z-ink)" strokeWidth={9} />
        <path d={d} stroke={seatColor(s.poss)} strokeWidth={4} />
      </g>
      <g transform={`translate(${hx} ${hy}) scale(0.85)`}>
        <Player seat={s.poss} stride={going ? Math.sin(s.t / 2.2) : 0} />
      </g>
    </svg>
  );
}
