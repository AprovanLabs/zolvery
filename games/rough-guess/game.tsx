import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  Row,
  refuse,
  Stat,
  Stats,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  brief,
  holds,
  isAmount,
  points,
  type Question,
  ROUNDS,
  readAmount,
  readQuestions,
  show,
  worth,
} from './numbers';
import './style.css';

// `pnpm puzzles rough-guess` writes one set of questions per file in data/days.

interface Done {
  low: number;
  high: number;
  points: number;
}
interface State {
  questions: Question[];
  at: number;
  done: Done[];
}
interface Seen {
  at: number;
  ask: string;
  unit: string;
  topic: string;
  done: (Done & Question)[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);

export const game = defineGame({
  name: 'Rough Guess',
  description:
    'Estimate surprising numbers with a low and a high guess. Narrower ranges score more.',
  daily: { optional: true, attempts: 1, distinct: 95 },
  data: ({ today, daily, day, keys, random }) =>
    today ?? (daily ? keys[dayNumber(day) % keys.length] : random.pick(keys)),
  setup: ({ content }): State => ({ questions: readQuestions(content), at: 0, done: [] }),
  moves: {
    guess(s, range: number[]) {
      if (s.done.length > s.at) refuse('This round is over');
      if (!Array.isArray(range) || range.length !== 2 || !range.every(isAmount))
        refuse('Give a low and a high number above zero');
      const [low, high] = range[0] < range[1] ? range : [range[1], range[0]];
      if (low === high) refuse('Leave some room between low and high');
      s.done.push({ low, high, points: points(s.questions[s.at].answer, low, high) });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Make a guess first');
      if (s.at >= ROUNDS - 1) refuse('That was the last round');
      s.at++;
    },
  },
  view: (s): Seen => {
    const { ask, unit, topic } = s.questions[s.at];
    return {
      at: s.at,
      ask,
      unit,
      topic,
      done: s.done.map((d, i) => ({ ...s.questions[i], ...d })),
    };
  },
  end: (s) =>
    s.done.length >= ROUNDS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content, random }) {
    if (v.done.length > v.at) return ['next'];
    const mid = readQuestions(content)[v.at].answer * 10 ** (random.next() - 0.5);
    return ['guess', [mid / 2, mid * 2]];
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

const SCALES = ['thousand', 'million', 'billion', 'trillion'];
const EMPTY: [string, string] = ['', ''];

/** Puts a scale word after the number typed, or takes it off when it is already there. */
function rescale(text: string, word: string) {
  const m = /^[\d.,\s]*/.exec(text)![0].trim();
  const had = text.trim().toLowerCase().endsWith(word);
  return had ? m : `${m || '1'} ${word}`;
}

function Scale({ d }: { d: Done & Question }) {
  const lo = Math.log10(Math.min(d.low, d.answer));
  const hi = Math.log10(Math.max(d.high, d.answer));
  const pad = Math.max(0.3, (hi - lo) * 0.25);
  const x = (n: number) => ((Math.log10(n) - lo + pad) / (hi - lo + 2 * pad)) * 100;
  const hit = holds(d.answer, d.low, d.high);
  return (
    <div className="r-scale" aria-hidden="true">
      <i
        className="r-band"
        data-hit={hit || undefined}
        style={{ left: `${x(d.low)}%`, width: `${x(d.high) - x(d.low)}%` }}
      />
      <i className="r-pin" style={{ left: `${x(d.answer)}%` }} />
    </div>
  );
}

function verdict(d: Done & Question) {
  if (holds(d.answer, d.low, d.high)) return `Inside your range! +${d.points}`;
  return `Your range was too ${d.answer < d.low ? 'high' : 'low'}. +${d.points}`;
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [text, setText] = useDraft(EMPTY, s.at, 'range');
  const [side, setSide] = useDraft(0, s.at);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  // With a mouse and keyboard at hand, each round starts ready for typing.
  useEffect(() => {
    if (s.done.length === s.at && matchMedia('(pointer: fine)').matches)
      boxes.current[0]?.focus({ preventScroll: true });
  }, [s.at, s.done.length]);
  const shown = result && back !== null ? back : s.at;
  const done = s.done[shown];
  const q = done ?? s;
  const asking = live && !done;

  const read = text.map(readAmount);
  const bad = read.map((n, i) => {
    const t = text[i].trim().toLowerCase();
    if (!t || isAmount(n)) return false;
    // Half-typed words such as "2 mil" wait for the rest.
    const tail = /[a-z]+$/.exec(t)?.[0];
    return !(tail && i === side && SCALES.some((w) => w.startsWith(tail)));
  });
  const [a, b] = read;
  const both = isAmount(a) && isAmount(b);
  const ready = both && a !== b;
  const [low, high] = both ? (a < b ? [a, b] : [b, a]) : [0, 0];

  const edit = (i: number, v: string) => setText(i ? [text[0], v] : [v, text[1]]);
  const submit = () => {
    if (ready) send(() => move('guess', [low, high]));
  };
  const next = () => send(() => move('next'));
  const onKey = (i: number) => (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.repeat) return;
    e.preventDefault();
    if (ready) submit();
    else if (isAmount(read[i])) boxes.current[1 - i]?.focus();
  };
  useKeepFocus(live && done && seq);
  useKeys(
    live && done
      ? (k) => {
          if (k !== 'Enter') return;
          next();
          return true;
        }
      : undefined,
  );

  let status = '';
  let error: string | null = null;
  if (done) status = verdict(done);
  else if (asking) {
    if (bad.some(Boolean)) error = 'Use a number above zero, like 5000 or 2 million.';
    else if (both && !ready) error = 'Leave some room between low and high.';
    else if (ready) status = `Worth ${worth(low, high)} points if the answer is inside.`;
    else status = 'Catch the answer in your range. Narrower scores more.';
  }

  return (
    <Board accent="sky" width={520} className="rough-guess">
      <Stats>
        <Stat label="Round" value={`${shown + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <Heading kicker={q.topic} className="r-ask">
        {q.ask}
      </Heading>
      {done ? (
        <div key={shown} className="r-reveal z-appear">
          <div className="r-answer">
            <b>{show(done.answer)}</b>
            <span>{done.unit}</span>
          </div>
          <Scale d={done} />
          <p className="r-yours">
            Your range: {show(done.low)} to {show(done.high)}
          </p>
          <div className="r-work">
            <ol>
              {done.steps.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
            <small>Source: {done.source}</small>
          </div>
        </div>
      ) : (
        <div key={`a${shown}`} className="r-entry">
          <div className="r-bounds">
            {['At least', 'At most'].map((label, i) => {
              const n = read[i];
              return (
                <label key={label} className="r-bound" data-bad={bad[i] || undefined}>
                  <span>{label}</span>
                  <input
                    ref={(el) => {
                      boxes.current[i] = el;
                    }}
                    value={text[i]}
                    data-long={text[i].length > 9 || undefined}
                    inputMode="decimal"
                    enterKeyHint={i ? 'done' : 'next'}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={32}
                    disabled={!asking}
                    placeholder={i ? 'High' : 'Low'}
                    aria-label={label}
                    aria-invalid={bad[i] || undefined}
                    onFocus={() => setSide(i)}
                    onChange={(e) => edit(i, e.target.value)}
                    onKeyDown={onKey(i)}
                  />
                  <small>{isAmount(n) && n >= 10000 ? brief(n) : q.unit}</small>
                </label>
              );
            })}
          </div>
          {asking && (
            <fieldset
              className="r-scales"
              aria-label={`Scale for ${side ? 'at most' : 'at least'}`}
            >
              {SCALES.map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={text[side].trim().toLowerCase().endsWith(w)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => edit(side, rescale(text[side], w))}
                >
                  {w}
                </button>
              ))}
            </fieldset>
          )}
        </div>
      )}
      <Controls
        status={status}
        error={error}
        tone={done ? (holds(done.answer, done.low, done.high) ? 'good' : 'bad') : undefined}
      >
        {asking && (
          <Button primary disabled={!ready} onClick={submit}>
            Lock in range
          </Button>
        )}
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {result && s.done.length > 1 && (
        <Row columns={s.done.length} className="r-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={`Round ${k + 1}`}
              label={`Round ${k + 1}, ${d.points} points`}
              selected={k === shown}
              tone={k === shown ? 'accent' : undefined}
              onClick={() => setBack(k)}
            >
              {d.points}
            </Tile>
          ))}
        </Row>
      )}
    </Board>
  );
}
