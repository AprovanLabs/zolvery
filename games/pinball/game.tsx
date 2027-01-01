import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  type Glide,
  jolt,
  Playfield,
  type Point,
  Stat,
  Stats,
  Status,
  type StepSounds,
  useRealtime,
  type ViewProps,
  withCommas,
} from 'zolvery';
import type { Flipper } from './flipper';
import { pilot } from './pilot';
import {
  create,
  FASTEST,
  GOALS,
  goalFor,
  LAUNCH,
  LENGTH,
  NEWS_FOR,
  RATE,
  type State,
  step,
  type Twist,
} from './play';
import {
  BUMPER,
  FLIPPERS,
  H,
  MID,
  R,
  SERVES,
  SLINGS,
  type Table,
  type Target,
  tableOf,
  W,
} from './table';
import './style.css';

const points = (n: number) => `${withCommas(n)} points`;

export const game = defineGame({
  name: 'Pinball',
  description: 'Keep the ball alive, light every target, and chase a high score.',
  daily: { optional: true, attempts: 3 },
  setup: ({ random, daily }): State => create(random, daily),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: number[], { random }) => {
      step(s, inputs, random);
    },
    sample: pilot,
  },
  end: (s) =>
    !s.over
      ? null
      : s.score >= GOALS[0]
        ? { winners: [0], label: `Goal beaten with ${points(s.score)}` }
        : { winners: [], label: points(s.score) },
  boards: {
    today: {
      title: "Today's table",
      period: 'day',
      when: (_, f) => f.daily,
      score: (s) => s.score,
    },
    best: {
      title: 'Best score',
      period: 'all',
      when: (_, f) => !f.daily,
      score: (s) => s.score,
    },
  },
});

const TWIST_TEXT: Record<Twist, string> = {
  none: '',
  bumpers: 'Today bumpers pay double.',
  targets: 'Today targets pay double.',
  prize: 'Today the star pays double.',
  extra: 'Today you get an extra ball.',
};

const KEYS: Record<string, number> = {
  ArrowLeft: 1,
  ShiftLeft: 1,
  KeyZ: 1,
  KeyA: 1,
  KeyF: 1,
  KeyQ: 1,
  ArrowRight: 2,
  ShiftRight: 2,
  Slash: 2,
  KeyM: 2,
  KeyL: 2,
  KeyJ: 2,
  KeyD: 2,
  KeyP: 2,
  Space: 4,
  Enter: 4,
  ArrowDown: 4,
  ArrowUp: 4,
};

const GLIDE: Glide = { paths: ['ball.x', 'ball.y', 'swing.*'], jump: 120 };
/** The slot among `hits` struck on this step, counted from the first of its kind, or -1. */
function struck(was: State, s: State, kind: 'bumpers' | 'targets' | 'slings') {
  const t = tableOf(s.plan);
  const from =
    kind === 'bumpers' ? 0 : t.bumpers.length + (kind === 'slings' ? t.targets.length : 0);
  const to = kind === 'slings' ? s.hits.length : from + t[kind].length;
  for (let i = from; i < to; i++) if (s.hits[i] !== was.hits[i]) return i - from;
  return -1;
}
const told = (was: State, s: State, what: string) =>
  s.newsAt !== was.newsAt && s.news.startsWith(what);
const SOUNDS: StepSounds<State> = {
  click: (was, s) => s.swing.some((a, i) => was.swing[i] === 0 && a > 0) && 0.8,
  twang: (was, s) => was.mode === 'ready' && s.mode === 'live',
  pop: (was, s) => {
    const i = struck(was, s, 'bumpers');
    return i >= 0 && { force: 0.9, pitch: (i % 4) * 2 - 2 };
  },
  ding: (was, s) => struck(was, s, 'targets') >= 0 && 0.7,
  bounceLight: (was, s) => struck(was, s, 'slings') >= 0,
  bump: (was, s) =>
    was.mode === 'live' && s.mode === 'live' && s.score === was.score
      ? jolt(was.ball, s.ball, FASTEST * 1.5, 250)
      : 0,
  sparkle: (was, s) => told(was, s, 'prize'),
  powerUp: (was, s) => told(was, s, 'set'),
  bonus: (was, s) => told(was, s, 'goal'),
  oops: (was, s) => told(was, s, 'saved'),
  drop: (was, s) => was.mode === 'live' && s.mode === 'lost',
  powerDown: (was, s) => s.balls < was.balls && s.balls > 0 && { force: 0.8, delay: 200 },
};
const M = 10;
const path = (pts: Point[], close = true) =>
  `M${pts.map((p) => `${p[0]} ${p[1]}`).join('L')}${close ? 'Z' : ''}`;

