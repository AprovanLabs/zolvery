import { type CSSProperties, type PointerEvent, useMemo, useRef, useState } from 'react';
import {
  Beside,
  Board,
  Button,
  Controls,
  defineGame,
  HintButton,
  type Point,
  playSound,
  Row,
  refuse,
  Tile,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  useSound,
  type ViewProps,
} from 'zolvery';
import { Canvas, HILL_NAMES, Landmark, Mound, NAMES } from './art';
import {
  DISTINCT,
  fileOf,
  MAX,
  plan,
  ROUNDS,
  read,
  type Seen,
  type Shown,
  type State,
  show,
  todays,
  total,
} from './rules';
import { CASUAL, faceFrom, locate, middle } from './solve';
import { ahead, apart, CANVAS, EXACT, HINT, MAP, paint, type Stand, score, shore } from './valley';
import './style.css';

export const game = defineGame({
  name: 'From the Easel',
  description:
    'Study a painting of a valley, then find the spot on the map where the painter stood.',
  settings: {
    level: {
      type: 'choice',
      label: 'Difficulty',
      description: 'Mixed starts easy and ends hard, like the daily game.',
      options: [
        { value: 'mixed', label: 'Mixed' },
        { value: 'easy', label: 'Easy' },
        { value: 'medium', label: 'Medium' },
        { value: 'hard', label: 'Hard' },
      ],
      default: 'mixed',
    },
  },
  daily: { optional: true, attempts: 1, distinct: DISTINCT },
  data: ({ daily, day, settings, keys, random }) =>
    daily
      ? [...new Set(todays(day).map(fileOf))]
      : [...new Set(plan(settings.level))].map((l) =>
          random.pick(keys.filter((k) => k.startsWith(`${l}/`))),
        ),
  setup: (ctx): State => {
    const chosen = read(ctx);
    return {
      rounds: chosen.map((c) => ({ ...c, painting: paint(c.puzzle.valley, c.puzzle.stand) })),
      at: 0,
      hinted: false,
      done: [],
    };
  },
  moves: {
    hint(s) {
      if (s.done.length > s.at) refuse('You already guessed');
      if (s.hinted) refuse('You already have the hint');
      s.hinted = true;
    },
    guess(s, at: Point) {
      if (s.done.length > s.at) refuse('You already guessed');
      if (
        !Array.isArray(at) ||
        at.length !== 2 ||
        !at.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
        at[0] < 0 ||
        at[1] < 0 ||
        at[0] > MAP.w ||
        at[1] > MAP.h
      )
        refuse('Choose a spot on the map');
      const guess: Point = [Math.round(at[0]), Math.round(at[1])];
      const { stand, spots } = s.rounds[s.at].puzzle;
      if (s.hinted && !spots.some(([x, y]) => x === guess[0] && y === guess[1]))
        refuse('Choose one of the marked spots');
      const off = apart(stand, { x: guess[0], y: guess[1] });
      s.done.push({ guess, off: Math.round(off), points: score(off, s.hinted), hinted: s.hinted });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Make your guess first');
      if (s.at >= ROUNDS - 1) refuse('That was the last painting');
      s.at++;
      s.hinted = false;
    },
  },
  view: (s): Seen => ({
    at: s.at,
    now: show(s.rounds[s.at], s.hinted, s.done[s.at]),
    past: s.done.map((d, i) => show(s.rounds[i], d.hinted, d)),
  }),
  end: (s) =>
    s.done.length >= ROUNDS
      ? {
          winners: [0],
          label: `${total(s.done)} of ${MAX} (${s.done.map((d) => d.points).join(' · ')})`,
        }
      : null,
  bot(v, { random, strength }) {
    if (v.now.done) return ['next'];
    const blur = strength === 'hard' ? 10 : strength === 'medium' ? 40 : 90;
    const p = v.now.painting;
    const seen = {
      ...p,
      marks: p.marks.map((m) => ({ ...m, x: m.x + (random.next() - 0.5) * blur })),
    };
    const f = locate(v.now.valley, seen, CASUAL, 40, v.now.facing ?? undefined);
    const clamp = (n: number, most: number) => Math.max(0, Math.min(most, Math.round(n)));
    if (v.now.spots) return ['guess', v.now.spots[0]];
    const at: Point = [clamp(f.x, MAP.w), clamp(f.y, MAP.h)];
    return ['guess', at];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.done),
    },
  },
});

