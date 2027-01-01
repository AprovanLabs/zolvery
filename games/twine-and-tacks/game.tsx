import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  type Drawing,
  dayNumber,
  decodeDrawing,
  defineGame,
  Heading,
  isDrawing,
  refuse,
  type Scene,
  type SceneShape,
  SceneView,
  SketchPad,
  Text,
  ToolButton,
  useDraft,
  useRoom,
  useSend,
  useSketchPad,
  type ViewProps,
} from 'zolvery';
import {
  ACCENT,
  COUNT,
  caught,
  type Day,
  entryOf,
  LIMITS,
  lengthOf,
  packLine,
  problem,
  REACH,
  readDay,
  SIDE,
  sceneOf,
  scribble,
  type Tack,
  TWINE,
  tackShapes,
  throughPins,
} from './twine';
import './style.css';

interface State extends Day {
  line: Drawing | null;
  daily: boolean;
}

export const game = defineGame({
  name: 'Twine and Tacks',
  description: "Draw today's subject in one line through three tacks, then pick your favorites.",
  daily: { attempts: 1, distinct: 72 },
  data: ({ daily, day, keys, random }) =>
    daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
  setup: ({ content, daily }): State => ({ ...readDay(content), line: null, daily }),
  moves: {
    submit(s, line: Drawing) {
      const why = problem(line, s.tacks);
      if (why) refuse(why);
      if (s.examples.includes(line)) refuse("That's one of today's examples");
      s.line = line;
    },
  },
  // Examples stay hidden until the player has drawn, and only practice shows them here.
  view: (s) => ({
    subject: s.subject,
    tacks: s.tacks,
    line: s.line,
    examples: s.line && !s.daily ? s.examples : [],
  }),
  end: (s) =>
    s.line
      ? { winners: [0], label: s.daily ? 'Drawing submitted' : 'Practice drawing finished' }
      : null,
  bot: (v, { random }) => (v.line ? null : ['submit', scribble(v.tacks, random)]),
  boards: {
    today: {
      title: "Today's drawings",
      period: 'day',
      when: (_, f) => f.daily,
      prompt: ({ content }) => readDay(content).subject,
      entry: (s) => s.line && entryOf(s.line, s),
      examples: ({ content }) => {
        const day = readDay(content);
        return day.examples.map((e) => entryOf(e, day));
      },
      votes: { style: 'pick', ask: 'Which drawing do you like better?' },
    },
  },
});

/** Shorter than this is a stray tap. */
const TAP = 24;
const STEP = 10;
const MOST_PINS = 60;
const ARROWS: Record<string, Tack> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const KEYS_LABEL =
  'Drawing board. Arrow keys move, Space pins the twine, T jumps to the next tack, and Backspace removes the last pin.';

interface Work {
  line: Drawing;
  pins: Tack[];
}
const BLANK: Work = { line: '', pins: [] };

const fromPins = (pins: Tack[]): Work => ({
  pins,
  line: pins.length > 1 ? packLine(throughPins(pins)) : '',
});

/** Reads the points of the stroke the pad is drawing. */
function livePoints(d: string): number[] {
  const out: number[] = [];
  for (const m of d.matchAll(/([MQL])([\d. -]+)/g)) {
    const v = m[2].trim().split(' ').map(Number);
    out.push(v[0], v[1]);
  }
  return out;
}

/** Tacks the stroke under way has caught, a little inside the reach since the pad smooths the line. */
function caughtLive(p: number[], tacks: Tack[]): boolean[] {
  const near = (REACH - 1.5) ** 2;
  return tacks.map(([x, y]) => {
    for (let i = 0; i + 1 < p.length; i += 2) {
      const ax = p[i];
      const ay = p[i + 1];
      const dx = (p[i + 2] ?? ax) - ax;
      const dy = (p[i + 3] ?? ay) - ay;
      const len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
      const ex = ax + dx * t - x;
      const ey = ay + dy * t - y;
      if (ex * ex + ey * ey <= near) return true;
    }
    return false;
  });
}

function marksFor(
  tacks: Tack[],
  hit: boolean[],
  line: Drawing,
  look: 'open' | 'missed' | 'done',
): Scene {
  const missed = look === 'missed';
  const shapes: SceneShape[] = [];
  tacks.forEach(([x, y], i) => {
    if (!hit[i])
      shapes.push({
        circle: [x, y, REACH + 3],
        fill: 'tint',
        line: missed ? 'ink' : 'deep',
        width: missed ? 2.5 : 1.5,
      });
  });
  if (line) shapes.push({ drawing: line, width: TWINE, line: missed ? 'muted' : 'ink' });
  tacks.forEach(([x, y], i) => {
    // A finished drawing shows its tacks as voters will see them.
    if (hit[i] && look !== 'done')
      shapes.push(
        { circle: [x, y, 11], fill: 'accent', line: 'ink', width: 3 },
        { path: [x - 5, y + 0.5, x - 1.5, y + 4, x + 5, y - 3.5], line: 'ink', width: 3 },
      );
    else shapes.push(...tackShapes([x, y]));
  });
  return { width: SIDE, height: SIDE, accent: ACCENT, shapes };
}