const EDGE = path([
  [-M, -M],
  [W + M, -M],
  [W + M, H + 40],
  [-M, H + 40],
]);

function Frame({ table }: { table: Table }) {
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path d={EDGE + path(table.frame)} fill="var(--z-used)" fillRule="evenodd" />
      <path d={path(table.frame, false)} fill="none" stroke="var(--z-ink)" strokeWidth={4} />
    </g>
  );
}

function batPath(f: Flipper) {
  const { length: l, base: a, tip: b } = f;
  return `M0 ${-a}L${l} ${-b}A${b} ${b} 0 0 1 ${l} ${b}L0 ${a}A${a} ${a} 0 0 1 0 ${-a}Z`;
}
const BATS = FLIPPERS.map(batPath);

function angleOf(f: Flipper, swing: number) {
  const a = f.rest - ((f.rest + f.raised) * swing) / (f.dirs.length - 1);
  return f.side > 0 ? a : 180 - a;
}

const STAR = Array.from({ length: 10 }, (_, i): Point => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  const r = i % 2 ? 6 : 13;
  return [Math.round(Math.cos(a) * r * 10) / 10, Math.round(Math.sin(a) * r * 10) / 10];
});
const STAR_PATH = path(STAR);

function TargetMark({
  t,
  i,
  lit,
  prize,
  flash,
}: {
  t: Target;
  i: number;
  lit: boolean;
  prize: boolean;
  flash: boolean;
}) {
  const dx = t.to[0] - t.from[0];
  const dy = t.to[1] - t.from[1];
  const len = Math.hypot(dx, dy);
  const [fx, fy] = t.face;
  const at = (k: number, out: number): Point => [
    t.from[0] + (dx * k) / len + fx * out,
    t.from[1] + (dy * k) / len + fy * out,
  ];
  const depth = flash ? 9 : 6;
  const [cx, cy] = at(len / 2, 26);
  return (
    <g data-target={i} data-lit={lit || undefined}>
      <path
        d={path([at(4, -5), at(len - 4, -5), at(len - 4, depth), at(4, depth)])}
        fill={lit ? 'var(--z-accent)' : flash ? 'var(--z-ink)' : 'var(--z-paper)'}
        stroke="var(--z-ink)"
        strokeWidth={3.5}
        strokeLinejoin="round"
      />
      {prize && (
        <path
          data-prize
          d={STAR_PATH}
          transform={`translate(${cx} ${cy})`}
          fill="var(--z-accent)"
          stroke="var(--z-ink)"
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
      )}
    </g>
  );
}

function newsOf(s: State) {
  if (!s.news || s.t - s.newsAt > NEWS_FOR) return '';
  const [kind, n] = s.news.split(':');
  if (kind === 'goal') return `${withCommas(Number(n))} reached!`;
  if (kind === 'set') return `All lit! ×${n}`;
  if (kind === 'prize') return 'Star bonus!';
  if (kind === 'saved') return 'Ball saved';
  if (kind === 'last') return 'Last ball';
  return s.balls > 0 ? 'Ball lost' : '';
}

