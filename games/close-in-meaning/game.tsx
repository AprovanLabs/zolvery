import { useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  HintButton,
  refuse,
  Stat,
  Stats,
  ToolButton,
  useSend,
  type ViewProps,
  withCommas,
} from 'zolvery';
import { unpair } from './codec';
import {
  away,
  BANDS,
  band,
  baseOf,
  DAYS,
  fullness,
  HINT_COST,
  HINTS,
  hintFor,
  MOST,
  readPuzzle,
  wordAt,
} from './meaning';
import './style.css';

interface Guess {
  word: string;
  away: number;
  /** Given free at the start, or bought as a hint. */
  given?: 'start' | 'hint';
}

interface State {
  word: string;
  guesses: Guess[];
  hints: number;
  over: boolean;
  /** The nearest neighbors, filled in at the end. */
  closest: string[];
}

interface Seen extends Omit<State, 'word'> {
  word: string | null;
}

const count = (g: Guess[]) => g.filter((x) => !x.given).length;
const cost = (s: State) => count(s.guesses) + s.hints * HINT_COST;
const won = (s: Pick<State, 'guesses'>) => s.guesses[s.guesses.length - 1]?.away === 0;
const nearest = (g: Guess[]) => g.reduce((m, x) => Math.min(m, x.away), 1e9);

function end(s: State, near: string) {
  s.over = true;
  for (let r = 0; r < Math.min(8, near.length / 2); r++) s.closest.push(wordAt(unpair(near, r)));
}

export const game = defineGame({
  name: 'Close in Meaning',
  description: 'Find the secret word. Every guess tells you how near its meaning is.',
  daily: { optional: true, attempts: 1, distinct: DAYS },
  data: ({ daily, day, keys, random }) =>
    daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
  setup: ({ content, random }): State => {
    const p = readPuzzle(content);
    // One free word points the way.
    const start = hintFor(p, 1e9, [], random.int(80, 160));
    return {
      word: p.word,
      guesses: start ? [{ word: start, away: away(p, start), given: 'start' }] : [],
      hints: 0,
      over: false,
      closest: [],
    };
  },
  moves: {
    guess(s, typed: string, { content }) {
      if (typeof typed !== 'string' || typed.length > 30) refuse('Type one word');
      const t = typed.trim().toLowerCase();
      if (!/^[a-z]+$/.test(t)) refuse('Type one word, letters only');
      const word = baseOf(t);
      if (!word) refuse(`"${t}" isn't in the word list`);
      if (s.guesses.some((g) => g.word === word))
        refuse(word === t ? `You already have "${word}"` : `"${t}" counts as "${word}"`);
      const d = away(content, word);
      s.guesses.push({ word, away: d });
      if (d === 0 || count(s.guesses) >= MOST) end(s, content.near);
    },
    hint(s, _, { content }) {
      if (s.hints >= HINTS) refuse('No hints left');
      const word = hintFor(
        content,
        nearest(s.guesses),
        s.guesses.map((g) => g.word),
      );
      if (!word) refuse("You're as close as a hint can take you");
      s.hints++;
      s.guesses.push({ word, away: away(content, word), given: 'hint' });
    },
    reveal(s, _, { content }) {
      end(s, content.near);
    },
  },
  view: (s): Seen => ({ ...s, word: s.over ? s.word : null }),
  end: (s) => {
    if (!s.over) return null;
    if (!won(s)) return { winners: [], label: 'Gave up' };
    const n = count(s.guesses);
    const h = s.hints ? ` and ${s.hints} ${s.hints === 1 ? 'hint' : 'hints'}` : '';
    return { winners: [0], label: `Found in ${n} ${n === 1 ? 'guess' : 'guesses'}${h}` };
  },
  bot(v, { content, random }) {
    const used = v.guesses.map((g) => g.word);
    const w =
      used.length < 4 ? hintFor(content, nearest(v.guesses), used, random.int(5, 100)) : null;
    return ['guess', w ?? content.word];
  },
  boards: {
    today: {
      title: 'Fewest guesses',
      period: 'day',
      keep: 'first',
      order: 'asc',
      tiebreak: 'time',
      when: (_, f) => f.daily && f.won,
      score: (s) => cost(s),
    },
  },
});

