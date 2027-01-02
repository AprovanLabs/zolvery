import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  defineGame,
  Figure,
  Meter,
  readTokens,
  Status,
  type StepSounds,
  useRealtime,
  useRoom,
  type ViewProps,
  watchTokens,
  withCommas,
} from 'zolvery';
import { LENGTH, RATE, ZONE } from './body';
import {
  create,
  HEARTS,
  type Input,
  type Moment,
  metres,
  type State,
  score,
  step,
  zoneOf,
} from './course';
import { createScene, LAND_NAMES, type Scene } from './draw';
import { BEE, BUBBLE, BUG, GAP, glideOf, LEDGE, PAD, type Twist } from './level';
import { pilot } from './pilot';
import './style.css';

export const game = defineGame({
  name: 'Hop',
  description: 'Bounce a bunny across a fresh course every run.',
  daily: { optional: true, attempts: 3, distinct: 365 },
  setup: ({ random, daily }): State => create(random, daily),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: Input[]) => {
      step(s, inputs);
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
    // A new id, so scores from the first version of Hop stay behind.
    trail: {
      title: 'Best run',
      period: 'all',
      when: (_, f) => !f.daily,
      score: (s) => score(s),
    },
  },
});

const TWIST_TEXT: Record<Twist, [string, string]> = {
  none: ['', ''],
  bouncy: ['Bouncy day', 'Extra mushrooms, and each bounce pays 50.'],
  breezy: ['Breezy day', 'Longer glides, and bubbles pay triple.'],
  buggy: ['Buggy day', 'More beetles, and booping them pays double.'],
  starry: ['Starry day', 'More high roads, and streaks pay double.'],
};

const SCALE = [0, 2, 4, 7, 9, 12];
const did = (s: State, m: Moment) => s.now.includes(m);
const SOUNDS: StepSounds<State> = {
  jump: (_, s) => did(s, 'jump') && 0.7,
  bounceLight: (_, s) => did(s, 'hop') && { force: 0.7, pitch: 3 },
  land: (was, s) => did(s, 'land') && Math.max(0.3, Math.min(1, -was.vy / 13)),
  flutter: (was, s) => s.gliding && was.glide === glideOf(s.twist) && 0.4,
  boing: (_, s) => did(s, 'spring') && { force: 0.9, pitch: -2 },
  bounce: (_, s) => did(s, 'bounce') && { force: 0.9, pitch: 2 },
  pop: (_, s) => did(s, 'bubble'),
  collect: (_, s) => did(s, 'star') && { force: 0.7, pitch: SCALE[s.combo % 6] - 2 },
  bonus: (_, s) => did(s, 'combo') && s.combo > 1 && 0.5,
  swish: (_, s) => did(s, 'close'),
  chime: (_, s) => did(s, 'zone') && 0.6,
  thud: (_, s) => did(s, 'hurt') && !s.over,
  crash: (was, s) => !was.over && s.over === 'crash',
  fall: (_, s) => did(s, 'drop') && (s.over ? 1 : 0.7),
  cheer: (_, s) => did(s, 'finish'),
};

const KEYS = [' ', 'ArrowUp', 'w', 'W', 'Enter'];

/** A tip the first time each kind of thing comes into view. */
const TIPS: Record<number, string> = {
  [PAD]: 'Mushrooms fling you sky high.',
  [BUG]: 'Land on beetles to boop them.',
  [BUBBLE]: 'Bubbles give your hop back.',
  [LEDGE]: 'Jump up through planks.',
  [BEE]: 'Stay low under bees.',
  [GAP]: 'Hop twice and hold to glide.',
};

const hudOf = (s: State, tip: string) => ({
  score: score(s),
  stars: s.count,
  combo: s.combo,
  hearts: s.hearts,
  done: Math.floor((s.t / LENGTH) * 200) / 2,
  zone: zoneOf(s),
  fresh: s.t >= ZONE && s.t % ZONE < 140,
  tip,
});
type Hud = ReturnType<typeof hudOf>;
const same = (a: Hud, b: Hud) => (Object.keys(a) as (keyof Hud)[]).every((k) => a[k] === b[k]);

