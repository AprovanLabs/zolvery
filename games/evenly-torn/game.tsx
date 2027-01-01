import { useRef, useState } from 'react';
import {
  Board,
  Button,
  Choice,
  defineGame,
  EntryForm,
  Heading,
  readText,
  refuse,
  Text,
  useDraft,
  type ViewProps,
} from 'zolvery';
import {
  advice,
  hunch,
  LIMITS,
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
      title: 'Closest splits',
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
}
const EMPTY: Draft = { pair: ['', ''], lean: null };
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
    <div className="et-sheet">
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
    <Board width={540} accent="clay" steady={false} className="et">
      <div className="et-stack z-rise">
        <Text look="label">{state.theme} · Your question: would you rather…</Text>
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

function Composer({ state, move, myTurn, daily, day }: Props) {
  const id = `${day}:${state.theme}`;
  const [{ pair, lean }, setDraft] = useDraft<Draft>(EMPTY, id, 'pair');
  const root = useRef<HTMLDivElement>(null);

  const clean = pair.map(tidy) as Pair;
  const problem = pairProblem(pair);
  const ready = !problem;
  const catching = !!problem?.unfinished && !!clean[0] && !!clean[1];
  const guess = ready ? hunch(...clean) : null;

  // Swapping keeps the gut check. Any change to the words asks for a fresh one.
  const change = ([a, b]: string[]) => {
    const swapped = a === pair[1] && b === pair[0];
    const kept = lean === 0 || lean === 1 ? flip(lean) : lean;
    setDraft({ pair: [a, b], lean: swapped ? kept : null });
  };
  const addCatch = (s: Side, write: (t: string) => void, text: string) => {
    write(text);
    const box = root.current?.querySelectorAll('textarea')[s];
    if (!box) return;
    box.focus({ preventScroll: true });
    requestAnimationFrame(() => box.setSelectionRange(text.length, text.length));
  };

  const tilt = ready ? (lean ?? guess?.lean ?? null) : null;
  const side = tilt === 'even' ? null : tilt;
  const later = daily ? 'Real votes come later' : 'Practice only';
  const tag =
    side === null
      ? 'Goal: five in ten on each side'
      : `${lean === null ? 'A quick hunch' : 'Just your hunch'}. ${later}`;

  const coach = () => {
    if (catching) return `What's the catch on ${SIDES[problem!.at]}?`;
    if (!ready)
      return !clean[0] && !clean[1]
        ? 'Write one tempting choice, then a rival just as good.'
        : `Now a rival that half the crowd would pick over ${SIDES[clean[0] ? 0 : 1]}.`;
    if (guess && lean === null) return { text: guess.say, tone: 'hold' } as const;
    if (lean !== null)
      return daily
        ? 'You get one question a day, so make it count.'
        : 'Practice as often as you like.';
    return daily
      ? 'Check your gut first. You get one question a day.'
      : 'Check your gut. An easy pick means a lopsided split.';
  };

  const tune = (s: Side, text: string, write: (t: string) => void) => {
    const n = numberIn(text);
    const extra = tilt === s && n === null ? withCatch(text) : null;
    return (
      <div className="et-tune" data-side={s}>
        {extra ? (
          <button type="button" className="z-appear" onClick={() => addCatch(s, write, extra)}>
            Add a catch
          </button>
        ) : (
          n !== null && (
            <span className="et-nudge">
              <button
                type="button"
                aria-label={`Lower ${n} in choice ${SIDES[s]}`}
                disabled={n <= 1}
                onClick={() => write(nudge(text, false))}
              >
                −
              </button>
              <b aria-hidden="true">{n.toLocaleString('en-US')}</b>
              <button
                type="button"
                aria-label={`Raise ${n} in choice ${SIDES[s]}`}
                disabled={n >= 900_000}
                onClick={() => write(nudge(text, true))}
              >
                +
              </button>
            </span>
          )
        )}
      </div>
    );
  };

  return (
    <Board width={540} accent="clay" className="et">
      <Heading
        kicker={`${daily ? "Today's theme" : 'Practice theme'}: ${state.theme}`}
        detail="Write a would-you-rather. The closest to an even split wins."
      >
        Split the crowd 50/50
      </Heading>

      <div className="et-stack" ref={root}>
        <h3 className="et-lead">Would you rather…</h3>
        <EntryForm
          className="et-form"
          id={id}
          value={pair}
          onChange={change}
          limits={LIMITS}
          parts={BOTH.map((s) => ({
            label: `Choice ${SIDES[s]}`,
            placeholder: s === 0 ? 'Something tempting…' : 'Something just as good…',
            extra: (text, write) => tune(s, text, write),
          }))}
          rows={4}
          columns={2}
          swap="or"
          clear
          enter="done"
          starters={state.starters}
          ideas={TIPS}
          paste={(text, at, texts) => (tidy(texts[1 - at]) ? null : splitWhole(text))}
          check={pairProblem}
          advice={coach}
          disabled={!myTurn}
          button={daily ? 'Submit' : 'Finish'}
          onSend={(texts) => move('submit', texts.map(tidy))}
          below={
            <section className="et-meter" aria-label="Balance">
              <Crowd tilt={side} tag={tag} />
              <div className="et-ask">
                {/* Beside the gut check, so an idea showing below can't cover the reply. */}
                <span
                  className="et-reply"
                  aria-live="polite"
                  data-tone={
                    ready && lean !== null ? (lean === 'even' ? 'good' : 'hold') : undefined
                  }
                >
                  {ready && lean !== null ? advice(lean, clean) : 'Which would you pick?'}
                </span>
                <Choice<Lean>
                  label="Which would you pick?"
                  value={lean}
                  disabled={!myTurn || !ready}
                  onChange={(v) => setDraft({ pair, lean: v === lean ? null : v })}
                  options={[
                    { value: 0, label: 'Pick A' },
                    { value: 'even', label: "I'm torn" },
                    { value: 1, label: 'Pick B' },
                  ]}
                />
              </div>
            </section>
          }
        />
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
