import { type CSSProperties, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Controls,
  dayNumber,
  defineGame,
  Figure,
  Keypad,
  Panel,
  refuse,
  Stat,
  Stats,
  ToolButton,
  useDraft,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { accepts, type Bed, LONGEST, parse, problem, SHORTEST, TURNS, total } from './grow';
import './style.css';

// data/<n>.json holds one puzzle each.
export const PUZZLES = 150;

interface State {
  bed: Bed;
  words: string[];
  /** The latest try that wasn't in the word list. */
  nope: string;
  done: boolean;
}

interface Seen {
  nope: string;
  seed: string;
  goal: number;
  words: string[];
  /** Long words the player didn't grow, shown at the end. */
  samples: string[] | null;
}

const unknown = (w: string) => `${w.toUpperCase()} isn't in the word list`;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export const game = defineGame({
  name: 'Grow a Word',
  description: 'Grow the longest words you can around a few given letters.',
  daily: { optional: true, attempts: 1, distinct: PUZZLES },
  data: ({ daily, day, keys, random }) =>
    daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
  setup: ({ content }): State => ({
    bed: parse(content),
    words: [],
    nope: '',
    done: false,
  }),
  moves: {
    grow(s, word: string) {
      const why = problem(s.bed.seed, s.words, word);
      if (why) refuse(why);
      // Kept in state so the view can explain it beside the letters.
      if (!accepts(s.bed.packed, word)) {
        if (s.nope === word) refuse(unknown(word));
        s.nope = word;
        return;
      }
      s.nope = '';
      s.words.push(word);
      if (s.words.length === TURNS) s.done = true;
    },
    finish(s) {
      if (!s.words.length) refuse('Grow a word first');
      s.done = true;
    },
  },
  view: (s): Seen => ({
    nope: s.nope,
    seed: s.bed.seed,
    goal: s.bed.goal,
    words: s.words,
    samples: s.done ? s.bed.samples.filter((w) => !s.words.includes(w)) : null,
  }),
  end: (s) => {
    if (!s.done) return null;
    const score = total(s.words);
    return { winners: score >= s.bed.goal ? [0] : [], label: `Scored ${pts(score)}` };
  },
  bot: (v, { content }) => {
    const bed = parse(content);
    const next = bed.samples.find((w) => !v.words.includes(w));
    return next ? ['grow', next] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.words),
    },
  },
});

const up = (w: string) => w.toUpperCase();

/** A word in letter tiles, with its seed picked out. */
function Tiles({ word, seed }: { word: string; seed: string }) {
  const at = word.indexOf(seed);
  return (
    <>
      {[...word].map((c, i) => (
        <b key={i} data-seed={(at >= 0 && i >= at && i < at + seed.length) || undefined}>
          {up(c)}
        </b>
      ))}
    </>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const [typed, setTyped] = useState('');
  const [local, setError] = useState('');
  const [shakes, setShakes] = useState(0);
  const [asking, setAsking] = useDraft(false);
  // Keys can arrive faster than renders.
  const now = useRef('');
  const edit = (w: string) => {
    now.current = w;
    setTyped(w);
    setError('');
    setAsking(false);
  };
  const send = useSend();
  const fail = (why: string) => {
    setError(why);
    setShakes((n) => n + 1);
  };
  // A grown word clears the letters. An unknown one stays for fixing.
  const seen = useRef(s.words.length);
  useEffect(() => {
    if (s.words.length !== seen.current) {
      now.current = '';
      setTyped('');
    } else if (s.nope && now.current === s.nope) setShakes((n) => n + 1);
    seen.current = s.words.length;
  }, [seq, s.words.length, s.nope]);
  const error = local || (s.nope && typed === s.nope ? unknown(s.nope) : '');

  const submit = () => {
    const w = now.current;
    const why = problem(s.seed, s.words, w) ?? (w === s.nope ? unknown(w) : null);
    if (why) return fail(why);
    send(() => move('grow', w));
  };
  const press = (k: string) => {
    if (!live) return;
    if (k === 'Enter') submit();
    else if (k === 'Backspace') edit(now.current.slice(0, -1));
    else if (now.current.length < LONGEST) edit(now.current + k);
  };
  useKeys(
    live
      ? (k) => {
          if (k !== 'Escape' || !now.current) return;
          edit('');
          return true;
        }
      : undefined,
  );

  const score = total(s.words);
  const met = score >= s.goal;
  const seed = up(s.seed);
  const last = s.words[s.words.length - 1];
  const ready = typed.length >= SHORTEST && typed.includes(s.seed);

  let status = `Type a word of ${SHORTEST} to ${LONGEST} letters with ${seed} in it.`;
  let tone: 'good' | 'hold' | undefined;
  if (s.samples)
    status = met
      ? 'You reached the goal. Well grown!'
      : `${pts(s.goal - score)} short of the goal.`;
  else if (asking) {
    status = `Finish now with ${pts(score)}?`;
    tone = 'hold';
  } else if (typed) {
    status = ready
      ? `Worth ${pts(typed.length)}.`
      : typed.length >= SHORTEST
        ? `Your word needs ${seed}.`
        : 'Each letter is worth a point.';
  } else if (last) {
    tone = 'good';
    status = `${up(last)} grew to ${last.length}.${s.words.length === TURNS - 1 ? ' One word left.' : ''}`;
  }

  const shown = typed || s.seed;
  return (
    <Board accent="leaf" width={520} className="grow">
      <Stats>
        <Stat label="Score" value={score} tone={met ? 'good' : undefined} />
        <Stat label="Goal" value={s.goal} figure={met ? 'check' : undefined} />
      </Stats>
      <ol className="g-rows z-grow" aria-label="Your words">
        {Array.from({ length: s.samples ? s.words.length : TURNS }, (_, i) => {
          const w = s.words[i];
          return (
            <li
              key={i}
              data-open={!w || undefined}
              data-now={(live && i === s.words.length) || undefined}
              aria-label={w ? `${up(w)}, ${pts(w.length)}` : `Word ${i + 1}, open`}
            >
              {w ? (
                <>
                  <span className="g-tiles z-appear">
                    <Tiles word={w} seed={s.seed} />
                  </span>
                  <strong>{w.length}</strong>
                </>
              ) : (
                <Figure name="sprout" />
              )}
            </li>
          );
        })}
      </ol>
      {live && (
        <div
          key={shakes}
          className={`g-draft${shakes && error ? ' z-shake' : ''}`}
          role="img"
          aria-label={typed ? `Word ${up(typed)}` : `Seed letters ${seed}`}
          data-empty={!typed || undefined}
          data-error={error ? true : undefined}
          style={{ '--n': Math.max(shown.length, 9) } as CSSProperties}
        >
          <span className="g-tiles">
            <Tiles word={shown} seed={s.seed} />
          </span>
        </div>
      )}
      <Controls status={status} tone={tone} error={live && error ? error : null} />
      {live && <Keypad enter listen onKey={press} />}
      {live && last && (
        <Controls>
          {asking && <ToolButton onClick={() => setAsking(false)}>Keep playing</ToolButton>}
          <ToolButton onClick={() => (asking ? send(() => move('finish')) : setAsking(true))}>
            {asking ? `Finish with ${score}` : 'Finish early'}
          </ToolButton>
        </Controls>
      )}
      {s.samples && s.samples.length > 0 && (
        <Panel title="Other long words">
          <ul className="g-samples">
            {s.samples.map((w) => (
              <li key={w}>
                <Badge>
                  {up(w)} <small>{w.length}</small>
                </Badge>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Board>
  );
}
