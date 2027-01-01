import { type PointerEvent as Press, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  CountdownRing,
  defineGame,
  type Glide,
  Meter,
  type PadInput,
  Playfield,
  playSound,
  readPad,
  Seats,
  SeatTag,
  seatColor,
  sideWinners,
  TEAM_NAMES,
  Tile,
  useKeys,
  useRealtime,
  useRoom,
  useTable,
  type ViewProps,
} from 'zolvery';
import { arrow, Football, line, Player, Stroke } from './art';
import { choose } from './bot';
import {
  ARCS,
  aimAt,
  arcOf,
  attacking,
  base,
  blocked,
  CHARGE,
  CMD,
  callable,
  canAct,
  canKick,
  captain,
  drivesLeft,
  eligible,
  type Input,
  input,
  isRun,
  KICK,
  kickLength,
  kickOdds,
  LENGTH,
  lay,
  lead,
  MOST_PLAYS,
  mates,
  opening,
  overtime,
  owns,
  PLAN_TIME,
  planBody,
  planOf,
  RATE,
  room,
  type State,
  SWEET,
  shared,
  spotAt,
  start,
  step,
  throwBody,
  toGo,
  usual,
  withCall,
  ZONE_R,
} from './field';
import {
  ALL,
  ATTACKS,
  type Attack,
  assign,
  attackOf,
  BACK,
  BEATS,
  BOOK,
  beatenBy,
  bookPlay,
  COVERS,
  type Cover,
  copyPlan,
  coverOf,
  draw,
  GUARD,
  type Job,
  job,
  LINEUP,
  LOSES,
  MID,
  NAMES,
  NONE,
  PATH,
  type Plan,
  QB,
  QUICK,
  ROLES,
  RUSH,
  SIDE,
  type Spot,
  stoppedBy,
  WHY,
  WIDE,
  ZONE,
} from './plan';
import { fieldSounds } from './sounds';
import './style.css';

export const game = defineGame({
  name: 'American Football',
  description:
    'Sketch your play in secret, outguess the other side, then take the field and throw.',
  seats: [2, 6],
  teams: 2,
  squad: {
    size: SIDE,
    about: {
      switch: 'Pick who to control before each play, and take over whoever gets the ball.',
      fixed:
        'You keep one position all game. Computer teammates throw, catch, and run on their own.',
    },
  },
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
  },
  setup: ({ settings, random, seats, squad }) =>
    start(Number(settings.drives) || 2, random, seats, squad?.control === 'fixed'),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: (Input | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength, random }) => choose(s, seat, strength, random),
  },
  end: (s) => (s.over ? { winners: sideWinners(s.scores, s.team) } : null),
});

const GLIDE: Glide = { paths: ['x.*', 'y.*', 'bx', 'by'], jump: 8 };
const HINT = {
  touch: 'Drag from a player to sketch their move. Hold on a receiver and let go to throw.',
  keys: 'Drag from a player to sketch their move. Hold on a receiver and let go to throw.',
};
const FIXED_HINT = {
  touch: 'Sketch your play, then play your own position. Your teammates handle the rest.',
  keys: 'Sketch your play, then play your own position. Your teammates handle the rest.',
};
const TEAM_HINT = {
  touch: 'Sketch for your own players. Take turns passing, and call for the ball as a receiver.',
  keys: 'Sketch for your own players. Take turns passing, and call for the ball as a receiver.',
};

/** View units in a yard, and yards of field in view. */
const U = 16;
const SPAN = 41;
const BEHIND = 10;
const W = WIDE * U;
const H = SPAN * U;
const SIZE = 1.15;

const DOWNS = ['1st', '2nd', '3rd', '4th'];
const yards = (n: number) => `${n} ${Math.abs(n) === 1 ? 'yard' : 'yards'}`;
const signed = (n: number) => (n > 0 ? `+${yards(n)}` : n < 0 ? `−${yards(-n)}` : 'No gain');
const CALLS: Record<string, string> = {
  touchdown: 'Touchdown! +7',
  kick: "It's good! +3",
  miss: 'No good',
  picked: 'Intercepted',
  downs: 'Turnover on downs',
  time: 'Out of plays',
  broken: 'Broken up',
  tipped: 'Tipped away',
  incomplete: 'Incomplete',
};
function callOf(s: State) {
  if (s.call === 'first') return `First down · ${signed(s.gain)}`;
  if (s.call === 'sack') return `Sacked · ${signed(s.gain)}`;
  return CALLS[s.call] ?? signed(s.gain);
}
const downText = (s: State) => `${DOWNS[s.down - 1]} & ${s.first >= 100 ? 'goal' : toGo(s)}`;

type Style = Attack | Cover;
const beats = (k: Style): Style => (k in BEATS ? BEATS[k as Attack] : stoppedBy(k as Cover));
const loses = (k: Style): Style => (k in LOSES ? LOSES[k as Attack] : beatenBy(k as Cover));

const ABOUT: Record<Style, string> = {
  run: 'A line from the passer hands off to the back.',
  quick: 'Most routes end short of the dashed line.',
  deep: 'Most routes end past the dashed line.',
  blitz: 'Two or more defenders rush the passer.',
  man: 'Most defenders guard one receiver each.',
  zone: 'Most defenders cover an area of the field.',
};
const THROWS = [
  'Floats into open space for a receiver to chase',
  'Let go now for the most accurate throw',
  'Fastest throw, hard for defenders to reach',
];
const THROWN = ['Lob away', 'Perfect spiral!', 'Bullet!'];

function matchup(s: State) {
  const a = ATTACKS[s.atk];
  const c = COVERS[s.cov];
  return {
    title:
      s.edge > 0
        ? `${NAMES[a]} beats ${NAMES[c]}`
        : s.edge < 0
          ? `${NAMES[c]} stops ${NAMES[a]}`
          : `${NAMES[a]} vs ${NAMES[c]}`,
    why: WHY[`${a}-${c}`] ?? 'An even matchup. Execution decides it.',
    side: s.edge > 0 ? s.poss : s.edge < 0 ? 1 - s.poss : null,
  };
}

const home = (s: State) => Math.min(s.snap - BEHIND, 116 - SPAN);