const ARROWS: Record<string, Point> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const clamp = (n: number, most: number) => Math.max(8, Math.min(most - 8, Math.round(n)));
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

function verdict(d: NonNullable<Shown['done']>) {
  const got = `+${pts(d.points)}`;
  if (d.off <= EXACT) return `Right on the spot! ${got}`;
  const far = `${d.off} paces off. ${got}`;
  if (d.off <= 40) return `So close! ${far}`;
  if (d.off <= 80) return `Not bad. ${far}`;
  return far;
}

function where(x: number, y: number) {
  const col = x < MAP.w / 3 ? 'left' : x > (MAP.w * 2) / 3 ? 'right' : '';
  const row = y < MAP.h / 3 ? 'top' : y > (MAP.h * 2) / 3 ? 'bottom' : '';
  return [row, col].filter(Boolean).join(' ') || 'middle';
}

/** The wedge of land a painter takes in. */
function Cone({ at, tone }: { at: Stand; tone: string }) {
  const a = ahead(at, 520, -CANVAS.half);
  const b = ahead(at, 520, CANVAS.half);
  return (
    <path
      className="e-wedge"
      data-tone={tone}
      d={`M${at.x} ${at.y}L${a[0]} ${a[1]}L${b[0]} ${b[1]}z`}
    />
  );
}

/** The way a painter faced. */
function Arrow({ at }: { at: Stand }) {
  const [x, y] = ahead(at, 40);
  const tip = { x, y, facing: at.facing };
  const l = ahead(tip, 11, 140);
  const r = ahead(tip, 11, -140);
  const d = `M${at.x} ${at.y}L${x} ${y}M${l[0]} ${l[1]}L${x} ${y}L${r[0]} ${r[1]}`;
  return (
    <g className="e-arrow">
      <path d={d} />
      <path d={d} />
    </g>
  );
}

function Pin({ at, tone }: { at: Point; tone: string }) {
  return (
    <g className="e-pin" data-tone={tone} transform={`translate(${at[0]} ${at[1]})`}>
      <g className="e-pop">
        <circle r="9" />
        <circle className="e-dot" r="3" />
      </g>
    </g>
  );
}