function Line({ g, latest }: { g: Guess; latest?: boolean }) {
  const b = band(g.away);
  return (
    <li className="w-line" data-band={b} data-latest={latest || undefined}>
      <i style={{ width: `${(fullness(g.away) * 100).toFixed(1)}%` }} />
      <b>{g.word}</b>
      {g.given && <small>{g.given === 'start' ? 'free start' : 'hint'}</small>}
      <span className="w-band">{BANDS[b]}</span>
      <span className="w-away">{g.away ? withCommas(g.away) : ''}</span>
    </li>
  );
}

export default function View({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [quitting, setQuitting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const send = useSend((o) => {
    if (o.ok) {
      setError(null);
      setTyped('');
    } else setError(o.reason);
  });
  const live = myTurn && !result && !s.over;
  const last = s.guesses[s.guesses.length - 1];
  const sorted = s.guesses.slice().sort((a, b) => a.away - b.away);
  const n = count(s.guesses);

  const status = !last
    ? 'Guess any word to begin.'
    : s.over
      ? ''
      : quitting
        ? 'Reveal the word and end this game?'
        : n === 0 && !s.hints
          ? 'Here is a free word to start from. Guess one near it.'
          : last.away === sorted[0].away
            ? 'Your closest yet!'
            : 'Guess again to get closer.';

  return (
    <Board accent="lilac" width={480} className="meaning">
      <Stats>
        <Stat label="Guesses" value={n} />
        <Stat label="Closest" value={sorted[0] ? withCommas(sorted[0].away) : '-'} />
      </Stats>
      {s.word ? (
        <div className="w-end z-rise">
          <Heading kicker={won(s) ? 'You found it' : 'The secret word was'}>{s.word}</Heading>
          <span className="z-muted">Its closest words</span>
          <ul className="w-closest" aria-label="Closest words">
            {s.closest.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : (
        live && (
          <form
            className="w-entry"
            onSubmit={(e) => {
              e.preventDefault();
              setQuitting(false);
              if (typed.trim()) send(() => move('guess', typed.trim()));
              input.current?.focus({ preventScroll: true });
            }}
          >
            <input
              ref={input}
              aria-label="Your guess"
              aria-invalid={!!error || undefined}
              placeholder="Guess a word"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              maxLength={24}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
            />
            <Button primary type="submit" disabled={!typed.trim()}>
              Guess
            </Button>
          </form>
        )
      )}
      {live && (
        <Controls status={status} tone={quitting ? 'hold' : undefined}>
          {quitting ? (
            <>
              <ToolButton onClick={() => setQuitting(false)}>Keep playing</ToolButton>
              <ToolButton tool="reveal" onClick={() => send(() => move('reveal'))}>
                Reveal word
              </ToolButton>
            </>
          ) : (
            <>
              <ToolButton onClick={() => setQuitting(true)}>Give up</ToolButton>
              <HintButton disabled={s.hints >= HINTS} onClick={() => send(() => move('hint'))}>
                {`Hint (+${HINT_COST} guesses)`}
              </HintButton>
            </>
          )}
        </Controls>
      )}
      {live && last && last !== sorted[0] && (
        <ol key={s.guesses.length} className="w-list w-last z-rise" aria-label="Latest guess">
          <Line g={last} latest />
        </ol>
      )}
      {sorted.length > 0 && (
        <div className="w-all">
          <div className="w-head" aria-hidden="true">
            <span>Closest first</span>
            <span>Words away</span>
          </div>
          <ol className="w-list" aria-label="Guesses, closest first">
            {sorted.map((g) => (
              <Line key={g.word} g={g} />
            ))}
          </ol>
        </div>
      )}
    </Board>
  );
}
