import { type KeyboardEvent, useRef, useState } from 'react';
import {
  Board,
  Button,
  Choice,
  Controls,
  defineGame,
  Heading,
  readText,
  refuse,
  Text,
  ToolButton,
  useDraft,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  advice,
  countWords,
  hunch,
  LIMITS,
  LONGEST,
  MOST_WORDS,
  nudge,
  numberIn,
  type Pair,
  pairProblem,
  SIDES,
  type Side,
  samePair,
  splitWhole,
  TIPS,
  tidy,
  withCatch,
} from './pair';
import { readTheme, type Theme, themeAt, themeCount, themeFor } from './themes';
import './style.css';

interface State extends Theme {
  pair: Pair | null;
  daily: boolean;
}

const SPARE: Pair[] = [
  ['Have a rewind button for conversations', 'Have a mute button for background noise'],
  ['Always know the time without a clock', 'Always know which way is north'],
];

const entry = (choices: Pair) => ({ choices });

export const game = defineGame({
  name: 'Evenly Torn',
  description: 'Write a would-you-rather question that splits the crowd right down the middle.',
  daily: { attempts: 1, distinct: themeCount, content: ({ day }) => themeFor(day) },
  setup: ({ content, daily, day, random, personal }): State => {
    const today = daily ? readTheme(content, day) : themeAt(random.int(0, themeCount - 1));
    // Each writer is offered the opening halves in an order of their own.
    return { ...today, starters: personal.shuffle(today.starters), pair: null, daily };
  },
  moves: {
    submit(s, raw: string[]) {
      const p = pairProblem(raw);
      if (p) refuse(p.why);
      const pair = raw.map((t) => readText(tidy(t), LIMITS)) as Pair;
      if (s.examples.some((e) => samePair(e, pair)))
        refuse("That's one of our examples. Write your own");
      s.pair = pair;
    },
  },
  // Examples wait until the writer is done, and only practice shows them here.
  view: (s) => ({
    theme: s.theme,
    starters: s.starters,
    pair: s.pair,
    examples: s.pair && !s.daily ? s.examples.slice(0, 3) : [],
  }),
  end: (s) =>
    s.pair
      ? { winners: [0], label: s.daily ? 'Question submitted' : 'Practice question finished' }
      : null,
  bot: (v, { content, day, random }) => {
    if (v.pair) return null;
    const taken = readTheme(content, day).examples;
    const free = SPARE.filter((p) => !taken.some((e) => samePair(e, p)));
    const n = random.int(2, 99);
    return ['submit', free[0] ?? [`Count ${n} clouds`, `Count ${n + 1} waves`]];
  },
  boards: {
    today: {
      title: "Today's closest splits",
      period: 'day',
      when: (_, f) => f.daily,
      entry: (s) => s.pair && entry(s.pair),
      examples: ({ content, day }) => readTheme(content, day).examples.map(entry),
      votes: { style: 'split', ask: 'Would you rather…', perPlayer: 10, showcase: 10 },
    },
  },
});

type Lean = Side | 'even';
interface Draft {
  pair: Pair;
  lean: Lean | null;
  /** How many starters have been dealt. */
  dealt: number;
}
const EMPTY: Draft = { pair: ['', ''], lean: null, dealt: 0 };
const BOTH = [0, 1] as const;
const flip = (s: Side): Side => (s === 0 ? 1 : 0);

const Mark = ({ side }: { side: Side }) => (
  <span className="et-mark" data-side={side} aria-hidden="true">
    {SIDES[side]}
  </span>
);

function Person({ side }: { side: Side }) {
  return (
    <svg className="et-person" data-side={side} viewBox="0 0 20 28" aria-hidden="true">
      <path d="M3 26v-6a7 7 0 0 1 14 0v6z" />
      <circle cx="10" cy="7.5" r="5" />
    </svg>
  );
}

/**
 * Ten people split between the sides. A leaning crowd is only ever a guess,
 * so it is sketched in and carries no numbers that could pass for votes.
 */
