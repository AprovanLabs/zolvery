import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Board, defineGame, Grid, Keypad, refuse, Status, type ViewProps } from 'zolvery';
import {
  answerAt,
  answerCount,
  type Guess,
  isWord,
  LENGTH,
  letters,
  type Mark,
  mark,
  suggest,
  TRIES,
} from './words';
import './style.css';

interface State {
  secret: string;
  guesses: Guess[];
}

const CHEERS = [
  'Unbelievable!',
  'Brilliant!',
  'Superb!',
  'Nicely done!',
  'Well played!',
  'Just in time!',
];

const solved = (g: Guess[]) => g.at(-1)?.marks.every((m) => m === 'placed') ?? false;
const over = (g: Guess[]) => solved(g) || g.length >= TRIES;

/** Why a guess can't be played, or null when it can. */
function problem(input: unknown): string | null {
  if (typeof input !== 'string' || input.length !== LENGTH) return 'Enter five letters';
  if (!/^[a-zA-Z]{5}$/.test(input)) return 'Use only the letters A to Z';
  const word = input.toLowerCase();
  return isWord(word) ? null : `${word.toUpperCase()} isn't in the word list`;
}

export const game = defineGame({
  name: 'Lettered',
  description: "Six guesses at today's word.",
  daily: {
    attempts: 1,
    content: ({ random }) => answerAt(random.int(0, answerCount - 1)),
  },
  setup: ({ content }): State => {
    const secret = typeof content === 'string' ? content.trim().toLowerCase() : '';
    if (!/^[a-z]{5}$/.test(secret) || !isWord(secret)) {
      throw new Error("Today's word must be a five-letter word from the list");
    }
    return { secret, guesses: [] };
  },
  moves: {
    guess(s, input: string) {
      const why = problem(input);
      if (why) refuse(why);
      const word = input.toLowerCase();
      s.guesses.push({ word, marks: mark(word, s.secret) });
    },
  },
  view: (s) => ({ guesses: s.guesses, secret: over(s.guesses) ? s.secret : null }),
  // Results appear in public histories, so only the view reveals the secret.
  end: ({ guesses }) => {
    const n = guesses.length;
    if (solved(guesses))
      return { winners: [0], label: `Solved in ${n} ${n === 1 ? 'guess' : 'guesses'}` };
    return n >= TRIES ? { winners: [], label: 'Out of guesses' } : null;
  },
  bot: (v, { random }) => ['guess', suggest(v.guesses, random.next())],
  boards: {
    today: {
      title: 'Fewest guesses',
      period: 'day',
      order: 'asc',
      keep: 'first',
      when: (_, f) => f.won,
      score: (s) => s.guesses.length,
      tiebreak: 'time',
    },
  },
});

const TONES = { placed: 'good', present: 'hold', absent: 'used' } as const;
const SAYS: Record<Mark, string> = {
  placed: 'in the right spot',
  present: 'in another spot',
  absent: 'not in the word',
};
const CELLS = Array.from({ length: LENGTH }, (_, i) => i);
const STEP_MS = 160;
const REVEAL_MS = STEP_MS * (LENGTH - 1) + 320;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function Tile({ letter, mark: m, i }: { letter?: string; mark?: Mark; i: number }) {
  const up = letter?.toUpperCase();
  return (
    <span
      className="l-tile"
      role="img"
      data-mark={m}
      data-typed={(!m && letter) || undefined}
      aria-label={m ? `${up}, ${SAYS[m]}` : (up ?? 'empty')}
      style={{ '--i': i } as CSSProperties}
    >
      {up}
    </span>
  );
}

export default function View({ state, result, move, myTurn }: ViewProps<typeof game>) {
  const { guesses } = state;
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  // Guesses already on the board when the view opened don't animate.
  const [opened] = useState(guesses.length);
  const [shown, setShown] = useState(guesses.length);
  const busy = useRef(false);

  useEffect(() => {
    if (guesses.length === shown) return;
    const t = setTimeout(() => setShown(guesses.length), calm() ? 0 : REVEAL_MS);
    return () => clearTimeout(t);
  }, [guesses.length, shown]);

  const revealing = shown < guesses.length;
  const known = letters(guesses.slice(0, shown));
  const done = !!result && !revealing;
  const won = solved(guesses);

  const fail = (text: string) => {
    setError(text);
    shake();
  };
  // The host explains moves it refuses.
  const shake = () => {
    if (calm()) return;
    rows.current?.children[guesses.length]?.animate(
      [0, -9, 8, -6, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 360, easing: 'ease-in-out' },
    );
  };

  const submit = async () => {
    // Checked here so the reason shows beside the row, once.
    const why = problem(typed);
    if (why) return fail(why);
    busy.current = true;
    const out = await move('guess', typed);
    busy.current = false;
    if (out.ok) {
      setTyped('');
      setError(null);
    } else shake();
  };

  const press = (key: string) => {
    if (!myTurn || busy.current) return;
    if (key === 'Enter') return void submit();
    setError(null);
    if (key === 'Backspace') setTyped((t) => t.slice(0, -1));
    else setTyped((t) => (t.length < LENGTH ? t + key : t));
  };

  const count = Math.min(guesses.length + 1, TRIES);
  let hint = `Guess ${count} of ${TRIES}`;
  if (error) hint = error;
  else if (revealing) hint = `Guess ${guesses.length} of ${TRIES}`;
  else if (done)
    hint = won ? CHEERS[guesses.length - 1] : `The word was ${state.secret?.toUpperCase()}`;
  else if (!guesses.length) hint = 'Find the secret five-letter word.';

  return (
    <Board fill width={500} className="lettered">
      <div className="l-rows" ref={rows}>
        {Array.from({ length: TRIES }, (_, r) => {
          const g = guesses[r];
          const current = r === guesses.length && myTurn;
          return (
            <section
              key={r}
              className="l-row"
              aria-label={`Guess ${r + 1}`}
              data-reveal={(g && r >= opened) || undefined}
              data-won={(g && done && won && r === guesses.length - 1) || undefined}
            >
              <Grid columns={LENGTH} gap={7}>
                {CELLS.map((i) => (
                  <Tile
                    key={i}
                    i={i}
                    letter={g ? g.word[i] : current ? typed[i] : undefined}
                    mark={g?.marks[i]}
                  />
                ))}
              </Grid>
            </section>
          );
        })}
      </div>

      <div className="l-below">
        <Status error={!!error} done={done}>
          {hint}
        </Status>
        {!done && (
          <Keypad
            enter
            listen={myTurn}
            onKey={press}
            describe={(k) => {
              const m = known[k];
              return m ? { tone: TONES[m], label: `${k.toUpperCase()}, ${SAYS[m]}` } : undefined;
            }}
          />
        )}
      </div>
    </Board>
  );
}
