import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  Column,
  Controls,
  dayNumber,
  defineGame,
  type Point,
  playSound,
  refuse,
  SceneView,
  Text,
  ToolButton,
  useDraft,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import { ACCENT, entryOf, icon, LEAD, piecesWord, plan, replay, rung, seconds } from './art';
import bank from './boards.txt';
import {
  BUMP,
  type Course,
  checkPieces,
  type Day,
  fits,
  flipped,
  H,
  MOST,
  NAMES,
  nextGoal,
  type Piece,
  RAMP,
  type Run,
  reach,
  run,
  STEP,
  settle,
  suggest,
  TURNS,
  toward,
  unpack,
  W,
} from './course';
import { editSound, soundsOf } from './sounds';
import './style.css';

const BOARDS = bank.trim().split('\n');

const boardFor = (day: string) => BOARDS[dayNumber(day) % BOARDS.length];

type State = {
  course: Course;
  runs: Piece[][];
  /** Place in the bank, so a bot can find its way in practice. */
  at: number;
  built: Piece[] | null;
  daily: boolean;
};

const dayOf = (content: unknown): Day => unpack((content as { board?: unknown } | null)?.board);

export const game = defineGame({
  name: 'Marble Detour',
  description: 'Build a marble run that rings every bell, then rate the runs others built.',
  daily: {
    content: ({ day }) => ({ board: boardFor(day) }),
    distinct: BOARDS.length,
  },
  setup: ({ content, daily, random }): State => {
    const today = dayOf(content);
    // Practice wanders through the other boards.
    const at = daily ? -1 : random.int(0, BOARDS.length - 1);
    return { ...(daily ? today : unpack(BOARDS[at])), at, built: null, daily };
  },
  moves: {
    enter(s, pieces: Piece[]) {
      const built = checkPieces(s.course, pieces);
      const r = run(s.course, built);
      if (rung(r) < r.bells.length) refuse('The marble has to ring every bell');
      if (r.end !== 'cup') refuse('The marble has to land in the cup');
      s.built = built;
    },
  },
  // Other ways through stay hidden until the player has finished.
  view: (s) => ({
    course: s.course,
    at: s.at,
    built: s.built,
    others: s.built && !s.daily ? s.runs : [],
  }),
  end: (s) =>
    s.built
      ? {
          winners: [0],
          label: s.daily ? 'Marble run entered' : `Solved with ${piecesWord(s.built.length)}`,
        }
      : null,
  bot: (v, { content, random }) =>
    v.built
      ? null
      : ['enter', random.pick((v.at < 0 ? dayOf(content) : unpack(BOARDS[v.at])).runs)],
  boards: {
    today: {
      title: 'Best marble runs',
      period: 'day',
      when: (_, f) => f.daily,
      prompt: ({ content }) => dayOf(content).course.name,
      entry: (s) => s.built && entryOf(s.course, s.built),
      examples: ({ content }) => {
        const { course, runs } = dayOf(content);
        return runs.map((r) => entryOf(course, r));
      },
      votes: {
        style: 'rate',
        ask: 'How was that run?',
        labels: ['Plain', 'Clever', 'Brilliant'],
        perPlayer: 6,
      },
    },
  },
});

const ICONS = NAMES.map((_, k) => icon(k));
const NONE: Piece[] = [];
const noop = () => {};
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays the sounds of a run alongside its replay. */
function useRunSounds(pieces: readonly Piece[], r: Run, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const timers = soundsOf(pieces, r).map((b) =>
      setTimeout(() => playSound(b.sound, b.how), b.t * 1000),
    );
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [on, r]);
}

const GLYPHS = {
  left: 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5L4.5 8.8M4.5 4.5v4.3h4.3',
  right: 'M19.5 12a7.5 7.5 0 1 1-2.4-5.5l2.4 2.3M19.5 4.5v4.3h-4.3',
  flip: 'M12 3.5v17M8.5 7 3.5 17h5zM15.5 7l5 10h-5z',
  remove: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5',
};