function Crowd({ tilt, tag }: { tilt: Side | null; tag: string }) {
  const left = tilt === 0 ? 8 : tilt === 1 ? 2 : 5;
  const group = (side: Side, n: number) => (
    <span className="et-group">
      {Array.from({ length: n }, (_, i) => (
        <Person key={i} side={side} />
      ))}
    </span>
  );
  const share = (s: Side) => (tilt === null ? '50%' : tilt === s ? 'More' : 'Fewer');
  const label =
    tilt === null ? `${tag}: 50% pick A, 50% pick B` : `${tag}: more might pick ${SIDES[tilt]}`;
  return (
    <div className="et-guess" data-guess={tilt !== null || undefined}>
      <span className="et-tag" aria-hidden="true">
        {tag}
      </span>
      <div className="et-crowd" role="img" aria-label={label}>
        <b key={`a${share(0)}`} className="et-share z-bump">
          {share(0)}
        </b>
        <span className="et-people">
          {group(0, left)}
          <i className="et-cut" />
          {group(1, 10 - left)}
        </span>
        <b key={`b${share(1)}`} className="et-share z-bump">
          {share(1)}
        </b>
      </div>
    </div>
  );
}

const JAG = [3, 10, 5, 12, 4, 9, 2, 11, 6, 13, 4, 10, 3, 8, 5, 12];
const GAP = 7;
/** The ragged gap where the sheet tore in two. */
function Tear({ teeth }: { teeth: number }) {
  const edge = (dx: number) =>
    Array.from({ length: teeth + 1 }, (_, i) => `${JAG[i % JAG.length] + dx},${i * 10}`);
  const [l, r] = [edge(0), edge(GAP)];
  return (
    <svg
      className="et-tear"
      viewBox={`0 0 ${15 + GAP} ${teeth * 10}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon points={[...l, ...r.slice().reverse()].join(' ')} />
      <polyline points={l.join(' ')} vectorEffect="non-scaling-stroke" />
      <polyline points={r.join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Shown({ pair }: { pair: Pair }) {
  return (
    <div className="et-sheet" data-done>
      {BOTH.map((s) => (
        <div key={s} className="et-half" data-side={s}>
          <Mark side={s} />
          <p>{pair[s]}</p>
        </div>
      ))}
      <Tear teeth={8} />
      <span className="et-or">or</span>
    </div>
  );
}

type Props = ViewProps<typeof game>;

function Done({ state }: Props) {
  const [peek, setPeek] = useState(false);
  return (
    <Board width={540} accent="clay" className="et">
      <div className="et-stack z-rise">
        <Text look="label">Your question: would you rather…</Text>
        <Shown pair={state.pair!} />
      </div>
      {state.examples.length > 0 && (
        <div className="et-stack et-examples">
          <Button aria-expanded={peek} onClick={() => setPeek(!peek)}>
            {peek ? 'Hide examples' : 'See examples'}
          </Button>
          {peek && state.examples.map((e) => <Shown key={e[0]} pair={e} />)}
        </div>
      )}
    </Board>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** How much room a choice has left, once it runs low. */
function roomLeft(raw: string, clean: string) {
  const room = LONGEST - raw.length;
  const spare = MOST_WORDS - countWords(clean);
  if (spare < 0) return `${plural(-spare, 'word')} over`;
  if (spare <= 3 && spare * 5 < room) return `${plural(spare, 'word')} left`;
  return room <= 20 ? `${Math.max(0, room)} left` : '';
}

function Composer({ state, move, myTurn, daily, day }: Props) {
  const [draft, setDraft] = useDraft<Draft>(EMPTY, `${day}:${state.theme}`, 'pair');
  const [undo, setUndo] = useState<Draft | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState<{ at: number; on: boolean }>({ at: -1, on: false });
  const boxes = useRef<(HTMLTextAreaElement | null)[]>([]);
  const foot = useRef<HTMLDivElement>(null);
  const send = useSend((o) => {
    if (o.ok) return;
    setBusy(false);
    setRefused(o.reason);
  });

  const { pair, lean, dealt } = draft;
  const clean = pair.map(tidy) as Pair;
  const problem = pairProblem(pair);
  const ready = !problem;
  const catching = !!problem?.empty && !!clean[0] && !!clean[1];
  const guess = ready ? hunch(...clean) : null;
  const off = !myTurn || busy;

  const focus = (s: Side, text?: string) => {
    const box = boxes.current[s];
    if (!box) return;
    box.focus({ preventScroll: true });
    const end = (text ?? box.value).length;
    requestAnimationFrame(() => box.setSelectionRange(end, end));
  };
  useKeys(
    off
      ? undefined
      : (k) => {
          if (k.length === 1 && k !== ' ') focus(clean[0] && !clean[1] ? 1 : 0);
        },
  );

  const put = (next: Partial<Draft>) => {
    setRefused(null);
    setUndo(null);
    setTip((t) => ({ ...t, on: false }));
    setDraft({ ...draft, ...next });
  };
  // Any change to the words asks for a fresh gut check.
  const write = (s: Side, text: string) => {
    const next: Pair = [...pair];
    next[s] = text.replace(/\s*\n\s*/g, ' ');
    put({ pair: next, lean: null });
  };

  const submit = () => {
    if (!ready || off) return;
    setBusy(true);
    send(() => move('submit', clean));
  };
  const keys = (s: Side) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.metaKey || e.ctrlKey) return submit();
    if (s === 0 || !clean[0]) focus(flip(s));
    else if (ready) foot.current?.querySelector<HTMLElement>('[data-primary]')?.focus();
    else boxes.current[s]?.blur();
  };

  // A starter fills an empty side or replaces another starter, never the writer's own words.
  const { starters } = state;
  const borrowed = BOTH.find((s) => starters.includes(pair[s]));
  const target: Side | undefined =
    starters.length > 0 ? (borrowed ?? BOTH.find((s) => !clean[s])) : undefined;
  const help = () => {
    if (target === undefined) return setTip({ at: (tip.at + 1) % TIPS.length, on: true });
    const next: Pair = [...pair];
    next[target] = starters[dealt % starters.length];
    put({ pair: next, lean: null, dealt: dealt + 1 });
    if (!clean[flip(target)] && matchMedia('(pointer: fine)').matches) focus(flip(target));
  };
  const swap = () =>
    put({ pair: [pair[1], pair[0]], lean: lean === 0 || lean === 1 ? flip(lean) : lean });
  const clear = () => {
    put({ pair: ['', ''], lean: null });
    setUndo(draft);
  };

  const tilt = ready ? (lean ?? guess?.lean ?? null) : null;
  const side = tilt === 'even' ? null : tilt;
  const later = daily ? 'Real votes come later' : 'Practice only';
  const tag =
    side === null
      ? 'Goal: five in ten on each side'
      : `${lean === null ? 'A quick hunch' : 'Just your hunch'}. ${later}`;

  let status: string;
  let tone: 'good' | 'hold' | undefined;
  if (tip.on) status = TIPS[tip.at];
  else if (catching) status = `What's the catch on ${SIDES[problem!.side!]}?`;
  else if (!ready)
    status =
      !clean[0] && !clean[1]
        ? 'Write one tempting choice, then a rival just as good.'
        : `Now a rival that half the crowd would pick over ${SIDES[clean[0] ? 0 : 1]}.`;
  else if (lean !== null) {
    status = advice(lean, clean);
    tone = lean === 'even' ? 'good' : 'hold';
  } else if (guess) {
    status = guess.say;
    tone = 'hold';
  } else
    status = daily
      ? 'Check your gut first. You get one question a day.'
      : 'Check your gut. An easy pick means a lopsided split.';
  const error = refused ?? (problem && !problem.empty ? problem.why : null);

  return (
    <Board width={540} accent="clay" className="et">
      <Heading
        kicker={`${daily ? "Today's theme" : 'Practice theme'}: ${state.theme}`}
        detail="Write a would-you-rather. The closest to an even split wins."
      >
        Split the crowd 50/50
      </Heading>

      <div className="et-stack">
        <h3 className="et-lead">Would you rather…</h3>
        <div className="et-sheet">
          {BOTH.map((s) => {
            const n = numberIn(pair[s]);
            const extra = tilt === s && n === null ? withCatch(pair[s]) : null;
            const bad = !!error && problem?.side === s;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: widens the tap area of the box inside
              // biome-ignore lint/a11y/useKeyWithClickEvents: the box inside takes focus itself
              <div
                key={s}
                className="et-half"
                data-side={s}
                data-bad={bad || undefined}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('button, textarea')) focus(s);
                }}
              >
                <div className="et-top">
                  <Mark side={s} />
                  <span className="et-count" data-over={bad || undefined}>
                    {roomLeft(pair[s], clean[s])}
                  </span>
                </div>
                <div
                  className="et-grow"
                  data-text={`${pair[s]} `}
                  data-long={pair[s].length > 48 || undefined}
                >
                  <textarea
                    ref={(el) => {
                      boxes.current[s] = el;
                    }}
                    aria-label={`Choice ${SIDES[s]}`}
                    aria-invalid={bad || undefined}
                    rows={1}
                    value={pair[s]}
                    maxLength={LONGEST}
                    placeholder={s === 0 ? 'Something tempting…' : 'Something just as good…'}
                    disabled={!myTurn}
                    readOnly={busy}
                    autoComplete="off"
                    enterKeyHint={s === 0 ? 'next' : 'done'}
                    onChange={(e) => write(s, e.target.value)}
                    onKeyDown={keys(s)}
                    onPaste={(e) => {
                      const whole = clean[flip(s)]
                        ? null
                        : splitWhole(e.clipboardData.getData('text'));
                      if (!whole) return;
                      e.preventDefault();
                      put({ pair: whole, lean: null });
                    }}
                  />
                </div>
                <div className="et-tune">
                  {extra ? (
                    <button
                      type="button"
                      className="z-appear"
                      disabled={off}
                      onClick={() => {
                        write(s, extra);
                        focus(s, extra);
                      }}
                    >
                      Add a catch
                    </button>
                  ) : (
                    n !== null && (
                      <span className="et-nudge">
                        <button
                          type="button"
                          aria-label={`Lower ${n} in choice ${SIDES[s]}`}
                          disabled={off || n <= 1}
                          onClick={() => write(s, nudge(pair[s], false))}
                        >
                          −
                        </button>
                        <b aria-hidden="true">{n.toLocaleString('en-US')}</b>
                        <button
                          type="button"
                          aria-label={`Raise ${n} in choice ${SIDES[s]}`}
                          disabled={off || n >= 900_000}
                          onClick={() => write(s, nudge(pair[s], true))}
                        >
                          +
                        </button>
                      </span>
                    )
                  )}
                </div>
              </div>
            );
          })}
          <Tear teeth={14} />
          <button
            type="button"
            className="et-or"
            aria-label="Swap choices"
            title="Swap choices"
            disabled={off || (!clean[0] && !clean[1])}
            onClick={swap}
          >
            or
          </button>
        </div>
      </div>

      <section className="et-meter" aria-label="Balance">
        <Crowd tilt={side} tag={tag} />
        <div className="et-ask">
          <span aria-hidden="true">Which would you pick?</span>
          <Choice<Lean>
            label="Which would you pick?"
            value={lean}
            disabled={off || !ready}
            onChange={(v) => put({ lean: v === lean ? null : v })}
            options={[
              { value: 0, label: 'Pick A' },
              { value: 'even', label: "I'm torn" },
              { value: 1, label: 'Pick B' },
            ]}
          />
        </div>
      </section>

      <div className="et-foot" ref={foot}>
        <Controls status={status} tone={tone} error={error}>
          {undo ? (
            <ToolButton tool="undo" onClick={() => put(undo)} />
          ) : (
            <ToolButton tool="clear" disabled={off || (!pair[0] && !pair[1])} onClick={clear} />
          )}
          <ToolButton tool="hint" disabled={off} onClick={help}>
            {target === undefined ? 'Tip' : borrowed === undefined ? 'Inspire me' : 'Another'}
          </ToolButton>
          <Button primary disabled={!ready || off} onClick={submit}>
            {daily ? 'Submit' : 'Finish'}
          </Button>
        </Controls>
      </div>
    </Board>
  );
}

export default function View(props: Props) {
  if (props.state.pair) return <Done {...props} />;
  if (props.me === null)
    return (
      <Board width={540} accent="clay" className="et">
        <Heading kicker={props.state.theme}>A question is being written</Heading>
      </Board>
    );
  return <Composer {...props} />;
}
