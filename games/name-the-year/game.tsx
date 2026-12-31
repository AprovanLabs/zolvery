import { useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  Keypad,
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
  FIRST,
  FULL,
  isYear,
  LAST,
  leeway,
  points,
  type QuizEvent,
  ROUNDS,
  readEvents,
} from './years';
import './style.css';

// `pnpm puzzles name-the-year` writes one set of events per file in data/days.

interface Done {
  guess: number;
  points: number;
}
interface State {
  events: QuizEvent[];
  at: number;
  done: Done[];
}
interface Seen {
  at: number;
  event: string;
  topic: string;
  done: (Done & QuizEvent)[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);

export const game = defineGame({
  name: 'Name the Year',
  description: 'Pin down the year of five moments in history. Closer guesses score more.',
  daily: { optional: true, attempts: 1, distinct: 114 },
  data: ({ today, daily, day, keys, random }) =>
    today ?? (daily ? keys[dayNumber(day) % keys.length] : random.pick(keys)),
  setup: ({ content }): State => ({ events: readEvents(content), at: 0, done: [] }),
  moves: {
    guess(s, year: number) {
      if (s.done.length > s.at) refuse('This round is over');
      if (!isYear(year)) refuse(`Enter a year from ${FIRST} to ${LAST}`);
      s.done.push({ guess: year, points: points(s.events[s.at].year, year) });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Name a year first');
      if (s.at >= ROUNDS - 1) refuse('That was the last round');
      s.at++;
    },
  },
  view: (s): Seen => ({
    at: s.at,
    event: s.events[s.at].event,
    topic: s.events[s.at].topic,
    done: s.done.map((d, i) => ({ ...s.events[i], ...d })),
  }),
  end: (s) =>
    s.done.length >= ROUNDS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content, random }) {
    if (v.done.length > v.at) return ['next'];
    const { year } = readEvents(content)[v.at];
    const off = random.int(-leeway(year), leeway(year));
    return ['guess', Math.min(LAST, Math.max(FIRST, year + off))];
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

function verdict(d: Done & QuizEvent) {
  const off = d.guess - d.year;
  if (!off) return `Spot on! +${FULL}`;
  const n = Math.abs(off);
  return `${n} ${n === 1 ? 'year' : 'years'} too ${off < 0 ? 'early' : 'late'}. +${d.points}`;
}

function Timeline({ year, guess }: { year: number; guess: number }) {
  const gap = Math.abs(year - guess);
  const span = Math.max(gap * 1.6, leeway(year) * 4);
  const mid = (year + guess) / 2;
  const x = (y: number) => 50 + ((y - mid) / span) * 100;
  const [a, b] = [x(year), x(guess)];
  return (
    <div className="y-line" aria-hidden="true">
      <i className="y-gap" style={{ left: `${Math.min(a, b)}%`, width: `${Math.abs(a - b)}%` }} />
      <i className="y-guess" style={{ left: `${b}%` }} />
      <i className="y-true" style={{ left: `${a}%` }} />
    </div>
  );
}

const KEYS = ['12345', '67890'];

export default function View({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [typed, setTyped] = useDraft('', s.at);
  // Keys can arrive faster than renders.
  const now = useRef({ at: s.at, typed });
  if (now.current.at !== s.at) now.current = { at: s.at, typed };
  const shown = result && back !== null ? back : s.at;
  const done = s.done[shown];
  const asking = live && !done;
  const r = done ?? s;
  const year = Number(typed);
  const ready = typed.length > 0 && isYear(year);

  const press = (k: string) => {
    const t = now.current.typed;
    const next = k === 'Backspace' ? t.slice(0, -1) : t.length < 4 && (t || k !== '0') ? t + k : t;
    now.current.typed = next;
    setTyped(next);
  };
  const submit = () => {
    const y = Number(now.current.typed);
    if (now.current.typed && isYear(y)) send(() => move('guess', y));
  };
  const next = () => send(() => move('next'));
  // Only for Next round: focus on a number key would turn Enter into another digit.
  useKeepFocus(live && !!done && s.at);
  useKeys(
    live
      ? (k) => {
          if (k === 'Enter') {
            if (asking) submit();
            else next();
            return true;
          }
          if (asking && (/^\d$/.test(k) || k === 'Backspace')) {
            press(k);
            return true;
          }
        }
      : undefined,
  );

  const status = done
    ? verdict(done)
    : typed && year > LAST
      ? `Enter a year up to ${LAST}.`
      : asking
        ? 'Older events forgive bigger misses.'
        : '';

  return (
    <Board accent="sand" width={480} className="name-the-year">
      <Stats>
        <Stat label="Round" value={`${shown + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <Heading kicker={r.topic} className="y-event">
        {r.event}
      </Heading>
      {done ? (
        <div key={shown} className="y-reveal z-appear">
          <div className="y-pair">
            <div>
              <span>Your guess</span>
              <b>{done.guess}</b>
            </div>
            <div data-true>
              <span>The year</span>
              <b>{done.year}</b>
            </div>
          </div>
          <Timeline year={done.year} guess={done.guess} />
          <p className="y-note">{done.note}</p>
        </div>
      ) : (
        <div className="y-ask">
          <div className="y-entry">
            <div className="y-digits" aria-live="polite">
              {typed || <span>Year</span>}
            </div>
            {asking && (
              <button
                type="button"
                className="y-erase"
                aria-label="Delete"
                disabled={!typed}
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                  press('Backspace');
                }}
              >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <path d="M9 5h11v14H9l-6-7zM12 9.5l5 5m0-5-5 5" />
                </svg>
              </button>
            )}
          </div>
          {asking && <Keypad rows={KEYS} onKey={press} label="Number keys" className="y-keys" />}
        </div>
      )}
      <Controls
        status={status}
        tone={
          done ? (done.points >= 60 ? 'good' : done.points === 0 ? 'bad' : undefined) : undefined
        }
      >
        {asking && (
          <Button primary disabled={!ready} onClick={submit}>
            {ready ? `Guess ${year}` : 'Guess'}
          </Button>
        )}
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {result && s.done.length > 1 && (
        <Row columns={s.done.length} className="y-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={String(d.year)}
              label={`Round ${k + 1}, ${d.year}, ${d.points} points`}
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
