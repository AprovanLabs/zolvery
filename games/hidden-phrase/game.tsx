import { type CSSProperties, useRef } from 'react';
import {
  Badge,
  Board,
  Controls,
  dayNumber,
  defineGame,
  Keypad,
  Meter,
  Panel,
  refuse,
  type ViewProps,
} from 'zolvery';
import {
  HIDDEN,
  isLetter,
  MISSES,
  mask,
  misses,
  type Phrase,
  parse,
  readList,
  suggest,
  write,
} from './phrase';
import list from './phrases.txt';
import './style.css';

let known: Phrase[] | null = null;
export const phrases = () => (known ??= readList(list));

interface State extends Phrase {
  /** Letters guessed, in order. */
  tried: string;
}

const solved = (s: State) => !mask(s.text, s.tried).includes(HIDDEN);
const over = (s: State) => solved(s) || misses(s.text, s.tried) >= MISSES;
const plural = (n: number) => (n === 1 ? '1 miss' : `${n} misses`);

export const game = defineGame({
  name: 'Hidden Phrase',
  description: 'Uncover a familiar saying one letter at a time before you run out of misses.',
  daily: {
    optional: true,
    attempts: 1,
    distinct: phrases().length,
    content: ({ day }) => {
      const all = phrases();
      return write(all[((dayNumber(day) % all.length) + all.length) % all.length]);
    },
  },
  setup: ({ content, random }): State => {
    const p = parse(content ?? write(random.pick(phrases())));
    return { ...p, tried: '' };
  },
  moves: {
    guess(s, letter: string) {
      if (typeof letter !== 'string' || !/^[a-zA-Z]$/.test(letter)) refuse('Pick a letter');
      const c = letter.toLowerCase();
      if (s.tried.includes(c)) refuse(`You already tried ${c.toUpperCase()}`);
      s.tried += c;
    },
  },
  view: (s) => ({
    category: s.category,
    shown: over(s) ? s.text : mask(s.text, s.tried),
    tried: s.tried,
  }),
  end: (s) => {
    const n = misses(s.text, s.tried);
    if (solved(s))
      return { winners: [0], label: n ? `Solved with ${plural(n)}` : 'Solved without a miss' };
    return n >= MISSES ? { winners: [], label: 'Out of misses' } : null;
  },
  bot: (v) => ['guess', suggest(phrases(), v.category, v.shown, v.tried)],
  boards: {
    today: {
      title: 'Fewest misses',
      period: 'day',
      order: 'asc',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily && f.won,
      score: (s) => misses(s.text, s.tried),
    },
  },
});

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const up = (c: string) => c.toUpperCase();

export default function View({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  // Letters typed quickly wait their turn instead of being dropped.
  const queue = useRef<string[]>([]);
  const busy = useRef(false);
  const press = async (c: string) => {
    if (!live || s.tried.includes(c) || queue.current.includes(c)) return;
    queue.current.push(c);
    if (busy.current) return;
    busy.current = true;
    while (queue.current.length) {
      const out = await move('guess', queue.current[0]);
      queue.current.shift();
      if (!out.ok) queue.current = [];
    }
    busy.current = false;
  };

  const missed = misses(s.shown, s.tried);
  const left = MISSES - missed;
  const won = !!result?.winners.length;
  const words = s.shown.split(' ');
  const longest = Math.max(...words.map((w) => w.length));
  const last = s.tried[s.tried.length - 1];
  const hits = last ? s.shown.split(last).length - 1 : 0;

  let status = 'Guess a letter to uncover the saying.';
  let tone: 'good' | 'bad' | undefined;
  if (result)
    status = won ? (missed ? 'Nicely done!' : 'Not a single miss!') : 'Here is the saying.';
  else if (last) {
    tone = hits ? 'good' : 'bad';
    status = hits
      ? hits === 1
        ? `One ${up(last)}.`
        : `${hits} ${up(last)}s.`
      : `No ${up(last)}.${left === 1 ? ' One miss left.' : ''}`;
  }
  const spoken = words
    .map((w) =>
      [...w]
        .filter((c) => isLetter(c) || c === HIDDEN)
        .map((c) => (c === HIDDEN ? 'blank' : up(c)))
        .join(' '),
    )
    .join(', ');

  return (
    <Board accent="sand" width={560} className="phrase">
      <Meter label="Misses left" value={left} max={MISSES} />
      <Panel className="h-stage z-grow">
        <Badge>{s.category}</Badge>
        <div
          className="h-text"
          role="img"
          aria-label={result ? s.shown : spoken}
          data-end={result ? (won ? 'won' : 'lost') : undefined}
          style={{ '--n': Math.max(longest, 8) } as CSSProperties}
        >
          {words.map((w, i) => (
            <span key={i} className="h-word">
              {[...w].map((c, k) =>
                c === HIDDEN ? (
                  <b key={k} data-hidden />
                ) : isLetter(c) ? (
                  <b
                    key={k}
                    className={c === last ? 'z-appear' : undefined}
                    data-lost={!s.tried.includes(c) || undefined}
                  >
                    {up(c)}
                  </b>
                ) : (
                  <i key={k}>{c}</i>
                ),
              )}
            </span>
          ))}
        </div>
      </Panel>
      <Controls status={status} tone={tone} />
      {live && (
        <Keypad
          rows={ROWS}
          listen
          onKey={(c) => void press(c)}
          describe={(c) =>
            !s.tried.includes(c)
              ? undefined
              : s.shown.includes(c)
                ? {
                    tone: 'good',
                    disabled: true,
                    label: `${up(c)}, in the phrase`,
                    className: 'h-hit',
                  }
                : {
                    tone: 'used',
                    disabled: true,
                    label: `${up(c)}, not in the phrase`,
                    className: 'h-miss',
                  }
          }
        />
      )}
    </Board>
  );
}
