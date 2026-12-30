import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Board, defineGame, Grid, refuse, type ViewProps } from 'zolvery';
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

const KEYS = ['qwertyuiop', 'asdfghjkl', '+zxcvbnm-'];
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
    if (key === '+') return void submit();
    setError(null);
    if (key === '-') setTyped((t) => t.slice(0, -1));
    else setTyped((t) => (t.length < LENGTH ? t + key : t));
  };

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !myTurn) return;
    if (e.key === 'Enter') {
      // A key reached with Tab keeps its own Enter.
      const el = e.target as HTMLElement;
      if (el.tagName === 'BUTTON' && el.matches(':focus-visible')) return;
      e.preventDefault();
      if (!e.repeat) press('+');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      press('-');
    } else if (/^[a-zA-Z]$/.test(e.key)) {
      e.preventDefault();
      press(e.key.toLowerCase());
    }
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e);
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, []);

  const count = Math.min(guesses.length + 1, TRIES);
  let hint = `Guess ${count} of ${TRIES}`;
  if (error) hint = error;
  else if (revealing) hint = `Guess ${guesses.length} of ${TRIES}`;
  else if (done)
    hint = won ? CHEERS[guesses.length - 1] : `The word was ${state.secret?.toUpperCase()}`;
  else if (!guesses.length) hint = 'Find the secret five-letter word.';

  return (
    <Board width={500} className="lettered">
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
        <p
          className="l-hint"
          role="status"
          data-error={error ? true : undefined}
          data-done={done || undefined}
        >
          {hint}
        </p>
        {!done && (
          <section className="l-keys" aria-label="Keyboard">
            {KEYS.map((row) => (
              <div key={row}>
                {[...row].map((k) => {
                  const m = known[k];
                  const up = k.toUpperCase();
                  return (
                    <button
                      key={k}
                      type="button"
                      className="l-key"
                      data-mark={m}
                      data-wide={k === '+' || k === '-' || undefined}
                      data-primary={k === '+' || undefined}
                      aria-label={
                        k === '+' ? 'Enter' : k === '-' ? 'Delete' : m ? `${up}, ${SAYS[m]}` : up
                      }
                      onClick={(e) => {
                        // After a click, a hardware Enter submits instead of pressing this key again.
                        if (e.detail > 0) e.currentTarget.blur();
                        press(k);
                      }}
                    >
                      {k === '+' ? (
                        'Enter'
                      ) : k === '-' ? (
                        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                          <path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
                          <path d="m12 9 6 6m0-6-6 6" />
                        </svg>
                      ) : (
                        up
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </section>
        )}
      </div>
    </Board>
  );
}