function ValleyMap({
  shown,
  guess,
  onGuess,
}: {
  shown: Shown;
  guess: Point | null;
  onGuess?: (p: Point) => void;
}) {
  const { valley: v, done, spots, facing } = shown;
  const held = useRef(false);
  const lake = useMemo(
    () =>
      `M${shore(v.lake)
        .map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        .join('L')}z`,
    [v.lake],
  );
  const c = middle(v);
  const ripple = `M${c.x - 14} ${c.y - 3}h16M${c.x - 2} ${c.y + 6}h12`;
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (!onGuess) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * MAP.w;
    const y = ((e.clientY - box.top) / box.height) * MAP.h;
    if (!spots) return onGuess([clamp(x, MAP.w), clamp(y, MAP.h)]);
    let best: Point | null = null;
    let low = 40;
    for (const s of spots) {
      const d = Math.hypot(s[0] - x, s[1] - y);
      if (d < low) {
        low = d;
        best = s;
      }
    }
    if (best) onGuess(best);
  };
  const look: Stand | null = done
    ? done.stand
    : guess && facing !== null
      ? { x: guess[0], y: guess[1], facing }
      : null;
  const things = [
    ...v.hills.map((h, i) => ({
      y: h.y,
      el: (
        <Mound
          key={`h${i}`}
          kind={h.shape}
          x={h.x}
          y={h.y + h.r * 0.35}
          wide={h.r * 2}
          tall={h.tall * 0.7}
          base={h.r * 0.4}
        />
      ),
    })),
    ...v.marks.map((m, i) => ({
      y: m.y,
      el: (
        <Landmark key={`m${i}`} at={`${m.x},${m.y}`} kind={m.kind} x={m.x} y={m.y + 15} tall={34} />
      ),
    })),
  ].sort((a, b) => a.y - b.y);
  const about = [
    ...v.marks.map((m) => `${NAMES[m.kind]} at ${where(m.x, m.y)}`),
    ...v.hills.map((h) => `${HILL_NAMES[h.shape]} at ${where(h.x, h.y)}`),
  ].join(', ');
  const label = done
    ? `Map of the valley. The painter stood at the ${where(done.stand.x, done.stand.y)}, ${done.off} paces from your guess.`
    : `Map of the valley: ${about}. ${
        guess ? `Your guess is at the ${where(guess[0], guess[1])}. ` : ''
      }Use the arrow keys to move your guess and Enter to confirm.`;

  return (
    <svg
      className="e-map"
      viewBox={`0 0 ${MAP.w} ${MAP.h}`}
      role={onGuess ? 'application' : 'img'}
      tabIndex={onGuess ? 0 : undefined}
      aria-label={label}
      data-live={onGuess ? true : undefined}
      onPointerDown={(e) => {
        if (!onGuess) return;
        held.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
        playSound('place', { force: 0.5 });
      }}
      onPointerMove={(e) => held.current && pick(e)}
      onPointerUp={() => {
        held.current = false;
      }}
      onPointerCancel={() => {
        held.current = false;
      }}
    >
      <rect className="e-ground" width={MAP.w} height={MAP.h} />
      {look && <Cone at={look} tone={done ? 'good' : 'hold'} />}
      <path className="e-lake" d={lake} />
      <path className="e-ripple" d={ripple} />
      {things.map((t) => t.el)}
      {look && <Arrow at={look} />}
      {spots?.map((s, i) => {
        const on = guess?.[0] === s[0] && guess?.[1] === s[1];
        return (
          <g
            key={i}
            className="e-spot"
            data-on={on || undefined}
            transform={`translate(${s[0]} ${s[1]})`}
          >
            <g className="e-pop">
              <circle r="13" />
              <text dy="5">{'ABCDEFGH'[i]}</text>
            </g>
          </g>
        );
      })}
      {!done && !spots && guess && <Pin at={guess} tone="hold" />}
      {done && (
        <g className="e-reveal">
          <circle className="e-ring" cx={done.stand.x} cy={done.stand.y} r={EXACT} />
          {done.off > EXACT && (
            <>
              <path
                className="e-link"
                d={`M${done.guess[0]} ${done.guess[1]}L${done.stand.x} ${done.stand.y}`}
              />
              <Pin at={done.guess} tone="hold" />
            </>
          )}
          <Pin at={[done.stand.x, done.stand.y]} tone="good" />
        </g>
      )}
    </svg>
  );
}