function Turf({ s, cam }: { s: State; cam: number }) {
  const Y = (x: number) => (cam + SPAN - x) * U;
  let lines = '';
  let hash = '';
  const bands: ReactNode[] = [];
  const nums: ReactNode[] = [];
  for (let x = Math.max(0, Math.floor(cam / 5) * 5); x <= Math.min(100, cam + SPAN); x += 5) {
    if (x % 10 === 0 && x < 100)
      bands.push(
        <rect key={x} y={Y(x + 5)} width={W} height={5 * U} fill="var(--z-soft)" opacity={0.6} />,
      );
    if (x > 0 && x < 100) lines += `M0 ${Y(x)}H${W}`;
    for (let k = 1; k < 5 && x < 100; k++)
      hash += `M${12 * U} ${Y(x + k)}h10M${24 * U - 10} ${Y(x + k)}h10`;
    if (x % 10 === 0 && x > 0 && x < 100)
      for (const y of [2.4, WIDE - 2.4])
        nums.push(
          <text
            key={`${x}-${y}`}
            className="fb-num"
            transform={`translate(${y * U} ${Y(x)}) rotate(${y < MID ? 90 : -90})`}
          >
            <tspan x={-15}>{Math.floor((x > 50 ? 100 - x : x) / 10)}</tspan>
            <tspan x={15}>0</tspan>
          </text>,
        );
  }
  const show = !(s.phase === 'dead' && s.ended) && !s.over;
  return (
    <g>
      <rect width={W} height={H} fill="var(--z-paper)" />
      {bands}
      <path d={lines} stroke="var(--z-used)" strokeWidth={3} />
      <path d={hash} stroke="var(--z-used)" strokeWidth={3} strokeLinecap="round" />
      {nums}
      {cam + SPAN > 100 && (
        <g>
          <rect y={Y(110)} width={W} height={10 * U} fill={seatColor(1 - s.poss)} opacity={0.3} />
          <path d={`M0 ${Y(100)}H${W}`} stroke="var(--z-ink)" strokeWidth={4} />
        </g>
      )}
      {cam + SPAN > 110 && (
        <g>
          <rect y={Y(110) - H} width={W} height={H} fill="var(--z-used)" />
          <path d={`M0 ${Y(110)}H${W}`} stroke="var(--z-ink)" strokeWidth={4} />
        </g>
      )}
      {show && (
        <>
          <path d={`M0 ${Y(s.snap)}H${W}`} stroke="var(--z-deep)" strokeWidth={4} />
          {s.first < 100 && s.phase !== 'dead' && (
            <>
              <path d={`M0 ${Y(s.first)}H${W}`} stroke="var(--z-ink)" strokeWidth={11} />
              <path d={`M0 ${Y(s.first)}H${W}`} stroke="var(--z-hold)" strokeWidth={6} />
            </>
          )}
        </>
      )}
    </g>
  );
}

type Mode = 'idle' | 'plan' | 'wait' | 'pass' | 'move' | 'watch';