export default function View({ daily }: ViewProps<typeof game>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const [going, setGoing] = useState(false);
  const [shown, setShown] = useState(false);
  const [hud, setHud] = useState<Hud | null>(null);
  const [touching] = useState(
    () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  );
  /** The key or pointer holding the button down. */
  const held = useRef<string | null>(null);
  const jumping = useRef(false);
  const latest = useRef<State | null>(null);
  const coach = useRef({ seen: new Set<number>(), tip: '', until: 0 }).current;

  const teach = (s: State) => {
    if (s.t < coach.until) return coach.tip;
    const things = s.level.things;
    for (let i = s.ti; i < things.length; i++) {
      const [kind, x, y, w] = things[i];
      if (x > s.x + 420) break;
      if (x < s.x || !TIPS[kind] || coach.seen.has(kind)) continue;
      if ((kind === BEE && y < 60) || (kind === GAP && w < s.speed * 42)) continue;
      coach.seen.add(kind);
      coach.tip = TIPS[kind];
      coach.until = s.t + 200;
      return coach.tip;
    }
    return '';
  };

  const run = useRealtime<typeof game>({
    running: going,
    holdMs: 1400,
    sounds: SOUNDS,
    onStep(s) {
      scene.current?.stepped(s);
      const h = hudOf(s, teach(s));
      setHud((o) => (o && same(o, h) ? o : h));
    },
    onFrame: (s, alpha) => scene.current?.draw(s, alpha, true),
  });
  const s = run.state;
  latest.current = s;
  const live = !run.over;
  const paused = live && !going && run.phase === 'playing';
  const [fresh] = useState(live);

  // The course fills the screen and keeps its size once the run is over.
  const room = useRoom();
  const kept = useRef(room);
  if (live || !fresh) kept.current = room;
  const tall = Math.round(
    Math.max(240, Math.min(kept.current.portrait ? 480 : 540, kept.current.height - 220)),
  );
  const wide = kept.current.portrait ? 560 : Math.round(Math.max(560, tall * 1.7 + 30));

  useEffect(() => {
    const el = canvas.current!;
    const sc = createScene(el, readTokens);
    scene.current = sc;
    sc.rest(latest.current!);
    const paint = () => {
      sc.resize();
      sc.draw(latest.current!);
    };
    paint();
    const watch = new ResizeObserver(paint);
    watch.observe(el);
    const unwatch = watchTokens(() => {
      sc.recolor();
      sc.draw(latest.current!);
    });
    return () => {
      watch.disconnect();
      unwatch();
      scene.current = null;
    };
  }, []);

  // The bunny fidgets before the start and keeps moving after the end.
  const waiting = live && !going && !paused;
  useEffect(() => {
    if (!(waiting || (!live && fresh))) return;
    let id = 0;
    const until = waiting ? Infinity : performance.now() + 3200;
    const tick = (now: number) => {
      scene.current?.draw(latest.current!, 1, true);
      if (now < until) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    const t = waiting ? 0 : setTimeout(() => setShown(true), 800);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(t);
    };
  }, [live, fresh, waiting]);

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
  const pause = () => {
    release();
    setGoing(false);
  };
  const keys = useRef({ press, release, pause });
  keys.current = { press, release, pause };

  useEffect(() => {
    if (!live) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'p') return keys.current.pause();
      if (!KEYS.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) keys.current.press(e.code);
    };
    const up = (e: KeyboardEvent) => {
      if (!KEYS.includes(e.key)) return;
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

  const h = live && hud ? hud : hudOf(s, '');
  const ended = run.over && (!fresh || shown);
  const [twist, about] = TWIST_TEXT[s.twist];
  const land = LAND_NAMES[s.level.lands[h.zone]];
  const hint = !live
    ? run.phase === 'saving'
      ? 'Checking your run…'
      : ''
    : paused
      ? 'The course waits for you.'
      : going
        ? h.tip || 'Hold to jump higher. Press again to hop.'
        : daily
          ? 'Everyone runs the same course today.'
          : touching
            ? 'Tap to start.'
            : 'Press Space or click to start.';

  return (
    <Board accent="sky" fill={false} width={wide} className="hop">
      <div className="hop-frame">
        <div className="hop-hud">
          <span className="hop-score" role="img" aria-label={`Score ${h.score}`}>
            {withCommas(h.score)}
          </span>
          <span className="hop-track">
            <Meter label="Course" value={h.done} max={100} bar hideLabel tone="accent" />
            <i style={{ left: '33.3%' }} />
            <i style={{ left: '66.6%' }} />
          </span>
          <span className="hop-stars" role="img" aria-label={`${h.stars} stars`}>
            <Figure name="star" />
            {h.stars}
          </span>
          <span className={h.hearts < HEARTS ? 'hop-hearts z-shake' : 'hop-hearts'} key={h.hearts}>
            <Meter
              label="Hearts"
              value={h.hearts}
              max={HEARTS}
              figure="heart"
              tone="bad"
              hideLabel
            />
          </span>
        </div>
        <div
          className="hop-stage"
          style={{ height: tall }}
          data-live={live || undefined}
          {...(live ? touch : {})}
        >
          <canvas ref={canvas} role="img" aria-label={`The course through ${land}`} />
          {live && going && h.combo > 1 && (
            <span className="hop-streak z-bump" key={h.combo}>
              <Badge tone="hold">Streak ×{h.combo}</Badge>
            </span>
          )}
          {live && going && h.fresh && (
            <span className="hop-land" key={h.zone}>
              {land}
            </span>
          )}
          {live && !going && (
            <div className="hop-card">
              <div className="z-appear">
                {paused ? (
                  <strong>Paused</strong>
                ) : (
                  <>
                    {twist ? <Badge tone="accent">{twist}</Badge> : <small>Your course</small>}
                    <strong>{land}</strong>
                    <span>
                      {about ||
                        `Then ${s.level.lands
                          .slice(1)
                          .map((l) => LAND_NAMES[l])
                          .join(' and ')}.`}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
          {ended && s.over && (
            <div className="hop-card" data-end={s.over}>
              <div className="z-rise">
                <Badge tone={s.over === 'finish' ? 'good' : 'bad'}>
                  {s.over === 'finish' ? 'You made it!' : s.over === 'fall' ? 'Whoops!' : 'Ouch!'}
                </Badge>
                <strong>{withCommas(score(s))}</strong>
                <span>
                  {metres(s)} m · {s.count} stars
                  {s.bounces > 0 && ` · ${s.bounces} ${s.bounces === 1 ? 'boop' : 'boops'}`}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
      {hint && <Status className="hop-hint">{hint}</Status>}
      {live && (
        <Button primary className="hop-go" {...touch}>
          {going ? 'Jump' : paused ? 'Resume' : 'Start running'}
        </Button>
      )}
    </Board>
  );
}