export default function View(_: ViewProps<typeof game>) {
  const [going, setGoing] = useState(false);
  const [touch] = useState(
    () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  );
  const c = useRef({
    down: new Map<string, number>(),
    sent: 0,
    owed: 0,
    dirty: false,
  }).current;

  const run = useRealtime<typeof game>({
    running: going,
    glide: GLIDE,
    holdMs: 900,
    sounds: SOUNDS,
    onStep() {
      c.sent = 0;
      if (c.dirty) send(0);
    },
  });
  const s = run.state;
  const live = !run.over;
  const paused = live && !going && run.phase === 'playing';
  const table = tableOf(s.plan);
  const frame = useMemo(() => <Frame table={table} />, [table]);

  const heldNow = () => {
    let h = 0;
    for (const v of c.down.values()) h |= v & 3;
    return h;
  };
  function send(extra: number) {
    c.owed |= extra;
    // The run takes only a few inputs a step; the rest wait for the next.
    if (c.sent >= 3) {
      c.dirty = true;
      return;
    }
    c.sent++;
    c.dirty = false;
    run.input(heldNow() | c.owed);
    c.owed = 0;
  }
  const press = (id: string, what: number) => {
    if (!live || c.down.has(id)) return;
    if (!going) {
      setGoing(true);
      c.sent = 0;
      if (paused) return;
      send(LAUNCH);
      return;
    }
    c.down.set(id, what);
    send(what === 4 ? LAUNCH : what << 2);
  };
  const release = (id: string) => {
    const what = c.down.get(id);
    if (what === undefined) return;
    c.down.delete(id);
    if (live && what !== 4) send(0);
  };
  const pause = () => {
    if (c.down.size) {
      c.down.clear();
      c.sent = 0;
      send(0);
    }
    setGoing(false);
  };
  const keys = useRef({ press, release, pause, going });
  keys.current = { press, release, pause, going };

  useEffect(() => {
    if (!live) return;
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = keys.current;
      if (e.code === 'Escape') {
        if (k.going) k.pause();
        return;
      }
      const what = KEYS[e.code];
      if (!what) return;
      e.preventDefault();
      if (!e.repeat) k.press(e.code, what);
    };
    const up = (e: KeyboardEvent) => {
      if (!KEYS[e.code]) return;
      e.preventDefault();
      keys.current.release(e.code);
    };
    const away = () => keys.current.pause();
    const hide = () => document.hidden && away();
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', away);
    document.addEventListener('visibilitychange', hide);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [live]);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!live) return;
    e.preventDefault();
    window.focus();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const box = (e.currentTarget.querySelector('svg') ?? e.currentTarget).getBoundingClientRect();
    const split = box.left + (box.width * (MID + M)) / (W + 2 * M);
    const right = (e.pointerType === 'mouse' && e.button === 2) || e.clientX > split;
    press(`p${e.pointerId}`, right ? 2 : 1);
  };
  const onUp = (e: PointerEvent) => release(`p${e.pointerId}`);

  const fresh = (slot: number, n = 8) => s.t - s.hits[slot] < n;
  const nb = table.bumpers.length;
  const nt = table.targets.length;
  const b = s.ball;
  const left = Math.ceil((LENGTH - s.t) / RATE);
  const goal = goalFor(s.score);
  const news = newsOf(s);
  const waiting = s.mode === 'ready';
  const lit = s.lit.filter(Boolean).length;

  const hint = !live
    ? run.phase === 'saving'
      ? 'Checking your score…'
      : '\u00a0'
    : paused
      ? 'Paused.'
      : !going
        ? TWIST_TEXT[s.twist] || `Reach ${withCommas(GOALS[0])} to win.`
        : waiting
          ? touch
            ? 'Tap to launch.'
            : 'Press Space to launch.'
          : s.t > 8 * RATE && s.twist !== 'none'
            ? TWIST_TEXT[s.twist]
            : touch
              ? 'Tap either side to flip. Hold to catch.'
              : 'Flip with ← and →. Hold to catch.';

  const card = live && (!going || waiting);

  return (
    <Board accent="clay" width={760} className="pin">
      <Stats className="pin-stats">
        <Stat label="Score" value={<span data-score={s.score}>{withCommas(s.score)}</span>} />
        <Stat label="Goal" value={withCommas(goal)} />
        <Stat
          label="Balls"
          value={
            <span className="pin-balls" role="img" aria-label={`${s.balls} left`}>
              {Array.from({ length: s.total }, (_, i) => (
                <i key={i} data-on={i < s.balls || undefined} />
              ))}
            </span>
          }
        />
        <div className="pin-extra">
          <Stat label="Multiplier" value={`×${s.mult}`} />
          <Stat
            label="Time"
            value={`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
          />
        </div>
      </Stats>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys and the button inside do the same */}
      <div
        className="pin-stage"
        data-live={live || undefined}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onLostPointerCapture={onUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Playfield
          width={W}
          height={H}
          margin={M}
          turn={false}
          background="var(--z-paper)"
          label={`Pinball table. Score ${s.score}. ${lit} of ${nt} targets lit. Multiplier ${s.mult}.`}
        >
          {frame}
          <g textAnchor="middle">
            <text
              x={MID}
              y={410}
              className="pin-mult"
              data-on={s.mult > 1 || undefined}
              opacity={card ? 0 : 1}
            >
              ×{s.mult}
            </text>
            {s.lit.map((l, i) => (
              <circle
                key={i}
                cx={MID + (i - (nt - 1) / 2) * 18}
                cy={430}
                r={5.5}
                fill={l ? 'var(--z-accent)' : 'var(--z-paper)'}
                stroke={l ? 'var(--z-ink)' : 'var(--z-faint)'}
                strokeWidth={2.5}
              />
            ))}
            {s.mode === 'live' && s.save && (
              <text x={MID} y={596} className="pin-small">
                Ball save
              </text>
            )}
            {left <= 30 && live && (
              <text x={MID} y={462} className="pin-small pin-clock">
                {left}s
              </text>
            )}
          </g>
          {SLINGS.map((o, i) => {
            const on = fresh(nb + nt + i);
            return (
              <g key={i} strokeLinejoin="round" strokeLinecap="round">
                <path
                  d={path(o)}
                  fill={on ? 'var(--z-accent)' : 'var(--z-soft)'}
                  stroke="var(--z-ink)"
                  strokeWidth={4}
                />
                <path
                  d={path(
                    [0.12, 0.88].map(
                      (k): Point => [
                        o[0][0] + (o[1][0] - o[0][0]) * k,
                        o[0][1] + (o[1][1] - o[0][1]) * k,
                      ],
                    ),
                    false,
                  )}
                  stroke="var(--z-ink)"
                  strokeWidth={8}
                />
              </g>
            );
          })}
          {table.targets.map((t, i) => (
            <TargetMark
              key={i}
              t={t}
              i={i}
              lit={!!s.lit[i]}
              prize={s.prize === i}
              flash={fresh(nb + i)}
            />
          ))}
          {table.bumpers.map(([x, y], i) => {
            const on = fresh(i);
            return (
              <g key={i} data-bumper={i}>
                <circle
                  cx={x}
                  cy={y}
                  r={on ? BUMPER + 3 : BUMPER}
                  fill={on ? 'var(--z-accent)' : 'var(--z-paper)'}
                  stroke="var(--z-ink)"
                  strokeWidth={4}
                />
                <circle
                  cx={x}
                  cy={y}
                  r={BUMPER - 10}
                  fill={on ? 'var(--z-paper)' : 'var(--z-tint)'}
                  stroke="var(--z-ink)"
                  strokeWidth={3}
                />
              </g>
            );
          })}
          {waiting && (
            <path
              d={`M${SERVES[s.side][0] - 8} ${SERVES[s.side][1] - 24}l8 -10l8 10m-16 -16l8 -10l8 10`}
              fill="none"
              stroke="var(--z-deep)"
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {FLIPPERS.map((f, i) => (
            <g
              key={i}
              data-flipper={i}
              data-up={s.swing[i] > 12 || undefined}
              transform={`translate(${f.pivot[0]} ${f.pivot[1]}) rotate(${angleOf(f, s.swing[i])})`}
            >
              <path
                d={BATS[i]}
                fill="var(--z-accent)"
                stroke="var(--z-ink)"
                strokeWidth={3.5}
                strokeLinejoin="round"
              />
              <circle r={3.5} fill="var(--z-ink)" />
            </g>
          ))}
          {s.mode !== 'lost' && (
            <g data-ball data-x={b.x.toFixed(1)} data-y={b.y.toFixed(1)} data-mode={s.mode}>
              {s.mode === 'live' && (
                <line
                  x1={b.x - b.vx * 0.035}
                  y1={b.y - b.vy * 0.035}
                  x2={b.x}
                  y2={b.y}
                  stroke="var(--z-ink)"
                  strokeOpacity={0.12}
                  strokeWidth={R * 1.6}
                  strokeLinecap="round"
                />
              )}
              <circle cx={b.x} cy={b.y} r={R} fill="var(--z-ink)" />
              <circle cx={b.x - 3.5} cy={b.y - 3.5} r={3} fill="var(--z-paper)" />
            </g>
          )}
          {news && !card && (
            <text x={MID} y={350} textAnchor="middle" className="pin-news" key={s.newsAt}>
              {news}
            </text>
          )}
        </Playfield>
        {card && (
          <div className="pin-card">
            <button
              type="button"
              className="z-button"
              data-primary
              onClick={(e) => {
                if (e.detail !== 0) return;
                press('assist', 4);
                release('assist');
              }}
            >
              {paused ? 'Resume' : 'Launch ball'}
            </button>
          </div>
        )}
      </div>
      <Status className="pin-hint">{hint}</Status>
    </Board>
  );
}