const left = (n: number) => (n === 1 ? 'One tack to go.' : `${n} tacks to go.`);

type Props = ViewProps<typeof game>;

function Draw({ state, move, myTurn, daily }: Props) {
  const { subject, tacks } = state;
  const room = useRoom();
  const [saved, save] = useDraft<Work>(BLANK, `${subject}:${tacks.join()}`.slice(0, 100), 'twine');
  const work =
    saved && Array.isArray(saved.pins) && (saved.line === '' || isDrawing(saved.line, LIMITS))
      ? saved
      : BLANK;
  const [past, setPast] = useState<Work[]>([]);
  const [live, setLive] = useState<boolean[] | null>(null);
  const [cursor, setCursor] = useState<Tack | null>(null);
  const [nudge, setNudge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const send = useSend((o) => {
    if (o.ok) return;
    setBusy(false);
    setError(o.reason);
  });

  const change = (next: Work) => {
    setPast((p) => [...p.slice(-30), work]);
    save(next);
    setNudge(false);
    setError(null);
  };
  const undo = () => {
    if (busy) return;
    setNudge(false);
    setError(null);
    if (work.pins.length > 1) return save(fromPins(work.pins.slice(0, -1)));
    save(past[past.length - 1] ?? BLANK);
    setPast(past.slice(0, -1));
  };

  // The pad takes one stroke at a time and hands it over.
  const pad = useSketchPad({
    ...LIMITS,
    onChange: (d) => {
      const stroke = decodeDrawing(d).strokes[0];
      pad.reset();
      setLive(null);
      if (stroke && lengthOf(stroke.points) >= TAP) change({ line: d, pins: [] });
    },
  });

  useEffect(() => {
    const svg = box.current?.querySelector('svg');
    if (!svg) return;
    let seen = '';
    const watch = new MutationObserver(() => {
      const paths = svg.querySelectorAll(':scope > path');
      const d = paths[paths.length - 1]?.getAttribute('d') ?? '';
      const hit = d ? caughtLive(livePoints(d), tacks) : null;
      const now = hit ? hit.join() : '';
      if (now === seen) return;
      seen = now;
      setLive(hit);
    });
    watch.observe(svg, { subtree: true, attributes: true, attributeFilter: ['d'] });
    return () => watch.disconnect();
  }, [tacks.join()]);

  const why = useMemo(() => (work.line ? problem(work.line, tacks) : 'empty'), [work.line]);
  const done = useMemo(
    () => (work.line ? caught(work.line, tacks) : tacks.map(() => false)),
    [work.line],
  );
  const pinning = work.pins.length > 0;
  const hit = live ?? done;
  const count = hit.filter(Boolean).length;
  const missed = !!work.line && !!why && !live && !pinning;
  const marks = marksFor(
    tacks,
    hit,
    live ? '' : work.line,
    missed ? 'missed' : !why && !live ? 'done' : 'open',
  );

  const press = (e: PointerEvent) => {
    if (e.button !== 0 || live) return;
    setCursor(null);
    // A finished line is kept until the player clears it.
    if (busy || (!why && !pinning)) {
      e.stopPropagation();
      if (!busy) setNudge(true);
    }
  };

  const submit = () => {
    if (why || busy) return;
    setBusy(true);
    send(() => move('submit', work.line));
  };

  const key = (e: KeyboardEvent) => {
    if (!myTurn || busy) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const here: Tack = cursor ?? work.pins[work.pins.length - 1] ?? [SIDE / 2, SIDE / 2];
    const dir = ARROWS[e.key];
    const k = e.key.toLowerCase();
    const take = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (dir) {
      take();
      const n = e.shiftKey ? STEP * 3 : STEP;
      const to = (v: number) => Math.max(0, Math.min(SIDE, v));
      setCursor([to(here[0] + dir[0] * n), to(here[1] + dir[1] * n)]);
    } else if (k === 't') {
      take();
      const open = tacks.filter((_, i) => !done[i]);
      const list = open.length ? open : tacks;
      const at = list.findIndex((t) => t[0] === here[0] && t[1] === here[1]);
      setCursor(list[(at + 1) % list.length]);
    } else if (k === ' ' || k === 'enter') {
      take();
      setCursor(here);
      if (e.repeat || work.pins.length >= MOST_PINS) return;
      const last = work.pins[work.pins.length - 1];
      if (last && last[0] === here[0] && last[1] === here[1]) return;
      // A pin near a tack lands on it.
      const on = tacks.find((t) => Math.hypot(t[0] - here[0], t[1] - here[1]) <= REACH) ?? here;
      setCursor(on);
      const next = fromPins([...work.pins, on]);
      if (next.line.length > LIMITS.size) return;
      if (pinning) save(next);
      else change(next);
    } else if (k === 'backspace') {
      take();
      undo();
    } else if (k === 'escape') setCursor(null);
  };

  // The pad's own keys draw freehand, so these are heard before they reach it.
  const hear = useRef({ press, key, undo, focus: () => {} });
  hear.current = {
    press,
    key,
    undo,
    focus: () => setCursor(work.pins[work.pins.length - 1] ?? [SIDE / 2, SIDE / 2]),
  };
  useEffect(() => {
    const el = box.current!;
    const svg = el.querySelector('svg')!;
    svg.setAttribute('aria-label', KEYS_LABEL);
    const stop = new AbortController();
    const first = { capture: true, signal: stop.signal };
    el.addEventListener('pointerdown', (e) => hear.current.press(e), first);
    el.addEventListener('keydown', (e) => hear.current.key(e), first);
    el.addEventListener(
      'focusin',
      () => svg.matches(':focus-visible') && hear.current.focus(),
      first,
    );
    el.addEventListener('focusout', () => setCursor(null), first);
    addEventListener(
      'keydown',
      (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        hear.current.undo();
      },
      first,
    );
    return () => stop.abort();
  }, []);

  let status = 'Draw it in one line through all three tacks.';
  if (live)
    status =
      count < COUNT
        ? count
          ? left(COUNT - count)
          : 'Keep going.'
        : "All three caught. Lift when you're done.";
  else if (cursor && !pinning) status = 'Space pins the twine. T jumps to a tack.';
  else if (pinning && why)
    status =
      count < COUNT ? `${left(COUNT - count)} Space pins, T finds a tack.` : 'Add a few more pins.';
  else if (missed) status = `${why}. Draw again to retry.`;
  else if (!why)
    status = nudge
      ? 'Clear the board to draw again.'
      : daily
        ? 'All three caught. You get one entry a day.'
        : 'All three caught.';

  const tail = work.pins[work.pins.length - 1];
  return (
    <Board accent={ACCENT} width={520} className="tt">
      <Heading kicker={daily ? "Today's subject" : 'Practice subject'}>{subject}</Heading>
      <div ref={box} className="tt-pad" data-tacks={count}>
        <SketchPad
          pad={pad}
          marks={marks}
          locked={!myTurn}
          height={Math.max(260, room.height - 180) + 52}
        >
          {cursor && (
            <svg className="tt-cursor" viewBox={`0 0 ${SIDE} ${SIDE}`} aria-hidden="true">
              {tail && <path d={`M${tail[0]} ${tail[1]}L${cursor[0]} ${cursor[1]}`} />}
              <circle cx={cursor[0]} cy={cursor[1]} r={7} />
            </svg>
          )}
        </SketchPad>
      </div>
      <Controls status={status} error={error} tone={!why && !live ? 'good' : undefined}>
        <ToolButton
          tool="undo"
          disabled={busy || !!live || (!past.length && !work.line && !pinning)}
          onClick={undo}
        />
        <ToolButton
          tool="clear"
          disabled={busy || !!live || (!work.line && !pinning)}
          onClick={() => change(BLANK)}
        />
        <Button primary disabled={!!why || busy || !myTurn || !!live} onClick={submit}>
          {daily ? 'Submit' : 'Finish'}
        </Button>
      </Controls>
    </Board>
  );
}

function Done({ state }: { state: Props['state'] }) {
  const [shown, setShown] = useState(-1);
  const { subject, tacks, examples } = state;
  const line = shown < 0 ? state.line! : examples[shown];
  const name = shown < 0 ? 'Your drawing' : `Example ${shown + 1}`;
  return (
    <Board accent={ACCENT} width={480} fill={false} className="tt">
      <Heading kicker={name}>{subject}</Heading>
      <div className="tt-final">
        <SceneView scene={sceneOf(line, tacks, `${name}: ${subject}`)} />
      </div>
      {examples.length > 0 && (
        <div className="tt-more">
          <Text look="label">Examples</Text>
          <div className="tt-row">
            {examples.map((e, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Example ${i + 1}`}
                aria-pressed={shown === i}
                onClick={() => setShown(shown === i ? -1 : i)}
              >
                <SceneView scene={sceneOf(e, tacks, `Example ${i + 1}`)} bare />
              </button>
            ))}
          </div>
        </div>
      )}
    </Board>
  );
}

export default function View(props: Props) {
  return props.state.line ? <Done state={props.state} /> : <Draw {...props} />;
}