/** A small arrow for the way the painter faced. */
function Compass({ facing }: { facing: number }) {
  return (
    <span className="e-compass" role="img" aria-label="The painter faced up the map">
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <path transform={`rotate(${facing})`} d="M-8 0h15M1-6l6 6-6 6" />
      </svg>
      Facing
    </span>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const room = useRoom();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [guess, setGuess] = useDraft<Point | null>(null);
  const [mine, setMine] = useDraft(false, `${s.at}:${back}`);
  const index = result && back !== null ? back : s.at;
  const shown = result ? (s.past[index] ?? s.now) : s.now;
  const done = shown.done;
  const choosing = live && !done;
  const latest = useRef(guess);
  latest.current = guess;

  const set = (p: Point) => {
    latest.current = p;
    setGuess(p);
  };
  const confirm = () => choosing && guess && send(() => move('guess', guess));
  const next = () => send(() => move('next'));
  const canCompare = !!done && done.off > EXACT;
  const other = useMemo(() => {
    if (!mine || !done) return null;
    const [x, y] = done.guess;
    return paint(
      shown.valley,
      shown.guided
        ? { x, y, facing: done.stand.facing }
        : faceFrom(shown.valley, shown.painting, x, y),
    );
  }, [mine, done, shown]);

  useKeepFocus(live && seq);
  useSound(s.past.length, (was, now) => now > was && 'reveal');
  useKeys(
    live
      ? (k, e) => {
          if (k === 'Enter') {
            if (!choosing) next();
            else if (guess) confirm();
            else return;
            return true;
          }
          if (!choosing) return;
          const now = latest.current;
          if (shown.spots) {
            const order = [...shown.spots].sort((a, b) => a[0] - b[0]);
            const letter = 'abcde'.indexOf(k.toLowerCase());
            if (k.length === 1 && letter >= 0 && shown.spots[letter]) {
              set(shown.spots[letter]);
              return true;
            }
            const by = ARROWS[k];
            if (!by) return;
            const i = now ? order.findIndex((o) => o[0] === now[0] && o[1] === now[1]) : -1;
            const step = by[0] || by[1];
            set(order[i < 0 ? 0 : (i + step + order.length) % order.length]);
            return true;
          }
          const by = ARROWS[k];
          if (!by) return;
          const step = e.shiftKey ? 30 : 8;
          const from = now ?? [MAP.w / 2, MAP.h / 2];
          set(
            now
              ? [clamp(from[0] + by[0] * step, MAP.w), clamp(from[1] + by[1] * step, MAP.h)]
              : [from[0], from[1]],
          );
          return true;
        }
      : undefined,
  );

  const status = done
    ? verdict(done)
    : !live
      ? 'Where did the painter stand?'
      : shown.spots
        ? 'The painter stood on one of these spots.'
        : guess
          ? 'Drag to adjust, then confirm.'
          : shown.facing !== null
            ? 'The painter faced this way. Tap their spot.'
            : 'Tap the map where the painter stood.';

  // Stacked, both pictures share the height left between the header and the controls.
  const ratio = CANVAS.h / CANVAS.w + MAP.h / MAP.w;
  const fit = Math.max(280, Math.min(600, (room.height - 185) / ratio));
  const earned = total(s.past.map((p) => p.done!));

  return (
    <Board
      accent="sky"
      width={1120}
      fill={false}
      className="easel"
      style={{ '--e-fit': `${Math.round(fit)}px` } as CSSProperties}
    >
      <Beside
        width={480}
        side={
          <>
            <div className="e-frame e-mapframe">
              <ValleyMap
                key={index}
                shown={shown}
                guess={guess}
                onGuess={choosing ? set : undefined}
              />
            </div>
            <Controls
              status={status}
              tone={done && done.off <= 40 ? 'good' : done && done.points === 0 ? 'bad' : undefined}
            >
              {choosing && !shown.spots && (
                <HintButton onClick={() => send(() => move('hint'))}>{`Hint −${HINT}`}</HintButton>
              )}
              {choosing && (
                <Button primary disabled={!guess} onClick={confirm}>
                  Confirm spot
                </Button>
              )}
              {live && canCompare && (
                <ToolButton tool="reveal" aria-pressed={mine} onClick={() => setMine(!mine)}>
                  Your view
                </ToolButton>
              )}
              {live && done && (
                <Button primary onClick={next}>
                  Next painting
                </Button>
              )}
            </Controls>
            {result && (
              <Row columns={ROUNDS} className="e-back">
                {s.past.map((p, k) => (
                  <Tile
                    key={k}
                    caption={`Painting ${k + 1}`}
                    label={`Painting ${k + 1}, ${pts(p.done!.points)}`}
                    selected={k === index}
                    tone={k === index ? 'accent' : undefined}
                    onClick={() => setBack(k)}
                  >
                    {p.done!.points}
                  </Tile>
                ))}
              </Row>
            )}
          </>
        }
      >
        <div className="e-head">
          <span>
            Painting <b>{index + 1}</b> of {ROUNDS}
          </span>
          {!done && shown.facing !== null && <Compass facing={shown.facing} />}
          <span>
            <b key={earned} className="z-bump">
              {earned}
            </b>{' '}
            {result ? `of ${MAX}` : earned === 1 ? 'point' : 'points'}
          </span>
        </div>
        <div className="e-frame e-easel">
          <div key={`${index}${other ? 'm' : ''}`} className="e-fade">
            <Canvas painting={other ?? shown.painting} />
          </div>
          {other && <span className="e-tag">From your spot</span>}
        </div>
      </Beside>
    </Board>
  );
}
