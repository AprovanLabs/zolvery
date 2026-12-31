import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  defineGame,
  type FieldView,
  type Glide,
  leaders,
  type PadInput,
  Playfield,
  readPad,
  Seats,
  seatColor,
  useKeys,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Diagram, Football, LookDiagram, Sprite } from './art';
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

/** Turf, lines, and end zones in field units. */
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
          fill="var(--z-deep)"
          opacity={0.1}
        />,
      );
    lines += `M${X(x)} 0V${H}`;
    for (let k = 1; k < 5 && x < 100; k++)
      hash += `M${X(x + k)} ${12 * UNIT}v12M${X(x + k)} ${24 * UNIT - 12}v12`;
  }
  return (
    <g>
      <rect width={W} height={H} fill="var(--z-accent)" />
      {bands}
      {s.cam + SPAN > 100 && (
        <rect x={X(100)} y={0} width={10 * UNIT} height={H} fill="var(--z-deep)" />
      )}
      {s.cam < 0 && <rect x={X(-10)} y={0} width={10 * UNIT} height={H} fill="var(--z-deep)" />}
      {s.cam + SPAN > 110 && (
        <g>
          <rect x={X(110)} y={0} width={SPAN * UNIT} height={H} fill="var(--z-deep)" />
          <rect
            x={X(110)}
            y={0}
            width={SPAN * UNIT}
            height={H}
            fill="var(--z-ink)"
            opacity={0.55}
          />
          <path d={`M${X(110)} 0V${H}`} stroke="var(--z-paper)" strokeWidth={4} />
        </g>
      )}
      <path d={lines} stroke="var(--z-paper)" strokeWidth={3} opacity={0.85} />
      <path d={hash} stroke="var(--z-paper)" strokeWidth={3} opacity={0.7} />
      {show && (
        <>
          <path d={`M${X(s.los)} 0V${H}`} stroke="var(--z-ink)" strokeWidth={5} opacity={0.55} />
          {s.first < 100 && (
            <>
              <path d={`M${X(s.first)} 0V${H}`} stroke="var(--z-ink)" strokeWidth={10} />
              <path d={`M${X(s.first)} 0V${H}`} stroke="var(--z-gold)" strokeWidth={6} />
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
    if (s.phase === 'pick' && !attacking)
      prompt = `${table.say(s.poss, 'are', 'is')} calling a play…`;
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
  const hurry = timer <= 5 ? ` · ${timer}` : '';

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
      const d = 'M-44 -110V-50H44V-110M0 -50V0';
      things.push(
        <g
          key="posts"
          transform={`translate(${px} ${py}) scale(${v.turned ? 0.75 : 1})`}
          fill="none"
          strokeLinecap="square"
        >
          <path d={d} stroke="var(--z-ink)" strokeWidth={12} />
          <path d={d} stroke="var(--z-gold)" strokeWidth={6} />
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
          <g key={`r${i}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={d} stroke="var(--z-ink)" strokeWidth={9} opacity={0.5} />
            <path d={d} stroke="var(--z-paper)" strokeWidth={5} />
          </g>,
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
          fill="none"
          stroke="var(--z-ink)"
          strokeWidth={4}
          strokeDasharray="7 6"
        />,
      );
    }
    const order = Array.from({ length: ALL }, (_, i) => i).sort(
      (a, b) => at(s.x[a], s.y[a])[1] - at(s.x[b], s.y[b])[1],
    );
    for (const i of order) {
      const [px, py] = at(s.x[i], s.y[i]);
      if (passing && eligible(s, i)) {
        const open = room(s, i) > 2.6;
        things.push(
          <ellipse
            key={`o${i}`}
            cx={px}
            cy={py + 6}
            rx={22}
            ry={11}
            fill={open ? 'var(--z-paper)' : 'none'}
            fillOpacity={0.55}
            stroke={i === aim ? 'var(--z-gold)' : 'var(--z-ink)'}
            strokeWidth={i === aim ? 6 : 3}
            strokeDasharray={open ? undefined : '5 5'}
          />,
        );
      }
      const lit =
        (s.phase === 'live' && s.ball === 2 && i === s.carrier && attacking) ||
        (s.phase === 'live' && !attacking && i === (s.mine || FREE));
      if (lit)
        things.push(
          <g key={`l${i}`} fill="none">
            <ellipse cx={px} cy={py + 6} rx={22} ry={11} stroke="var(--z-ink)" strokeWidth={8} />
            <ellipse cx={px} cy={py + 6} rx={22} ry={11} stroke="var(--z-gold)" strokeWidth={4} />
          </g>,
        );
    }
    for (const i of order) {
      const [px, py] = at(s.x[i], s.y[i]);
      const seat = i < SIDE ? s.poss : 1 - s.poss;
      const speed = Math.hypot(s.vx[i], s.vy[i]);
      const moving = s.phase === 'live' && speed > 1.5;
      const frame = moving ? 1 + (Math.floor(s.clock / 4 + i) % 2) : 0;
      const [qx] = at(s.x[i] + s.vx[i] * 0.1, s.y[i] + s.vy[i] * 0.1);
      const face =
        moving && Math.abs(qx - px) > 2 ? Math.sign(qx - px) : i < SIDE ? forward : -forward;
      const down = s.phase === 'dead' && s.ball === 2 && i === s.carrier && s.call !== 'touchdown';
      const sacked = s.phase === 'dead' && s.ball === 0 && i === 0;
      const hop =
        s.phase === 'dead' && s.call === 'touchdown' && i < SIDE
          ? Math.abs(Math.sin(s.t / 4 + i)) * 8
          : 0;
      things.push(
        <g
          key={i}
          data-man={i}
          data-x={s.x[i].toFixed(1)}
          data-y={s.y[i].toFixed(1)}
          transform={`translate(${px.toFixed(1)} ${(py - hop).toFixed(1)})`}
        >
          <ellipse cy={7} rx={15} ry={6} fill="var(--z-ink)" opacity={0.22} />
          <g transform={`scale(${face * size} ${size})${down || sacked ? ' rotate(80)' : ''}`}>
            <Sprite seat={seat} frame={frame} />
          </g>
          {i === s.carrier && s.ball !== 1 && s.phase !== 'kick' && (
            <Football x={face * 12} y={-2} angle={-30 * face} size={0.85} />
          )}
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
            transform={`translate(${px + (py < BAND + 70 ? 30 : 22)} ${py < BAND + 70 ? py - 14 : py - 13 * size})`}
          >
            <rect
              x={-11}
              y={-11}
              width={22}
              height={22}
              rx={5}
              fill={open ? 'var(--z-ink)' : 'var(--z-paper)'}
              stroke="var(--z-ink)"
              strokeWidth={2.5}
            />
            <text className="fb-badge" y={1} fill={open ? 'var(--z-paper)' : 'var(--z-ink)'}>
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
          <ellipse cx={px} cy={py} rx={9} ry={5} fill="var(--z-ink)" opacity={0.3} />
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
        {(!summary || !v.turned) && (
          <div className="fb-bar" style={{ height: BAND / v.px }}>
            <b>
              {over
                ? 'Final'
                : summary
                  ? `${table.whose(s.poss)} ball`
                  : s.phase === 'dead' && s.ended
                    ? 'Drive over'
                    : downText(s)}
            </b>
            {!over && !summary && !(s.phase === 'dead' && s.ended) && (
              <>
                {!prompt && <span>{spotText(s.los)}</span>}
                {prompt && (
                  <span className="fb-prompt" role="status">
                    {prompt}
                  </span>
                )}
                {!(v.turned && prompt) && (
                  <span>{s.left === 1 ? 'Last play' : `${s.left} plays left`}</span>
                )}
              </>
            )}
          </div>
        )}
        {options.length > 0 && (
          <div className="fb-menu z-rise">
            <p className="fb-head">
              {attacking ? (
                <>
                  <b>
                    {LOOKS[s.look].name} defense{hurry}
                  </b>
                  <span>{LOOKS[s.look].hint}</span>
                </>
              ) : (
                <>
                  <b>Call your defense{hurry}</b>
                  <span>
                    {s.phase === 'plan' ? `${table.whose(s.poss)} drive` : `${toGo(s)} to go`}
                  </span>
                </>
              )}
            </p>
            <fieldset className="fb-options" data-count={options.length}>
              <legend className="fb-hidden">{attacking ? 'Plays' : 'Defense'}</legend>
              {options.map((o, i) => (
                <Button
                  key={o.key}
                  className="fb-option"
                  aria-label={`${o.label}, ${o.caption}`}
                  aria-pressed={
                    !attacking && s.phase === 'pick' ? !!s.called && s.look === i : undefined
                  }
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse' && o.play !== undefined) setPreview(o.play);
                  }}
                  onPointerLeave={() => setPreview(-1)}
                  onFocus={() => o.play !== undefined && setPreview(o.play)}
                  onBlur={() => setPreview(-1)}
                  onClick={(e) => {
                    // Leaves Space free for the play.
                    e.currentTarget.blur();
                    command(o.cmd);
                  }}
                >
                  {o.art}
                  <span className="fb-words">
                    <span className="fb-name">{o.label}</span>
                    <small>{o.caption}</small>
                  </span>
                  {!touch && <span className="fb-key">{i + 1}</span>}
                </Button>
              ))}
            </fieldset>
          </div>
        )}
        {summary && s.phase !== 'plan' && (
          <div className="fb-brief" data-brief>
            <b className="fb-title">{table.whose(s.poss)} drive</b>
            <span>Your call: {LOOKS[s.look].call}</span>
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
    <Board accent="leaf" width={960} className="fb">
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
          background="var(--z-accent)"
          tap
          controls={mode === 'carry' || mode === 'defend' ? 'steer' : 'point'}
          onInput={onPad}
          hint={HINT}
          call={summary ? null : call}
          callSeat={callSeat}
          under={(v) => !v.turned && <rect width={W} height={BAND + 1} fill="var(--z-ink)" />}
          overlay={draw}
          hud={hud}
        >
          {(v) => (
            <g transform={v.turned ? undefined : `translate(0 ${BAND}) scale(1 ${(H - BAND) / H})`}>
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
const sizeOf = (turned: boolean) => (turned ? 3.8 : 3.2);

/** The receiver whose body or badge is nearest a press, in view units. */
function pickAt(s: State, x: number, y: number, turned: boolean) {
  let best = -1;
  let near = 9 * UNIT;
  const up = 6 * sizeOf(turned);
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
      <rect width={300} height={100} fill="var(--z-accent)" />
      <rect x={300} width={30} height={100} fill="var(--z-deep)" />
      <path
        d={[40, 50, 60, 70, 80, 90].map((x) => `M${X(x)} 0V100`).join('')}
        stroke="var(--z-paper)"
        strokeWidth={2}
      />
      <rect width={330} height={100} fill="none" stroke="var(--z-ink)" strokeWidth={4} />
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={d} stroke="var(--z-ink)" strokeWidth={9} />
        <path d={d} stroke={seatColor(s.poss)} strokeWidth={4} />
      </g>
      <g transform={`translate(${hx} ${hy + 8}) scale(2.6)`}>
        <Sprite seat={s.poss} frame={going ? 1 + (Math.floor(s.t / 4) % 2) : 0} />
      </g>
    </svg>
  );
}