interface Charge {
  at: number;
  /** The receiver locked on, or -1 for a spot. */
  to: number;
  x: number;
  y: number;
  from: [number, number];
  key: string;
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const table = useTable();
  const space = useRoom();
  const [paused, setPaused] = useState(false);
  const run = useRealtime<typeof game>({
    glide: GLIDE,
    holdMs: 1200,
    running: !paused,
    sounds: fieldSounds(me),
  });
  const s = run.state;
  const mine = me ?? 0;
  const side = s.team[mine];
  const live = me !== null && !run.hold && !run.over && !result && !s.over;
  const off = attacking(s, mine);
  const [touch] = useState(
    () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  );
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);

  const c = useRef({
    n: s.counts[mine] ?? 0,
    taps: s.taps[mine] ?? 0,
    seen: 0,
    cmd: 0,
    body: '',
    sent: '',
    pad: {} as { x?: number; y?: number; pointing?: boolean },
    mode: '' as string,
    engaged: false,
    rest: [0, 0],
    // Planning
    down: 0,
    plan: null as Plan | null,
    // With teammates: the players changed here, the play called, and a chosen player.
    edited: 0,
    call: -1,
    nth: 0,
    chosen: false,
    locked: 0,
    variant: 0,
    stroke: null as null | { i: number; id: number; pts: Spot[]; far: number },
    // Throwing
    charge: null as Charge | null,
    aim: -1,
    cam: home(s),
    camFor: s.n,
  }).current;
  const now = useRef(s);
  now.current = s;

  // A fresh sketch for each down.
  if (s.phase === 'plan' && c.down !== s.n) {
    c.down = s.n;
    c.plan = opening(s, mine);
    c.edited = 0;
    c.call = -1;
    c.chosen = false;
    c.stroke = null;
    c.variant = s.n;
  }

  const modeOf = (st: State): Mode => {
    if (!live) return 'idle';
    if (st.phase === 'plan') return st.ready[mine] || c.locked === st.n ? 'wait' : 'plan';
    if (st.phase !== 'live') return 'idle';
    const k = st.ctrl[mine];
    if (k < 0) return 'watch';
    if (k >= SIDE) return 'move';
    if (k === QB) return st.ball === 0 ? 'pass' : 'watch';
    if (st.ball === 2) return k === st.carrier || st.team.length > 2 || st.fixed ? 'move' : 'watch';
    return st.ball === 0 ? 'move' : 'watch';
  };
  const mode = modeOf(s);

  // Against the computer there is no clock on sketching.
  const rest = !run.online && live && mode === 'plan' && s.t > 1;
  useEffect(() => setPaused(rest), [rest]);

  const send = () => {
    const out = input({ ...c.pad, taps: c.taps }, c.cmd, c.n, 0, c.body);
    const key = JSON.stringify(out);
    if (key === c.sent) return;
    c.sent = key;
    run.input(out);
  };
  const command = (cmd: number, body = '') => {
    if (!live) return;
    c.cmd = cmd;
    c.body = body;
    c.n = Math.max(c.n, now.current.counts[mine]) + 1;
    send();
  };

  useEffect(() => {
    c.mode = mode;
    c.engaged = false;
    c.pad = {};
    c.charge = null;
    c.aim = -1;
    if (mode !== 'plan') c.stroke = null;
    if (live && s.phase !== 'plan') {
      c.cmd = 0;
      c.body = '';
    }
    if (live) send();
  }, [mode, live]);

  // Camera
  if (c.camFor !== s.n) {
    c.camFor = s.n;
    c.cam = home(s);
  }
  if (s.phase === 'live' || s.phase === 'kick') {
    const want = Math.min(116 - SPAN, Math.max(home(s), s.bx - 14));
    c.cam += (want - c.cam) * 0.1;
  }
  const cam = c.cam;
  const at = (x: number, y: number): [number, number] => [y * U, (cam + SPAN - x) * U];
  const rel = (p: Spot) => at(...spotAt(s, p));

  /** Field yards under a pointer. */
  const under = (e: Press<HTMLElement>): Spot => {
    const r = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W;
    const vy = ((e.clientY - r.top) / r.height) * H;
    return [c.cam + SPAN - vy / U, vx / U];
  };
  /** Distance from a press to the body of player `i`, in yards. */
  const reach = (st: State, i: number, [x, y]: Spot) => Math.hypot(st.x[i] + 0.8 - x, st.y[i] - y);

  // Planning

  const team = shared(s, mine);
  const boss = captain(s, side) === mine;
  const half = off ? 0 : 1;
  const plan = (): Plan => {
    const own = c.plan ?? opening(s, mine);
    if (!team) return own;
    const both = copyPlan(planOf(s, half));
    const sent = Math.floor(withCall(0, c.call, c.nth) / 10);
    if (boss && sent && sent !== s.called[half])
      lay(both, bookPlay(off, c.call)!, callable(s, mine), off);
    for (let i = 0; i < SIDE; i++)
      if (c.edited & (1 << i) && owns(s, mine, i)) both.jobs[i] = own.jobs[i];
    if (boss && c.edited & (1 << BACK)) both.run = own.run;
    if (both.run && both.jobs[both.run].kind !== PATH) both.run = 0;
    both.ctrl =
      c.chosen && (own.ctrl < 0 || owns(s, mine, own.ctrl)) ? own.ctrl : usual(s, mine, both);
    return both;
  };
  const post = (cmd: number, p: Plan) =>
    team
      ? command(withCall(cmd, boss ? c.call : -1, c.nth), planBody(s, mine, p, c.edited))
      : command(cmd, planBody(s, mine, p));
  const edit = (p: Plan, changed = 0) => {
    c.plan = p;
    c.edited |= changed;
    if (run.online) post(CMD.draft, p);
    refresh();
  };
  const styles: readonly Style[] = off ? ATTACKS : COVERS;
  const styleOf = (p: Plan): Style => (off ? attackOf(p) : coverOf(p));
  const barred = (k: Style) => team && !boss && k === 'run';
  const preset = (k: Style) => {
    if (barred(k)) return;
    const cur = plan();
    const book = BOOK[k];
    c.variant++;
    const v = c.variant % book.length;
    if (team && boss) {
      c.call = styles.indexOf(k) * 4 + v;
      c.nth++;
      c.edited = 0;
      return edit(plan());
    }
    const next = copyPlan(book[v]);
    next.ctrl = cur.ctrl;
    if (!team) return edit(next);
    let changed = 0;
    const both = copyPlan(cur);
    for (let i = 1; i < SIDE; i++)
      if (owns(s, mine, i)) {
        both.jobs[i] = next.jobs[i];
        changed |= 1 << i;
      }
    edit(both, changed);
  };
  const clear = () => {
    const cur = copyPlan(plan());
    let changed = 0;
    for (let i = 1; i < SIDE; i++)
      if (owns(s, mine, i)) {
        cur.jobs[i] = job();
        changed |= 1 << i;
      }
    if (boss) cur.run = 0;
    edit(cur, changed);
  };
  const toggle = (i: number) => {
    if (s.fixed) return;
    const cur = copyPlan(plan());
    cur.ctrl = cur.ctrl === i ? -1 : i;
    c.chosen = true;
    edit(cur);
  };
  const cycle = () => {
    if (s.fixed) return;
    const cur = copyPlan(plan());
    const order = [0, 1, 2, 3, 4].filter((i) => owns(s, mine, i));
    const k = order.indexOf(cur.ctrl);
    cur.ctrl = k + 1 < order.length ? order[k + 1] : -1;
    c.chosen = true;
    edit(cur);
  };
  const lock = (kick = false) => {
    if (modeOf(now.current) !== 'plan') return;
    const p = { ...plan(), kick };
    c.locked = s.n;
    c.stroke = null;
    c.pad = {};
    post(CMD.ready, p);
    setPaused(false);
    refresh();
  };
  /** Applies a stroke from player `i` of this side. */
  const apply = (p: Plan, i: number, pts: Spot[]): Plan => {
    if (off) {
      return draw(p, i, pts);
    }
    const j = assign(i, pts);
    if (!j) return p;
    const jobs = p.jobs.slice();
    jobs[i] = j;
    return { ...p, jobs };
  };

  // Throwing

  const power = () =>
    c.charge ? Math.min(100, ((performance.now() - c.charge.at) / CHARGE) * 100) : 0;
  const openest = (st: State) => {
    if (st.want > 0 && eligible(st, st.want)) return st.want;
    let best = -1;
    for (let i = 1; i < SIDE; i++)
      if (eligible(st, i) && (best < 0 || room(st, i) > room(st, best))) best = i;
    return best;
  };
  const wind = (to: number, x: number, y: number, key = '') => {
    c.charge = { at: performance.now(), to, x, y, from: [x, y], key };
    playSound('tick');
    refresh();
  };
  const target = (st: State, arc: number) => {
    const ch = c.charge!;
    if (ch.to > 0) {
      const [x, y] = lead(st, ch.to, arc);
      return { x, y, to: ch.to };
    }
    return { x: ch.x, y: ch.y, to: -1 };
  };
  const fire = (fixed?: number) => {
    const st = now.current;
    if (!c.charge) return;
    const pw = fixed ?? power();
    const t = target(st, arcOf(pw));
    c.charge = null;
    if (modeOf(st) === 'pass') command(CMD.throw, throwBody(t.x, t.y, pw, t.to));
  };
  const act = () => {
    c.taps++;
    send();
  };

  // Keys held to charge a throw.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (c.charge?.key && c.charge.key === e.key) fire();
  };
  useEffect(() => {
    const up = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keyup', up);
    return () => removeEventListener('keyup', up);
  }, []);

  useKeys((key, e) => {
    if (!live || e.repeat) return;
    const n = Number(key);
    if (mode === 'plan') {
      if (n >= 1 && n <= 3) preset(styles[n - 1]);
      else if (key === 'c') cycle();
      else if (key === 'Backspace' && off) clear();
      else if (key === 'k' && off && boss && canKick(s)) lock(true);
      else return;
      return true;
    }
    if (mode === 'pass' && n >= 1 && n <= 4 && eligible(s, n) && !c.charge) {
      c.aim = n;
      wind(n, s.x[n], s.y[n], key);
      return true;
    }
  });

  const onPad = (raw: PadInput) => {
    const st = now.current;
    const p = readPad(raw);
    const tapped = raw[3] !== c.seen;
    c.seen = raw[3];
    const m = modeOf(st);
    if (m === 'plan') {
      if (tapped) lock();
      return;
    }
    if (m === 'pass') {
      if (!p.pointing && (p.x || p.y)) {
        // Arrow keys pick the receiver lying that way.
        let best = -1;
        let top = -9;
        for (let i = 1; i < SIDE; i++) {
          if (!eligible(st, i)) continue;
          const dx = st.y[i] - st.y[QB];
          const dy = st.x[QB] - st.x[i];
          const v = (dx * p.x + dy * p.y) / (Math.hypot(dx, dy) || 1);
          if (v > top) {
            top = v;
            best = i;
          }
        }
        c.aim = best;
        if (c.charge) c.charge.to = best;
      }
      if (tapped && !c.charge) {
        const i = c.aim > 0 ? c.aim : openest(st);
        c.aim = i;
        if (i > 0) wind(i, st.x[i], st.y[i], 'pad');
      } else if (!p.held && c.charge?.key === 'pad') fire();
      return;
    }
    if (m !== 'move') return;
    if (p.pointing) {
      if (!c.engaged) {
        if (c.mode !== 'moved') {
          c.mode = 'moved';
          c.rest = [raw[0], raw[1]];
        }
        // A resting mouse leaves the player alone until it moves.
        if (tapped || Math.hypot(raw[0] - c.rest[0], raw[1] - c.rest[1]) > 24) c.engaged = true;
      }
      c.pad = c.engaged ? { x: c.cam + SPAN - p.y / U, y: p.x / U, pointing: true } : {};
    } else c.pad = { x: -p.y, y: p.x };
    if (tapped) c.taps++;
    send();
  };

  // Pointer on the field while sketching or throwing.

  const onDown = (e: Press<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const pt = under(e);
    if (mode === 'plan') {
      if (c.stroke) return;
      let best = -1;
      let near = 4;
      for (let i = 0; i < SIDE; i++) {
        if (!owns(s, mine, i)) continue;
        const d = reach(s, base(s, mine) + i, pt);
        if (d < near) {
          near = d;
          best = i;
        }
      }
      if (best < 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      c.stroke = { i: best, id: e.pointerId, pts: [LINEUP[base(s, mine) + best]], far: 0 };
      refresh();
    } else if (mode === 'pass' && !c.charge) {
      let best = -1;
      let near = 5;
      for (let i = 1; i < SIDE; i++) {
        if (!eligible(s, i)) continue;
        const d = reach(s, i, pt);
        if (d < near) {
          near = d;
          best = i;
        }
      }
      if (best < 0 && pt[0] < s.x[QB] + 2) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      wind(best, pt[0], pt[1]);
    }
  };
  const onMove = (e: Press<HTMLDivElement>) => {
    const pt = under(e);
    const k = c.stroke;
    if (k && k.id === e.pointerId) {
      const q: Spot = [pt[0] - s.snap, pt[1]];
      const o = k.pts[0];
      const l = k.pts[k.pts.length - 1];
      k.far = Math.max(k.far, Math.hypot(q[0] - o[0], q[1] - o[1]));
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.6 && k.pts.length < 200) {
        k.pts.push(q);
        refresh();
      }
    } else if (c.charge && !c.charge.key) {
      const ch = c.charge;
      if (ch.to > 0 && Math.hypot(pt[0] - ch.from[0], pt[1] - ch.from[1]) > 4) ch.to = -1;
      ch.x = pt[0];
      ch.y = pt[1];
    }
  };
  const onUp = (e: Press<HTMLDivElement>, cancel = false) => {
    const k = c.stroke;
    if (k && k.id === e.pointerId) {
      c.stroke = null;
      if (!cancel && mode === 'plan') {
        if (k.far < 3) toggle(k.i);
        else {
          const cur = plan();
          const next = apply(cur, k.i, k.pts);
          if (next !== cur) edit(next, 1 << (off && k.i === QB ? BACK : k.i));
        }
      }
      refresh();
    } else if (c.charge && !c.charge.key) {
      if (cancel) c.charge = null;
      else fire();
    }
  };

  // Drawing

  const planning = s.phase === 'plan';
  const sketching = planning && live;
  let shown: Plan | null = sketching
    ? team && mode === 'wait'
      ? { ...planOf(s, half), ctrl: plan().ctrl }
      : plan()
    : null;
  const stroke = c.stroke && c.stroke.far >= 3 ? c.stroke : null;
  if (shown && stroke && !off) shown = apply(shown, stroke.i, stroke.pts);

  const things: ReactNode[] = [];
  const drawJob = (i: number, j: Job, p: Plan, faint: boolean) => {
    const who = i < SIDE ? s.poss : 1 - s.poss;
    const o = rel(LINEUP[i]);
    if (j.kind === PATH) {
      const pts = [o, ...j.pts.map(rel)];
      things.push(
        <g key={`j${i}`} data-route={i}>
          <Stroke d={arrow(pts)} seat={who} wide={p.run === i} faint={faint} />
        </g>,
      );
    } else if (j.kind === NONE && i > QB && i < SIDE && sketching) {
      things.push(
        <path
          key={`j${i}`}
          d={`M${o[0] - 12} ${o[1] - 50}h24M${o[0]} ${o[1] - 50}v8`}
          stroke="var(--z-muted)"
          strokeWidth={4}
          strokeLinecap="round"
        />,
      );
    } else if (j.kind === RUSH) {
      const q = rel(LINEUP[QB]);
      const d = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
      const end: [number, number] = [
        q[0] - ((q[0] - o[0]) / d) * 46,
        q[1] - ((q[1] - o[1]) / d) * 46,
      ];
      things.push(
        <g key={`j${i}`} data-route={i} data-job="rush">
          <Stroke d={arrow([o, end])} seat={who} wide faint={faint} />
        </g>,
      );
    } else if (j.kind === GUARD) {
      const q = rel(LINEUP[j.on]);
      things.push(
        <g key={`j${i}`} data-route={i} data-job="guard" opacity={faint ? 0.45 : 1}>
          <Stroke d={line([o, q])} seat={who} dashed />
          <ellipse
            cx={q[0]}
            cy={q[1] + 14}
            rx={27}
            ry={12}
            fill="none"
            stroke={seatColor(who)}
            strokeWidth={6}
          />
          <ellipse
            cx={q[0]}
            cy={q[1] + 14}
            rx={31}
            ry={16}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={2.5}
          />
        </g>,
      );
    } else if (j.kind === ZONE) {
      const q = rel(j.pts[0]);
      things.push(
        <g key={`j${i}`} data-route={i} data-job="zone" opacity={faint ? 0.5 : 1}>
          <ellipse
            cx={q[0]}
            cy={q[1]}
            rx={ZONE_R * U}
            ry={ZONE_R * U * 0.8}
            fill={seatColor(who)}
            fillOpacity={0.22}
            stroke="var(--z-ink)"
            strokeWidth={3}
            strokeDasharray="10 8"
          />
          <Stroke d={arrow([o, q], 12)} seat={who} />
        </g>,
      );
    }
  };

  if (cam + SPAN > 108) {
    const [px, py] = at(110, MID);
    const d = 'M-44 -110V-58q0 8 8 8h72q8 0 8-8V-110M0 -50V0';
    things.push(
      <g
        key="posts"
        transform={`translate(${px} ${py}) scale(0.7)`}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={d} stroke="var(--z-ink)" strokeWidth={13} />
        <path d={d} stroke="var(--z-paper)" strokeWidth={6} />
      </g>,
    );
  }

  if (shown) {
    if (off && s.snap + QUICK < 108) {
      const y = at(s.snap + QUICK + 0.5, 0)[1];
      things.push(
        <g key="deep">
          <path
            d={`M0 ${y}H${W}`}
            stroke="var(--z-faint)"
            strokeWidth={3}
            strokeDasharray="12 10"
          />
          <text className="fb-mark" x={W * 0.62} y={y - 12}>
            Deep
          </text>
        </g>,
      );
    }
    const b = base(s, mine);
    for (let i = 0; i < SIDE; i++) {
      if (off && stroke && (stroke.i === i || (stroke.i === QB && i === 1))) continue;
      drawJob(b + i, shown.jobs[i], shown, !owns(s, mine, i));
    }
    if (off && stroke)
      things.push(
        <Stroke key="ink" d={arrow(stroke.pts.map(rel))} seat={side} wide={stroke.i === QB} />,
      );
  } else if (s.phase === 'reveal') {
    const a = planOf(s, 0);
    const d = planOf(s, 1);
    for (let i = 0; i < SIDE; i++) drawJob(SIDE + i, d.jobs[i], d, false);
    for (let i = 1; i < SIDE; i++) drawJob(i, a.jobs[i], a, false);
  }

  const passing = mode === 'pass';
  const flying = s.phase === 'live' && s.ball === 1;
  const pw = power();
  const arc = arcOf(pw);
  const ctrl = sketching
    ? shown!.ctrl >= 0
      ? base(s, mine) + shown!.ctrl
      : -1
    : live && (s.phase === 'reveal' || s.phase === 'live')
      ? s.ctrl[mine]
      : -1;

  if (flying) {
    const [px, py] = at(s.tx, s.ty);
    const u = s.air / Math.max(1, s.flight);
    things.push(<CountdownRing key="t" at={{ x: px, y: py }} left={1 - u} r={14} close={40} />);
  }

  /** The player each teammate controls, by player. */
  const pals = new Map<number, number>();
  if (live && (sketching || s.phase === 'reveal' || s.phase === 'live'))
    for (const m of mates(s, side)) {
      if (m === mine || s.level[m]) continue;
      let k = s.ctrl[m];
      if (sketching && !s.took[m]) {
        const u = usual(s, m, planOf(s, half));
        k = u < 0 ? -1 : base(s, m) + u;
      }
      if (k >= 0) pals.set(k, m);
    }
  const calling = s.phase === 'live' && s.ball === 0 && off ? s.want : -1;

  const order = Array.from({ length: ALL }, (_, i) => i).sort((a, b) => s.x[b] - s.x[a]);
  for (const i of order) {
    const [px, py] = at(s.x[i], s.y[i]);
    const ring = { cx: px, cy: py + 12 * SIZE, rx: 24 * SIZE, ry: 10.5 * SIZE };
    if (i === ctrl)
      things.push(
        <ellipse
          key={`l${i}`}
          data-ctrl={i}
          {...ring}
          fill="var(--z-hold)"
          stroke="var(--z-ink)"
          strokeWidth={3.5}
        />,
      );
    else if (passing && eligible(s, i)) {
      const open = room(s, i) > 2.6;
      const held = (c.charge?.to ?? c.aim) === i;
      things.push(
        <ellipse
          key={`o${i}`}
          data-target={i}
          {...ring}
          fill={held ? 'var(--z-hold)' : open ? 'var(--z-good)' : 'none'}
          stroke="var(--z-ink)"
          strokeWidth={held ? 4.5 : 3}
          strokeDasharray={open || held ? undefined : '5 6'}
          strokeLinecap="round"
        />,
      );
    } else if (pals.has(i) || calling === i)
      things.push(
        <ellipse
          key={`w${i}`}
          data-mate={i}
          {...ring}
          fill="var(--z-paper)"
          stroke="var(--z-ink)"
          strokeWidth={3}
        />,
      );
  }
  for (const i of order) {
    const [px, py] = at(s.x[i], s.y[i]);
    const who = i < SIDE ? s.poss : 1 - s.poss;
    const speed = Math.hypot(s.vx[i], s.vy[i]);
    const moving = s.phase === 'live' && speed > 1.5;
    const stride = moving ? Math.sin(s.clock / 1.5 + i * 1.7) : 0;
    const face =
      moving && Math.abs(s.vy[i]) > 1.5 ? Math.sign(s.vy[i]) : s.y[i] > MID + 0.5 ? -1 : 1;
    const down =
      s.phase === 'dead' &&
      i === s.carrier &&
      ((s.ball === 2 && s.call !== 'touchdown') || s.call === 'sack');
    const cheer = s.phase === 'dead' && s.call === 'touchdown' && i < SIDE;
    const hop = cheer ? Math.abs(Math.sin(s.t / 3 + i)) * 8 : Math.abs(stride) * 2;
    const other = sketching && i < SIDE !== off;
    const lean = i === QB && c.charge ? -10 * (pw / 100) : moving ? 6 : 0;
    things.push(
      <g
        key={i}
        data-man={i}
        data-x={s.x[i].toFixed(1)}
        data-y={s.y[i].toFixed(1)}
        transform={`translate(${px.toFixed(1)} ${py.toFixed(1)})`}
        data-mine={(sketching && !other && owns(s, mine, i % SIDE)) || undefined}
        opacity={
          other && off ? 0.4 : team && sketching && !other && !owns(s, mine, i % SIDE) ? 0.55 : 1
        }
      >
        <path
          d={`M-10 ${14 * SIZE}h20`}
          stroke="var(--z-ink)"
          strokeOpacity={0.15}
          strokeWidth={6}
          strokeLinecap="round"
        />
        <g
          transform={`translate(0 ${(-hop).toFixed(1)}) scale(${face * SIZE} ${SIZE}) rotate(${lean.toFixed(1)})`}
        >
          <Player seat={who} stride={stride} pose={down ? 'down' : cheer ? 'cheer' : 'stand'} />
          {i === s.carrier && s.ball !== 1 && s.phase !== 'kick' && !down && (
            <Football
              x={cheer ? 18 : c.charge && i === QB ? -16 : 12}
              y={cheer || (c.charge && i === QB) ? -24 : -3}
              angle={-35}
              size={0.9}
            />
          )}
        </g>
      </g>,
    );
  }

  if (ctrl >= 0 && (sketching || s.phase === 'reveal')) {
    const [px, py] = at(s.x[ctrl], s.y[ctrl]);
    things.push(
      <g key="you" transform={`translate(${px} ${py + 38})`}>
        <rect
          x={-26}
          y={-13}
          width={52}
          height={26}
          rx={13}
          fill="var(--z-hold)"
          stroke="var(--z-ink)"
          strokeWidth={2.5}
        />
        <text className="fb-badge" y={1}>
          You
        </text>
      </g>,
    );
  }

  for (const [i, m] of pals) {
    const [px, py] = at(s.x[i], s.y[i]);
    const who = table.name(m);
    const short = who.length > 9 ? `${who.slice(0, 8)}…` : who;
    const asks = calling === i;
    things.push(
      <text
        key={`m${i}`}
        className="fb-mark fb-mate"
        data-asks={asks || undefined}
        x={Math.min(W - 50, Math.max(50, px))}
        y={Math.min(H - 8, py + 44)}
      >
        {asks ? `${short}!` : short}
      </text>,
    );
  }

  if (passing) {
    // Time left before the rush arrives.
    const [qx, qy] = at(s.x[QB], s.y[QB]);
    const left = Math.max(0, 1 - s.t / Math.max(1, s.pocket));
    things.push(
      <CountdownRing
        key="pocket"
        at={{ x: qx, y: qy - 10 }}
        left={left}
        r={36}
        color={left < 0.3 ? 'var(--z-bad)' : 'var(--z-muted)'}
      />,
    );
    if (!touch)
      for (let i = 1; i < SIDE; i++) {
        if (!eligible(s, i)) continue;
        const [px, py] = at(s.x[i], s.y[i]);
        things.push(
          <g key={`b${i}`} transform={`translate(${px + 28} ${Math.max(16, py - 34)})`}>
            <circle r={13} fill="var(--z-paper)" stroke="var(--z-ink)" strokeWidth={2.5} />
            <text className="fb-badge" y={1}>
              {i}
            </text>
          </g>,
        );
      }
  }

  let warning = false;
  let lost = false;
  if (passing && c.charge) {
    const t = target(s, arc);
    const [tx, ty, , to] = aimAt(s, t.x, t.y, arc, t.to);
    const d = blocked(s, tx, ty, arc);
    warning = d >= 0;
    lost = to < 0;
    const [ax, ay] = at(s.x[QB], s.y[QB]);
    const [bx, by] = at(tx, ty);
    const far = Math.hypot(bx - ax, by - ay) || 1;
    const bow = [0.35, 0.12, 0][arc] * far * (bx < ax ? -1 : 1);
    const mx = (ax + bx) / 2 + ((by - ay) / far) * -bow;
    const my = (ay - 20 + by) / 2 + ((bx - ax) / far) * bow - [50, 16, 0][arc];
    const path = `M${ax} ${ay - 20}Q${mx} ${my} ${bx} ${by}`;
    const R = 30;
    things.push(
      <g key="aim" data-aim={ARCS[arc]} fill="none" strokeLinecap="round">
        {to > 0 && (
          <g opacity={0.5}>
            <path
              d={line([at(s.x[to], s.y[to]), [bx, by]])}
              stroke={seatColor(s.poss)}
              strokeWidth={8}
            />
            <g transform={`translate(${bx} ${by}) scale(${SIZE})`}>
              <Player seat={s.poss} />
            </g>
          </g>
        )}
        <path d={path} stroke="var(--z-paper)" strokeWidth={9} opacity={0.8} />
        <path
          d={path}
          stroke="var(--z-ink)"
          strokeWidth={arc === 2 ? 6 : 4}
          strokeDasharray={arc === 2 ? undefined : '3 11'}
        />
        <g transform={`translate(${bx} ${by})`}>
          <circle
            r={R}
            fill={arc === 1 ? 'var(--z-good)' : 'var(--z-paper)'}
            fillOpacity={0.55}
            stroke="var(--z-used)"
            strokeWidth={8}
          />
          <CountdownRing at={{ x: 0, y: 0 }} left={pw / 100} r={R} />
          {lost && <path d="M-9 -9l18 18M9 -9l-18 18" stroke="var(--z-ink)" strokeWidth={4} />}
        </g>
        {warning && (
          <circle
            cx={at(s.x[d], s.y[d])[0]}
            cy={at(s.x[d], s.y[d])[1] - 12}
            r={34}
            stroke="var(--z-bad)"
            strokeWidth={6}
          />
        )}
      </g>,
    );
  }

  if (flying || s.phase === 'kick') {
    const [px, py] = at(s.bx, s.by);
    const u = flying ? s.air / Math.max(1, s.flight) : Math.min(1, s.t / (KICK * 0.7));
    const far = flying ? Math.hypot(s.tx - s.fx, s.ty - s.fy) : 40;
    const lift = flying ? [1.8, 0.9, 0.35][s.arc] : 1;
    const z = Math.sin(Math.PI * u) * (10 + far * 1.4) * lift;
    const [ex, ey] = flying ? at(s.tx, s.ty) : at(s.bx + 1, s.by);
    const [sx, sy] = flying ? at(s.fx, s.fy) : [px, py];
    const angle = (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI;
    const back = Math.max(0, u - (s.arc === 2 ? 0.5 : 0.3));
    const bz = Math.sin(Math.PI * back) * (10 + far * 1.4) * lift;
    things.push(
      <g key="ball">
        <ellipse cx={px} cy={py} rx={9} ry={4} fill="var(--z-ink)" opacity={0.2} />
        {flying && (
          <path
            d={`M${sx + (ex - sx) * back} ${sy + (ey - sy) * back - 10 - bz}L${px} ${py - 10 - z}`}
            stroke={s.arc === 1 ? 'var(--z-good)' : 'var(--z-faint)'}
            strokeWidth={s.arc === 2 ? 10 : 7}
            strokeLinecap="round"
            opacity={0.8}
          />
        )}
        <Football x={px} y={py - 10 - z} angle={angle} size={1.3 + z / 120} />
        {flying && s.arc === 1 && off && s.ctrl[mine] === QB && (
          <text className="fb-mark" x={Math.min(W - 60, Math.max(60, sx))} y={sy - 56}>
            Perfect!
          </text>
        )}
      </g>,
    );
  }

  // The dock beside or below the field.

  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [tall, setTall] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const arena = el.querySelector('.z-arena-box');
    const o = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      setTall(arena?.getBoundingClientRect().height ?? 0);
    });
    o.observe(el);
    if (arena) o.observe(arena);
    setWidth(el.clientWidth);
    return () => o.disconnect();
  }, []);
  const beside = width >= 680 && !(space.portrait && space.height > width * 1.3);

  const over = !!result || s.over;
  const timer = Math.max(0, Math.ceil((PLAN_TIME - s.t) / RATE));
  const blur = (f: () => void) => () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    f();
  };
  const versus = matchup(s);
  const kicked = s.phase === 'kick' || s.call === 'kick' || s.call === 'miss';
  const steerHint = touch ? 'Drag to steer' : 'Steer with the mouse or arrow keys';

  let body: ReactNode;
  if (over)
    body = <Note title="Final whistle" text={`${s.scores[side]} – ${s.scores[1 - side]}`} />;
  else if (!live)
    body = <Note title="Sketch your play" text="Both sides plan in secret, then the play runs." />;
  else if (mode === 'plan' && shown) {
    const k = styleOf(shown);
    const empty = off && !shown.run && !shown.jobs.some((j) => j.kind === PATH);
    const kick = off && boss && canKick(s);
    body = (
      <>
        <p className="fb-say">
          {team
            ? boss
              ? beside
                ? 'You call this play. Pick one for the team or sketch for your players.'
                : 'You call this play for the team.'
              : off
                ? beside
                  ? "Draw routes for your players. Faded ones are a teammate's."
                  : 'Draw routes for your players.'
                : beside
                  ? "Assign your defenders. Faded ones are a teammate's."
                  : 'Assign your defenders.'
            : off
              ? s.fixed
                ? 'Drag from a player to draw a route.'
                : 'Drag from a player to draw a route. Tap one to play as them.'
              : 'Drag to a receiver to guard, the passer to rush, or open grass for a zone.'}
        </p>
        <fieldset className="fb-styles" aria-label={off ? 'Offense' : 'Defense'}>
          {styles.map((st, n) => (
            <Tile
              key={st}
              className="fb-style"
              label={`${NAMES[st]}, beats ${NAMES[beats(st)]}`}
              caption={`Beats ${NAMES[beats(st)]}`}
              selected={!empty && st === k}
              disabled={barred(st) && st !== k}
              onClick={blur(() => preset(st))}
            >
              {beside && !touch && <kbd>{n + 1}</kbd>}
              {NAMES[st]}
            </Tile>
          ))}
        </fieldset>
        <p className="fb-about">
          {empty ? (
            'Draw at least one route.'
          ) : (
            <>
              <b>{NAMES[k]}</b> beats {NAMES[beats(k)]}, loses to {NAMES[loses(k)]}.
              {beside && <span>{ABOUT[k]}</span>}
            </>
          )}
        </p>
        <div className="fb-row">
          {s.fixed ? (
            <span className="fb-role">
              {`${width < 370 ? '' : 'You: '}${ROLES[base(s, mine) + shown.ctrl]}`}
            </span>
          ) : (
            <Button
              className="fb-small"
              onClick={blur(cycle)}
              aria-label={`Change who you control: ${shown.ctrl < 0 ? 'watching' : ROLES[base(s, mine) + shown.ctrl]}`}
            >
              {shown.ctrl < 0
                ? 'Watching'
                : `${width < 370 ? '' : 'Play as '}${ROLES[base(s, mine) + shown.ctrl]}`}
            </Button>
          )}
          {kick ? (
            <Button
              className="fb-small"
              aria-label={`Kick a ${kickLength(s)}-yard field goal, ${Math.round(kickOdds(s) * 100)}%`}
              onClick={blur(() => lock(true))}
            >
              Kick {Math.round(kickOdds(s) * 100)}%
            </Button>
          ) : (
            off && (
              <Button className="fb-small" onClick={blur(clear)} disabled={empty}>
                Clear
              </Button>
            )
          )}
          <Button primary className="fb-go" disabled={empty && !team} onClick={blur(() => lock())}>
            {off && boss ? 'Snap' : 'Ready'}
            {run.online && <small>{timer}s</small>}
          </Button>
        </div>
        {beside && kick && (
          <p className="fb-about">A {kickLength(s)}-yard field goal is worth 3.</p>
        )}
      </>
    );
  } else if (mode === 'wait')
    body = (
      <Note
        title="Locked in"
        text={`Waiting for ${mates(s, side).some((m) => m !== mine && !s.ready[m]) ? 'your teammates' : 'the other side'}${run.online ? ` · ${timer}s` : '…'}`}
      />
    );
  else if (kicked) body = <Note title="Field goal" text={`${kickLength(s)} yards`} />;
  else {
    const k = s.ctrl[mine];
    let say = '';
    let extra: ReactNode = null;
    if (s.phase === 'reveal')
      say =
        k < 0
          ? 'Watch your plan unfold.'
          : isRun(s) && k === QB
            ? s.fixed
              ? 'Hand off and watch your teammate run.'
              : 'You take the handoff.'
            : (team || s.fixed) && isRun(s) && k < SIDE
              ? 'Block for your teammate.'
              : `You control the ${ROLES[k].toLowerCase()}.`;
    else if (s.phase === 'dead') say = s.ended ? 'The drive is over.' : 'Next down coming up.';
    else if (passing) {
      say = c.charge
        ? warning
          ? 'A defender can tip that bullet.'
          : lost
            ? 'Nobody can reach that spot.'
            : THROWS[arc]
        : calling > 0
          ? `A teammate is calling for the ball${touch ? '' : ` on ${calling}`}.`
          : touch
            ? 'Hold on a receiver, then let go in the green.'
            : 'Hold on a receiver or press 1–4, then let go in the green.';
      extra = <Gauge power={pw} on={!!c.charge} />;
    } else if (flying)
      say =
        off && s.ctrl[mine] === QB
          ? THROWN[s.arc]
          : k > 0 && s.target === k
            ? 'The ball is coming to you!'
            : 'Ball in the air…';
    else if (mode === 'move' && s.ball === 2 && k < SIDE && k !== s.carrier)
      say = 'Steer into a defender to block.';
    else if (mode === 'move')
      say =
        (team || s.fixed) && k > QB && k < SIDE && s.ball === 0 && !s.used[mine]
          ? `${steerHint}. Call for the ball.`
          : steerHint;
    else say = 'Your team is running the plan.';
    if (
      s.phase === 'live' &&
      k >= 0 &&
      !passing &&
      (canAct(s, mine) || (s.used[mine] && !(k < SIDE && s.ball === 2 && k !== s.carrier)))
    ) {
      const name = k >= SIDE ? 'Dive' : s.ball === 2 ? 'Juke' : team || s.fixed ? 'Call' : 'Burst';
      extra = (
        <Button
          primary
          className="fb-act"
          disabled={!!s.used[mine]}
          onPointerDown={(e) => {
            e.preventDefault();
            if (!s.used[mine]) act();
          }}
          onClick={(e) => e.detail === 0 && act()}
        >
          {s.used[mine] ? (name === 'Call' ? 'Called' : `${name} used`) : name}
          {!touch && !s.used[mine] && <small>Space</small>}
        </Button>
      );
    }
    body = (
      <>
        <div className="fb-versus" data-versus>
          <b style={{ background: versus.side === null ? undefined : seatColor(versus.side) }}>
            {versus.title}
          </b>
          <span>{versus.why}</span>
        </div>
        <p className="fb-say" role="status">
          {say}
        </p>
        {extra}
      </>
    );
  }

  const note = (t: number) => {
    if (over) return '\u00a0';
    const n = drivesLeft(s, t);
    if (overtime(s)) return t === s.poss ? 'Overtime · ball' : 'Overtime';
    const left = `${n} ${n === 1 ? 'drive' : 'drives'} left`;
    return t === s.poss ? `Ball · ${left}` : left;
  };
  const call = s.phase === 'dead' && !result ? callOf(s) : null;
  const callSeat = s.mood > 0 ? s.poss : s.mood < 0 ? 1 - s.poss : null;
  const grabs = mode === 'plan' || mode === 'pass';
  const many = s.team.length > 2;
  const sideName = (t: number) => (many ? TEAM_NAMES[t] : table.name(t));
  const whose = many ? `${TEAM_NAMES[s.poss]}'s` : table.whose(s.poss);

  return (
    <Board accent="stone" width={960} className="fb">
      <Seats
        label={`${s.each} ${s.each === 1 ? 'drive' : 'drives'} each`}
        sides={s.team}
        scores={s.scores}
        notes={[note(0), note(1)]}
        turn={result ? undefined : []}
        compact
      />
      <div
        ref={box}
        className="fb-stage"
        data-beside={beside || undefined}
        data-phase={s.phase}
        data-ball={s.ball}
        data-side={off ? 'offense' : 'defense'}
        style={
          beside && tall
            ? { paddingLeft: Math.max(0, (width - 336 - (tall * W) / H) / 2) }
            : undefined
        }
      >
        <div className="fb-field">
          <Playfield
            width={W}
            height={H}
            turn={false}
            label={`Football field. ${sideName(0)} ${s.scores[0]}, ${sideName(1)} ${s.scores[1]}. ${s.over ? 'Final.' : `${whose} ball, ${downText(s)}.`}`}
            background="var(--z-paper)"
            controls="steer"
            onInput={onPad}
            hint={s.fixed ? FIXED_HINT : many ? TEAM_HINT : HINT}
            call={call}
            callSeat={callSeat}
            overlay={() => <g>{things}</g>}
            hud={() => (
              <>
                {grabs && (
                  <div
                    className="fb-grab"
                    role="application"
                    aria-label={mode === 'plan' ? 'Sketch plays on the field' : 'Aim a throw'}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={(e) => onUp(e)}
                    onPointerCancel={(e) => onUp(e, true)}
                    onContextMenu={(e) => e.preventDefault()}
                  />
                )}
              </>
            )}
          >
            <Turf s={s} cam={cam} />
          </Playfield>
        </div>
        <div className="fb-dock">
          <div className="fb-bar">
            {over ? (
              <Badge>Final</Badge>
            ) : s.phase === 'dead' && s.ended ? (
              <Badge>Drive over</Badge>
            ) : (
              <>
                <SeatTag seat={s.poss}>{downText(s)}</SeatTag>
                <span className="fb-where">{off ? 'Offense' : 'Defense'}</span>
                <span className="fb-left">
                  <Meter
                    label={s.left === 1 ? 'Last play' : 'Plays left'}
                    hideLabel
                    value={s.left}
                    max={MOST_PLAYS}
                  />
                </span>
              </>
            )}
          </div>
          <div className="fb-body">{body}</div>
        </div>
      </div>
    </Board>
  );
}

function Note({ title, text }: { title: string; text: string }) {
  return (
    <div className="fb-note">
      <b>{title}</b>
      <span>{text}</span>
    </div>
  );
}

function Gauge({ power, on }: { power: number; on: boolean }) {
  const cuts = [0, SWEET[0], SWEET[1], 100];
  return (
    <div className="fb-gauge" data-on={on || undefined} aria-hidden="true">
      <div className="fb-track">
        {ARCS.map((a, i) => (
          <span
            key={a}
            data-arc={i}
            data-now={(on && arcOf(power) === i) || undefined}
            style={{ flexGrow: cuts[i + 1] - cuts[i] }}
          >
            {a}
          </span>
        ))}
        <i style={{ width: `${power}%` }} />
      </div>
    </div>
  );
}