function Adjust({
  glyph,
  label,
  name = label,
  keys,
  off,
  onUse,
}: {
  glyph: keyof typeof GLYPHS;
  label: string;
  name?: string;
  keys: string;
  off: boolean;
  onUse: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-keyshortcuts={keys}
      title={`${name} (${keys})`}
      disabled={off}
      onClick={onUse}
    >
      <svg className="m-glyph" viewBox="0 0 24 24" aria-hidden="true">
        <path d={GLYPHS[glyph]} />
      </svg>
      {label}
    </button>
  );
}

function Bells({ n, of }: { n: number; of: number }) {
  return (
    <span className="m-bells" role="img" aria-label={`Bells rung: ${n} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <svg key={i} viewBox="-17 -17 34 35" data-on={i < n || undefined} aria-hidden="true">
          <circle cx="0" cy="12" r="4" />
          <path d="M0-13c5 0 8 4 8.5 10 .4 5 2 8 5.5 12h-28c3.5-4 5.1-7 5.5-12 .5-6 3.5-10 8.5-10z" />
        </svg>
      ))}
    </span>
  );
}

function facing(p: Piece) {
  if (p[0] === BUMP) return '';
  const right = p[3] >= TURNS[p[0]] / 2;
  const way = right ? 'right' : 'left';
  if (p[0] === RAMP)
    return `, ${['steep', 'medium', 'gentle'][right ? 5 - p[3] : p[3]]} slope ${way}`;
  return `, ${p[3] === 0 || p[3] === 3 ? 'long' : 'high'} throw ${way}`;
}

function advice(r: Run, pieces: Piece[], held: number): string {
  if (r.solved) return 'Every bell rung. That run works!';
  if (!pieces.length) return 'Add a piece to steer the marble.';
  const left = r.bells.length - rung(r);
  if (held >= 0 && r.hits[held] < 0) return "Drag it into the marble's path.";
  if (r.end === 'stuck') return 'The marble gets stuck. Open a way out.';
  if (r.end === 'long') return 'Too long. Keep it under 8 seconds.';
  if (!left) return 'All bells rung. Now reach the cup.';
  return `${left} more ${left === 1 ? 'bell' : 'bells'} to ring.`;
}

const ARROWS: Record<string, Point> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

type Grab = {
  id: number;
  /** Index of the piece being moved, or -1. */
  i: number;
  /** Kind being dragged in from the tray, or -1. */
  kind: number;
  /** True when the press began on empty board. */
  empty: boolean;
  x0: number;
  y0: number;
  from: Piece | null;
  before: Piece[];
  /** The run before this press. */
  was: Run;
  moved: boolean;
  again: boolean;
  lift: number;
};

function Build({
  course,
  daily,
  enter,
}: {
  course: Course;
  daily: boolean;
  enter: (p: Piece[]) => void;
}) {
  const room = useRoom();
  const wide = !room.portrait;
  const [draft, setSaved] = useDraft<Piece[]>(NONE, `${course.name}${course.start}`, 'pieces');
  const saved = useMemo(() => {
    try {
      return draft === NONE ? NONE : checkPieces(course, draft);
    } catch {
      return NONE;
    }
  }, [course, draft]);
  const [live, setLive] = useState<Piece[] | null>(null);
  const pieces = live ?? saved;
  const past = useRef<Piece[][]>([]);
  const [pick, setPick] = useState(-1);
  const held = pick < pieces.length ? pick : -1;
  // Keys can arrive faster than the view redraws, so edits read from here.
  const edit = useRef({ kept: saved, held });
  edit.current = { kept: saved, held };
  const [watch, setWatch] = useState(false);
  const [watched, setWatched] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const grab = useRef<Grab | null>(null);
  const latest = useRef<Piece[] | null>(null);
  const dragged = useRef(false);

  const sig = JSON.stringify(pieces);
  const r = useMemo(() => run(course, pieces), [course, sig]);
  const still = useMemo(() => plan(course, pieces, r, held), [r, held]);
  const film = useMemo(() => (watch ? replay(course, pieces, r) : null), [r, watch]);

  useRunSounds(pieces, r, watch);

  // The count of bells follows the marble as it falls.
  const [heard, setHeard] = useState(0);
  useEffect(() => {
    if (!watch) return;
    const timers = r.bells
      .filter((t) => t >= 0)
      .map((t) => setTimeout(() => setHeard((n) => n + 1), (t + LEAD) * 1000));
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [watch, r]);

  const preview = (next: Piece[] | null) => {
    latest.current = next;
    setLive(next);
  };
  const choose = (i: number) => {
    edit.current.held = i;
    setPick(i);
  };
  const commit = (next: Piece[], before = edit.current.kept) => {
    preview(null);
    setWatch(false);
    setNote(null);
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    const noise = editSound(before, next);
    if (noise) playSound(noise, { force: 0.6 });
    past.current = [...past.current.slice(-60), before];
    edit.current.kept = next;
    setSaved(next);
  };
  const undo = () => {
    const back = past.current.pop();
    if (!back) return;
    edit.current.kept = back;
    setSaved(back);
    setWatch(false);
    setNote(null);
  };
  const deny = (why: string) => {
    playSound('nope');
    setNote(why);
  };
  const full = pieces.length >= MOST;
  const add = (kind: number) => {
    const { kept } = edit.current;
    if (kept.length >= MOST) return deny(`That's all ${MOST} pieces. Remove one first.`);
    const p = suggest(course, kept, run(course, kept), kind);
    if (!p) return deny('No room for that piece.');
    commit([...kept, p]);
    choose(kept.length);
  };
  const swap = (i: number, p: Piece) => commit(edit.current.kept.map((o, j) => (j === i ? p : o)));
  const turnTo = (i: number, t: number) => {
    const { kept } = edit.current;
    const p = kept[i];
    if (!p || t < 0 || t >= TURNS[p[0]] || t === p[3]) return;
    const q = settle(course, kept, [p[0], p[1], p[2], t], i, 2);
    if (q) swap(i, q);
    else deny('No room to turn it here.');
  };
  const tilt = (by: number) => {
    const { kept, held } = edit.current;
    if (kept[held]) turnTo(held, kept[held][3] + by);
  };
  const flip = (i = edit.current.held) => {
    const p = edit.current.kept[i];
    if (p) turnTo(i, flipped(p));
  };
  const remove = () => {
    const { kept, held } = edit.current;
    if (held < 0) return;
    commit(kept.filter((_, i) => i !== held));
    choose(-1);
  };
  const nudge = (dx: number, dy: number) => {
    const { kept, held } = edit.current;
    const p = kept[held];
    // Hop over anything in the way.
    for (let k = 1; k <= 8; k++) {
      const q: Piece = [p[0], p[1] + dx * STEP * k, p[2] + dy * STEP * k, p[3]];
      if (fits(course, kept, q, held)) return swap(held, q);
    }
  };
  const ended = () => {
    if (r.solved) setWatched(true);
    // Without motion the run is over at once, so only its end sounds.
    if (calm()) playSound(r.end === 'cup' ? 'drop' : 'oops');
    setWatch(false);
  };
  const drop = () => {
    if (watch) return ended();
    setNote(null);
    setHeard(0);
    setWatch(true);
  };
  // The first working run is watched before it can be entered.
  const ready = r.solved && watched;

  useKeys((k) => {
    const key = k.length === 1 ? k.toLowerCase() : k;
    const { kept, held } = edit.current;
    if (key === '1' || key === '2' || key === '3') add(Number(key) - 1);
    else if (key === 'u' || key === 'z') undo();
    else if (key === ' ') drop();
    else if (key === 'n' && kept.length) choose((held + 1) % kept.length);
    else if (!kept[held]) return;
    else if (Object.hasOwn(ARROWS, key)) nudge(...ARROWS[key]);
    else if (key === 'q' || key === '[') tilt(-1);
    else if (key === 'e' || key === ']') tilt(1);
    else if (key === 'f') flip();
    else if (key === 'Delete' || key === 'Backspace' || key === 'x') remove();
    else if (key === 'Escape') choose(-1);
    else return;
    return true;
  });

  const box = () => field.current!.querySelector('svg')!.getBoundingClientRect();
  const at = (x: number, y: number): Point => {
    const b = box();
    return [((x - b.left) / b.width) * W, ((y - b.top) / b.height) * H];
  };

  const hold = (e: PointerEvent<HTMLElement>, g: Partial<Grab>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = {
      id: e.pointerId,
      i: -1,
      kind: -1,
      empty: false,
      x0: e.clientX,
      y0: e.clientY,
      from: null,
      before: saved,
      was: r,
      moved: false,
      again: false,
      lift: 0,
      ...g,
    };
  };

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (grab.current || e.button > 0) return;
    if (watch) ended();
    const [x, y] = at(e.clientX, e.clientY);
    const touch = e.pointerType !== 'mouse';
    let best = -1;
    let near = touch ? 22 : 10;
    saved.forEach((p, i) => {
      // The piece already chosen wins close calls.
      const d = reach(p, x, y) - (i === held ? 5 : 0);
      if (d < near) {
        near = d;
        best = i;
      }
    });
    if (best >= 0) {
      hold(e, { i: best, from: saved[best], again: best === held });
      choose(best);
    } else if (touch && held >= 0) {
      // A finger on empty board steers the chosen piece without covering it.
      hold(e, { i: held, from: saved[held], empty: true });
    } else hold(e, { empty: true });
  };

  const take = (e: PointerEvent<HTMLButtonElement>, kind: number) => {
    dragged.current = false;
    if (grab.current || e.button > 0 || full) return;
    hold(e, { kind, lift: e.pointerType === 'mouse' ? 0 : 48 });
  };

  const drag = (e: PointerEvent<HTMLElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (!g.moved) {
      if (dx * dx + dy * dy < (g.kind >= 0 ? 100 : 25)) return;
      g.moved = true;
      if (g.kind >= 0) {
        dragged.current = true;
        e.currentTarget.blur();
        setWatch(false);
      }
    }
    if (g.kind >= 0) {
      const [x, y] = at(e.clientX, e.clientY - g.lift);
      if (x < -12 || x > W + 12 || y < -12 || y > H + 12) {
        preview(null);
        choose(-1);
        return;
      }
      const base: Piece = [g.kind, x, y, g.kind === RAMP ? 4 : 0];
      base[3] = toward(base, nextGoal(course, g.was, [x, y])[0] - x);
      const q = settle(course, g.before, base, -1, 4);
      if (!q) return;
      preview([...g.before, q]);
      choose(g.before.length);
      return;
    }
    if (!g.from) return;
    const scale = W / box().width;
    const [kind, x, y, t] = g.from;
    const q = settle(course, g.before, [kind, x + dx * scale, y + dy * scale, t], g.i, 3);
    if (q) preview(g.before.map((o, j) => (j === g.i ? q : o)));
  };

  const release = (e: PointerEvent<HTMLElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    grab.current = null;
    if (e.type === 'pointercancel') {
      preview(null);
      if (g.kind >= 0 && g.moved) choose(-1);
    } else if (g.moved) {
      if (latest.current) commit(latest.current, g.before);
    } else if (g.empty) choose(-1);
    else if (g.again) flip(g.i);
  };

  const hands = { onPointerMove: drag, onPointerUp: release, onPointerCancel: release };

  // A release outside the window can go missing.
  useEffect(() => {
    const stop = () => {
      if (!grab.current) return;
      grab.current = null;
      latest.current = null;
      setLive(null);
    };
    // Keeps a quick drag from counting as a fling, which would swallow the next tap.
    const el = field.current!;
    const still = (e: TouchEvent) => e.cancelable && e.preventDefault();
    el.addEventListener('touchstart', still, { passive: false });
    addEventListener('blur', stop);
    return () => {
      el.removeEventListener('touchstart', still);
      removeEventListener('blur', stop);
    };
  }, []);

  const tall = wide ? Math.min(700, room.height - 32) : Math.max(320, room.height - 262);
  const size = Math.round(Math.max(260, Math.min(wide ? 600 : 480, (tall * W) / H)));
  const p = pieces[held];
  const turns = p ? TURNS[p[0]] : 1;

  return (
    <Board accent={ACCENT} fill={false} width={wide ? size + 410 : Math.max(size, 360) + 24}>
      <div
        className="m-play"
        data-wide={wide || undefined}
        data-low={(wide && room.height < 480) || undefined}
      >
        <header className="m-head">
          <Text look="title" align="start">
            {course.name}
          </Text>
          <span
            className="m-left"
            role="img"
            aria-label={`Pieces used: ${pieces.length} of ${MOST}`}
          >
            {pieces.length}/{MOST} pieces
          </span>
          <Bells n={watch ? heard : rung(r)} of={r.bells.length} />
        </header>
        <div
          className="m-field"
          ref={field}
          style={{ width: size }}
          onPointerDown={press}
          {...hands}
        >
          {film ? (
            <SceneView key="film" scene={film} onEnd={ended} onPoint={noop} bare />
          ) : (
            <>
              <div aria-hidden="true">
                <SceneView scene={still.under} bare>
                  {still.path.length >= 4 && (
                    <polyline className="m-path" points={still.path.join(' ')} />
                  )}
                </SceneView>
              </div>
              <div className="m-over">
                <SceneView scene={still.over} bare />
              </div>
            </>
          )}
          {pieces.map((q, i) => (
            <button
              key={i}
              type="button"
              className="m-spot"
              style={{ left: `${(q[1] / W) * 100}%`, top: `${(q[2] / H) * 100}%` }}
              aria-pressed={i === held}
              aria-label={`${NAMES[q[0]]} ${i + 1}${facing(q)}`}
              onFocus={() => choose(i)}
              onClick={() => flip(i)}
            />
          ))}
        </div>
        <div className="m-side">
          <div className="m-bench">
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
            <div className="m-tray" role="group" aria-label="Add a piece">
              {NAMES.map((name, k) => (
                <button
                  key={name}
                  type="button"
                  className="m-add"
                  aria-label={`Add ${name.toLowerCase()}`}
                  aria-keyshortcuts={String(k + 1)}
                  aria-disabled={full || undefined}
                  title={`Add ${name.toLowerCase()} (${k + 1})`}
                  onPointerDown={(e) => take(e, k)}
                  {...hands}
                  onClick={(e) => {
                    if (dragged.current && e.detail > 0) dragged.current = false;
                    else add(k);
                  }}
                >
                  <span className="m-icon" aria-hidden="true">
                    <SceneView scene={ICONS[k]} bare />
                  </span>
                  {name}
                </button>
              ))}
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
            <div className="m-adjust" role="group" aria-label="Adjust piece">
              <Adjust
                glyph="left"
                label="Tilt"
                name="Tilt left"
                keys="Q"
                off={!p || p[3] === 0}
                onUse={() => tilt(-1)}
              />
              <Adjust
                glyph="right"
                label="Tilt"
                name="Tilt right"
                keys="E"
                off={!p || p[3] >= turns - 1}
                onUse={() => tilt(1)}
              />
              <Adjust glyph="flip" label="Flip" keys="F" off={turns === 1} onUse={() => flip()} />
              <Adjust glyph="remove" label="Remove" keys="Delete" off={!p} onUse={remove} />
            </div>
          </div>
          <Controls
            status={note ?? (watch ? 'Here it goes…' : advice(r, pieces, held))}
            tone={!note && !watch && r.solved ? 'good' : undefined}
          >
            <ToolButton tool="undo" disabled={!past.current.length} onClick={undo} />
            {ready ? (
              <>
                <ToolButton onClick={drop}>{watch ? 'Stop' : 'Watch'}</ToolButton>
                <Button primary onClick={() => enter(saved)}>
                  {daily ? 'Enter run' : 'Finish'}
                </Button>
              </>
            ) : (
              <Button primary onClick={drop}>
                {watch ? 'Stop' : 'Drop marble'}
              </Button>
            )}
          </Controls>
        </div>
      </div>
    </Board>
  );
}

