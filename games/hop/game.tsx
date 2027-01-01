import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { Board, Button, defineGame, type StepSounds, useRealtime, type ViewProps } from 'zolvery';
import { create, type Input, LENGTH, metres, RATE, type State, score, step } from './course';
import { createScene, type Scene } from './draw';
import { pilot } from './pilot';
import './style.css';

export const game = defineGame({
  name: 'Hop',
  description: 'One button, a daily course, and two minutes to the finish.',
  daily: { optional: true, attempts: 3 },
  setup: ({ random }): State => create(random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: Input[], { random }) => {
      step(s, inputs, random);
    },
    sample: pilot,
  },
  end: (s) =>
    !s.over
      ? null
      : s.over === 'finish'
        ? { winners: [0], label: `Finished with ${score(s)} points` }
        : { winners: [], label: `${score(s)} points in ${metres(s)} m` },
  boards: {
    today: {
      title: "Today's course",
      period: 'day',
      when: (_, f) => f.daily,
      score: (s) => score(s),
    },
    best: { title: 'Best run', period: 'all', score: (s) => score(s) },
  },
});

const SCALE = [0, 2, 4, 7, 9, 12];
const SOUNDS: StepSounds<State> = {
  jump: (_, s) => s.now.includes('jump') && 0.7,
  boing: (_, s) => s.now.includes('hop') && { force: 0.6, pitch: 4 },
  land: (_, s) => s.now.includes('land') && 0.6,
  collect: (_, s) => s.now.includes('star') && { force: 0.7, pitch: SCALE[s.combo % 6] - 2 },
  bonus: (_, s) => s.now.includes('combo'),
  swish: (_, s) => s.now.includes('close'),
  crash: (was, s) => !was.over && s.over === 'crash',
  fall: (was, s) => !was.over && s.over === 'fall',
};

const KEYS = [' ', 'ArrowUp', 'w', 'W', 'Enter'];

const hudOf = (s: State) => ({
  score: score(s),
  stars: s.count,
  combo: s.combo,
  done: Math.floor((s.t / LENGTH) * 100),
});

export default function View({ daily }: ViewProps<typeof game>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const [going, setGoing] = useState(false);
  const [shown, setShown] = useState(false);
  const [hud, setHud] = useState<ReturnType<typeof hudOf> | null>(null);
  /** The key or pointer holding the button down. */
  const held = useRef<string | null>(null);
  const jumping = useRef(false);
  const latest = useRef<State | null>(null);

  const run = useRealtime<typeof game>({
    running: going,
    holdMs: 1100,
    sounds: SOUNDS,
    onStep(s) {
      scene.current?.stepped(s);
      const h = hudOf(s);
      setHud((o) =>
        o && o.score === h.score && o.stars === h.stars && o.combo === h.combo && o.done === h.done
          ? o
          : h,
      );
    },
    onFrame: (s, alpha) => scene.current?.draw(s, alpha, true),
  });
  const s = run.state;
  latest.current = s;
  const live = !run.over;
  const paused = live && !going && run.phase === 'playing';
  const [fresh] = useState(live);

  useEffect(() => {
    const el = canvas.current!;
    const sc = createScene(el);
    scene.current = sc;
    sc.rest(latest.current!);
    const paint = () => {
      sc.resize();
      sc.draw(latest.current!);
    };
    paint();
    const watch = new ResizeObserver(paint);
    watch.observe(el);
    return () => {
      watch.disconnect();
      scene.current = null;
    };
  }, []);

  // Keeps the crash or the celebration moving after the last step.
  useEffect(() => {
    if (live || !fresh) return;
    let id = 0;
    const until = performance.now() + 1800;
    const tick = (now: number) => {
      scene.current?.draw(latest.current!, 1, true);
      if (now < until) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    const t = setTimeout(() => setShown(true), 650);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(t);
    };
  }, [live, fresh]);

  const press = (by: string) => {
    if (!live || held.current !== null) return;
    held.current = by;
    if (going) jumping.current = run.input('down');
    else setGoing(true);
  };
  const release = (by?: string) => {
    if (held.current === null || (by !== undefined && by !== held.current)) return;
    held.current = null;
    if (live && jumping.current) run.input('up');
    jumping.current = false;
  };
  const keys = useRef({ press, release });
  keys.current = { press, release };

  useEffect(() => {
    if (!live) return;
    const down = (e: KeyboardEvent) => {
      if (!KEYS.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) keys.current.press(e.code);
    };
    const up = (e: KeyboardEvent) => {
      if (!KEYS.includes(e.key)) return;
      e.preventDefault();
      keys.current.release(e.code);
    };
    const away = () => {
      keys.current.release();
      setGoing(false);
    };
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

  const letGo = (e: PointerEvent) => release(`p${e.pointerId}`);
  const touch = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button > 0) return;
      e.preventDefault();
      window.focus();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      press(`p${e.pointerId}`);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onLostPointerCapture: letGo,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    // Assistive technology clicks without a pointer.
    onClick(e: MouseEvent) {
      if (e.detail !== 0) return;
      press('assist');
      setTimeout(() => keys.current.release('assist'), 200);
    },
  };

  const h = hud ?? hudOf(s);
  const ended = run.over && (!fresh || shown);
  const hint = !live
    ? run.phase === 'saving'
      ? 'Checking your run…'
      : ''
    : paused
      ? 'The course waits for you.'
      : going
        ? 'Hold to jump higher. Press again in the air.'
        : daily
          ? 'Everyone runs the same course today.'
          : 'Press Space or tap to start.';

  return (
    <Board fill width={560} className="hop">
      <div className="hop-stage z-grow" data-live={live || undefined} {...(live ? touch : {})}>
        <canvas ref={canvas} role="img" aria-label="The course" />
        <div className="hop-hud">
          <span className="hop-score" role="img" aria-label={`Score ${h.score}`}>
            {h.score}
          </span>
          <span className="hop-track" aria-hidden="true">
            <span style={{ width: `${h.done}%` }} />
          </span>
          <span className="hop-stars" role="img" aria-label={`${h.stars} stars`}>
            {h.combo > 1 && live && <b key={h.combo}>×{h.combo}</b>}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
            </svg>
            {h.stars}
          </span>
        </div>
        {live && !going && (
          <div className="hop-card">
            <strong>{paused ? 'Paused' : 'Ready?'}</strong>
            <span>{paused ? 'Press to carry on' : 'Clear the crates, spikes, and gaps'}</span>
          </div>
        )}
        {ended && s.over && (
          <div className="hop-card" data-end={s.over}>
            <span>
              {s.over === 'finish' ? 'You made it!' : s.over === 'fall' ? 'Whoops!' : 'Ouch!'}
            </span>
            <strong>{score(s)}</strong>
          </div>
        )}
      </div>
      <div className="hop-foot">
        <p className="hop-hint" role="status">
          {hint}
        </p>
        {live && (
          <Button primary className="hop-go" {...touch}>
            {going ? 'Jump' : paused ? 'Resume' : 'Start running'}
          </Button>
        )}
      </div>
    </Board>
  );
}
