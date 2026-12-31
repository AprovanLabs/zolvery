import { useRef, useState } from 'react';
import { Board, defineGame, Keypad, Meter, refuse, Status, type ViewProps } from 'zolvery';
import {
  count,
  cracked,
  draw,
  type Guess,
  isCode,
  LENGTH,
  over,
  problem,
  ruledOut,
  score,
  suggest,
  TRIES,
} from './code';
import './style.css';

interface State {
  secret: string;
  guesses: Guess[];
}

export const game = defineGame({
  name: 'Bulls and Cows',
  description: 'Crack a secret four-digit code from counts of right digits and right places.',
  daily: { optional: true, attempts: 1, distinct: 5040, content: ({ random }) => draw(random) },
  setup: ({ content, random }): State => {
    const secret = content ?? draw(random);
    if (!isCode(secret)) throw new Error('A code is four different digits, like 4071');
    return { secret, guesses: [] };
  },
  moves: {
    guess(s, code: string) {
      const why = problem(code, s.guesses);
      if (why) refuse(why);
      s.guesses.push(score(code, s.secret));
    },
  },
  view: (s) => ({ guesses: s.guesses, secret: over(s.guesses) ? s.secret : null }),
  // Results appear in public histories, so only the view reveals the code.
  end: ({ guesses }) => {
    if (cracked(guesses))
      return { winners: [0], label: `Cracked in ${count(guesses.length, 'guess')}` };
    return guesses.length >= TRIES ? { winners: [], label: 'Out of guesses' } : null;
  },
  bot: (v, { random }) => ['guess', suggest(v.guesses, random)],
  boards: {
    today: {
      title: 'Fewest guesses',
      period: 'day',
      order: 'asc',
      keep: 'first',
      when: (_, f) => f.daily && f.won,
      score: (s) => s.guesses.length,
      tiebreak: 'time',
    },
  },
});

const PAD = [
  ['1', '2', '3', '4', '5', 'Backspace'],
  ['6', '7', '8', '9', '0', 'Enter'],
];

export default function View({ state, result, move, myTurn }: ViewProps<typeof game>) {
  const { guesses, secret } = state;
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const now = useRef('');
  const busy = useRef(false);
  const type = (t: string) => {
    now.current = t;
    setTyped(t);
  };

  const submit = async () => {
    const why = problem(now.current, guesses);
    if (why) return setError(why);
    busy.current = true;
    const out = await move('guess', now.current);
    busy.current = false;
    if (out.ok) {
      type('');
      setError(null);
    }
  };

  const press = (key: string) => {
    if (!myTurn || busy.current) return;
    if (key === 'Enter') return void submit();
    const t = now.current;
    setError(null);
    if (key === 'Backspace') type(t.slice(0, -1));
    else if (t.includes(key)) setError(`${key} is already in this guess`);
    else if (t.length < LENGTH) type(t + key);
  };

  const out = ruledOut(guesses);
  const won = cracked(guesses);
  const last = guesses[guesses.length - 1];

  let status = 'Guess the secret code: four different digits.';
  if (result && secret) status = won ? `You cracked ${secret}.` : `The code was ${secret}.`;
  else if (last && guesses.length === TRIES - 1) status = 'Last guess.';
  else if (last && !last.bulls && !last.cows) status = 'None of those digits are in the code.';
  else if (last) status = 'Use the counts to narrow down your next guess.';

  return (
    <Board accent="clay" width={440} className="bulls">
      <Meter label="Guesses left" value={TRIES - guesses.length} max={TRIES} />
      <div className="b-sheet">
        <div className="b-row b-head" aria-hidden="true">
          <span>Guess</span>
          <span>
            <b>Bulls</b>
            right place
          </span>
          <span>
            <b>Cows</b>
            wrong place
          </span>
        </div>
        <ol aria-label="Guesses">
          {guesses.map((g, k) => (
            <li
              key={g.code}
              className="b-row z-appear"
              data-won={g.bulls === LENGTH || undefined}
              aria-label={`Guess ${k + 1}: ${g.code.split('').join(' ')}, ${count(g.bulls, 'bull')}, ${count(g.cows, 'cow')}`}
            >
              <span className="b-code">{g.code}</span>
              <b className="b-bulls" data-zero={!g.bulls || undefined}>
                {g.bulls}
              </b>
              <b className="b-cows" data-zero={!g.cows || undefined}>
                {g.cows}
              </b>
            </li>
          ))}
        </ol>
        {result && secret && !won && (
          <div className="b-row b-answer z-rise">
            <span className="b-code">{secret}</span>
            <span>The code</span>
          </div>
        )}
        {myTurn && (
          <div
            className="b-entry"
            role="img"
            aria-label={`Your guess: ${typed ? typed.split('').join(' ') : 'empty'}`}
          >
            {Array.from({ length: LENGTH }, (_, i) => (
              <span
                key={i}
                data-typed={typed[i] ? true : undefined}
                data-next={i === typed.length || undefined}
              >
                {typed[i]}
              </span>
            ))}
          </div>
        )}
      </div>
      <Status error={!!error} done={!!result}>
        {error ?? status}
      </Status>
      {myTurn && (
        <Keypad
          className="b-pad"
          label="Digits"
          rows={PAD}
          listen
          onKey={press}
          describe={(k) => {
            if (k === 'Enter') return { content: 'Guess', label: 'Guess' };
            if (k === 'Backspace') return undefined;
            if (typed.includes(k)) return { tone: 'hold', label: `${k}, in your guess` };
            if (out.has(k)) return { tone: 'used', label: `${k}, not in the code` };
            return undefined;
          }}
        />
      )}
    </Board>
  );
}
