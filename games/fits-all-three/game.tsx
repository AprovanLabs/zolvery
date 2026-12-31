import { type CSSProperties, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Keypad,
  puzzleBank,
  Row,
  refuse,
  Stat,
  Stats,
  Tile,
  ToolButton,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import { type Clue, parse, parseRound, ROUNDS, type Round, TRIES, worth } from './rounds';
import './style.css';

// `pnpm puzzles fits-all-three` generates these, five rounds to a game.
export const puzzles = puzzleBank(bank);
export const GAMES = Math.floor(puzzles.count('medium') / ROUNDS);
const gameAt = (i: number) =>
  Array.from({ length: ROUNDS }, (_, k) => puzzles.get('medium', i * ROUNDS + k)).join('; ');

interface Done {
  points: number;
}

interface State {
  rounds: Round[];
  at: number;
  /** Wrong guesses this round. An empty one is a hint. */
  misses: string[];
  done: Done[];
}

interface Seen {
  at: number;
  clues: Clue[];
  length: number;
  /** Letters given away from the start of the answer. */
  start: string;
  misses: string[];
  done: (Done & Round)[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);
const playing = (s: { at: number; done: Done[] }) => s.done.length === s.at;

function miss(s: State, word: string) {
  s.misses.push(word);
  if (s.misses.length >= TRIES) s.done.push({ points: 0 });
}

function recall(clues: Clue[]): string | null {
  for (let i = 0, n = puzzles.count('medium'); i < n; i++) {
    const line = puzzles.get('medium', i);
    if (!line.includes(clues[0].word)) continue;
    const r = parseRound(line);
    if (r.clues.every((c, k) => c.word === clues[k].word)) return r.answer;
  }
  return null;
}

export const game = defineGame({
  name: 'Fits All Three',
  description:
    'Find the one word that pairs with all three clues, like MOON for LIGHT, WALK, and FULL.',
  daily: {
    optional: true,
    attempts: 1,
    distinct: GAMES,
    content: ({ day }) => gameAt(((dayNumber(day) % GAMES) + GAMES) % GAMES),
  },
  setup: ({ content, random }): State => ({
    rounds: parse(content ?? gameAt(random.int(0, GAMES - 1))),
    at: 0,
    misses: [],
    done: [],
  }),
  moves: {
    guess(s, word: string) {
      if (!playing(s)) refuse('This round is over');
      const { answer } = s.rounds[s.at];
      if (typeof word !== 'string' || !/^[a-z]+$/.test(word) || word.length !== answer.length)
        refuse(`Enter ${answer.length} letters`);
      if (s.misses.includes(word)) refuse(`You already tried ${word.toUpperCase()}`);
      if (word === answer) s.done.push({ points: worth(s.misses.length) });
      else miss(s, word);
    },
    hint(s) {
      if (!playing(s)) refuse('This round is over');
      if (s.misses.length >= TRIES - 1) refuse('No hints left this round');
      miss(s, '');
    },
    skip(s) {
      if (!playing(s)) refuse('This round is over');
      s.done.push({ points: 0 });
    },
    next(s) {
      if (playing(s)) refuse('Finish this round first');
      s.at++;
      s.misses = [];
    },
  },
  view(s): Seen {
    const r = s.rounds[s.at];
    return {
      at: s.at,
      clues: r.clues,
      length: r.answer.length,
      start: r.answer.slice(0, s.misses.length),
      misses: s.misses,
      done: s.done.map((d, k) => ({ ...d, ...s.rounds[k] })),
    };
  },
  end: (s) => {
    if (s.done.length < ROUNDS) return null;
    const score = total(s.done);
    return { winners: score ? [0] : [], label: `Scored ${score} of ${ROUNDS * TRIES}` };
  },
  bot(v, { content }) {
    if (!playing(v)) return ['next'];
    const answer = content ? parse(content)[v.at].answer : recall(v.clues);
    return answer ? ['guess', answer] : ['skip'];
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

const up = (w: string) => w.toUpperCase();

function Pair({ clue, answer }: { clue: Clue; answer?: string }) {
  const gap = clue.spaced ? ' ' : '';
  const slot = answer ? <b>{up(answer)}</b> : <i aria-hidden="true" />;
  const said = answer
    ? clue.before
      ? `${clue.word}${gap}${answer}`
      : `${answer}${gap}${clue.word}`
    : clue.before
      ? `${clue.word}, then blank`
      : `blank, then ${clue.word}`;
  return (
    <li role="img" aria-label={said} data-spaced={clue.spaced || undefined}>
      {clue.before ? (
        <>
          <span>{up(clue.word)}</span>
          {slot}
        </>
      ) : (
        <>
          {slot}
          <span>{up(clue.word)}</span>
        </>
      )}
    </li>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const shown = result && back !== null ? back : s.at;
  const done = s.done[shown];
  const guessing = live && !done;
  const room = s.length - s.start.length;

  // The letters typed after the ones given away, kept for one try.
  const turn = `${s.at}.${s.misses.length}`;
  const [draft, setDraft] = useState({ turn, text: '' });
  const typed = draft.turn === turn ? draft.text : '';
  const now = useRef({ turn, text: typed });
  now.current = { turn, text: typed };
  const [error, setError] = useState<{ turn: string; text: string } | null>(null);
  const [shakes, setShakes] = useState(0);
  const send = useSend();
  useKeepFocus(live && !guessing && seq);

  const edit = (text: string) => {
    now.current = { turn, text };
    setDraft(now.current);
    setError(null);
  };
  const fail = (text: string) => {
    setError({ turn, text });
    setShakes((n) => n + 1);
  };
  const press = (k: string) => {
    if (!guessing) return;
    const t = now.current.text;
    if (k === 'Backspace') edit(t.slice(0, -1));
    else if (k === 'Enter') {
      const word = s.start + t;
      if (t.length < room) fail(`Fill in all ${s.length} letters`);
      else if (s.misses.includes(word)) fail(`You already tried ${up(word)}`);
      else send(() => move('guess', word));
    } else if (t.length < room) edit(t + k);
  };
  const next = () => send(() => move('next'));
  useKeys(
    live
      ? (k) => {
          if (done && k === 'Enter') next();
          else if (guessing && k === 'Escape') edit('');
          else return;
          return true;
        }
      : undefined,
  );

  const wrong = error?.turn === turn ? error.text : null;
  const value = worth(s.misses.length);
  const last = s.misses[s.misses.length - 1];
  const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
  let status = `What word fits all three? Worth ${pts(value)}.`;
  let tone: 'good' | 'bad' | undefined;
  if (done) {
    status = done.points ? `That's it! +${done.points}` : `The word was ${up(done.answer)}.`;
    if (done.points) tone = 'good';
  } else if (last) {
    status = `Not ${up(last)}. Here's a letter. Worth ${pts(value)}.`;
    tone = 'bad';
  } else if (last === '') status = `Here's a letter. Worth ${pts(value)}.`;

  const clues = done ? done.clues : s.clues;
  const widest = Math.max(...clues.map((c) => c.word.length)) + (done ? done.answer.length : 5);
  return (
    <Board accent="lilac" width={500} className="fits">
      <Stats>
        <Stat label="Round" value={`${shown + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <div className="f-stage z-grow">
        <ul
          key={`${shown}${done ? 'd' : 'c'}`}
          className="f-clues"
          aria-label="Clues"
          data-end={done ? (done.points ? 'won' : 'lost') : undefined}
          style={{ '--n': Math.max(widest, 11) } as CSSProperties}
        >
          {clues.map((c) => (
            <Pair key={c.word} clue={c} answer={done?.answer} />
          ))}
        </ul>
      </div>
      {!done && (
        <div
          key={`${turn}.${shakes}`}
          className={`f-answer${wrong || (last && !typed) ? ' z-shake' : ''}`}
          role="img"
          aria-label={`Answer ${up(s.start + typed) || 'blank'}, ${s.length} letters`}
          style={{ '--n': Math.max(s.length, 7) } as CSSProperties}
        >
          {Array.from({ length: s.length }, (_, i) => {
            const given = i < s.start.length;
            const c = given ? s.start[i] : typed[i - s.start.length];
            return (
              <b
                key={i}
                data-given={given || undefined}
                data-typed={(!given && c) || undefined}
                data-next={(guessing && i === s.start.length + typed.length) || undefined}
              >
                {c && up(c)}
              </b>
            );
          })}
        </div>
      )}
      <Controls status={status} tone={tone} error={guessing ? wrong : null}>
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {guessing && (
        <>
          <Keypad enter listen onKey={press} />
          <Controls>
            <ToolButton tool="skip" onClick={() => send(() => move('skip'))} />
            <ToolButton
              tool="hint"
              disabled={s.misses.length >= TRIES - 1}
              onClick={() => send(() => move('hint'))}
            >
              Hint (−1)
            </ToolButton>
          </Controls>
        </>
      )}
      {result && (
        <Row columns={ROUNDS} className="f-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={`Round ${k + 1}`}
              label={`Round ${k + 1}, ${pts(d.points)}`}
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