function Done({
  course,
  built,
  others,
  daily,
}: {
  course: Course;
  built: Piece[];
  others: Piece[][];
  daily: boolean;
}) {
  const [shown, setShown] = useState(-1);
  const [open, setOpen] = useState(false);
  const list = shown < 0 ? built : others[shown];
  const r = useMemo(() => run(course, list), [course, list]);
  const film = useMemo(() => replay(course, list, r), [r]);
  // Only runs the player asks for make sound.
  const [playing, setPlaying] = useState(false);
  useRunSounds(list, r, playing);
  const facts = `${piecesWord(list.length)} · ${seconds(r.time)}`;
  // The ballot plays other runs below, so the player's own waits in a short row.
  if (daily)
    return (
      <Board accent={ACCENT} fill={false} steady={false} width={360}>
        <div className="m-entered" data-open={open || undefined}>
          <div className="m-field">
            {open ? (
              <SceneView key="film" scene={film} onEnd={() => setPlaying(false)} bare />
            ) : (
              <SceneView key="still" scene={film} calm onPoint={noop} bare />
            )}
          </div>
          <Column gap="tight" align={open ? undefined : 'start'}>
            <Text look="title" align={open ? undefined : 'start'}>
              {course.name}
            </Text>
            <Text look="quiet" align={open ? undefined : 'start'}>
              {facts}
            </Text>
            <ToolButton
              aria-expanded={open}
              onClick={() => {
                setOpen(!open);
                setPlaying(!open && !calm());
              }}
            >
              {open ? 'Hide my run' : 'Watch my run'}
            </ToolButton>
          </Column>
        </div>
      </Board>
    );
  return (
    <Board accent={ACCENT} fill={false} width={360}>
      <div className="m-done">
        <div className="m-field">
          <SceneView scene={film} onEnd={() => setPlaying(false)} bare />
        </div>
        <Text look="quiet">
          {shown < 0 ? course.name : `Another way, ${shown + 1} of ${others.length}`} · {facts}
        </Text>
        {others.length > 0 && (
          <ToolButton
            onClick={() => {
              setShown(shown + 1 < others.length ? shown + 1 : -1);
              setPlaying(!calm());
            }}
          >
            {shown + 1 < others.length ? 'See another way' : 'Back to mine'}
          </ToolButton>
        )}
      </div>
    </Board>
  );
}

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const send = useSend();
  const id = JSON.stringify(state.course);
  const course = useMemo(() => state.course, [id]);
  if (state.built)
    return <Done course={course} built={state.built} others={state.others} daily={state.at < 0} />;
  if (!myTurn)
    return (
      <Board accent={ACCENT} fill={false} width={360}>
        <div className="m-done">
          <div className="m-field">
            <SceneView scene={replay(course, NONE, run(course, NONE))} calm bare />
          </div>
        </div>
      </Board>
    );
  return <Build course={course} daily={!!daily} enter={(p) => send(() => move('enter', p))} />;
}
