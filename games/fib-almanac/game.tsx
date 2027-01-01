import { useEffect, useId, useRef } from 'react';
import {
  Board,
  Button,
  Column,
  Controls,
  type Dealt,
  dayNumber,
  defineGame,
  type Entry,
  Field,
  Heading,
  type Json,
  type Random,
  Row,
  readText,
  refuse,
  type Sample,
  Status,
  Steady,
  Text,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  coach,
  FIB,
  fibProblem,
  OPTIONS,
  type Question,
  ROUNDS,
  readPool,
  readQuestion,
  tidy,
  tooClose,
  twin,
} from './fibs';
import './style.css';

// `pnpm puzzles fib-almanac` writes the built-in days. Reviewed batches
// supply further days in the same shape.

/** What travels hidden with a fib: everything needed to play it another day. */
type Secret = { q: Question; fib: string };

interface Round {
  q: Question;
  options: string[];
  truth: number;
  /** The option that was dealt, and its place in the deal. */
  fib: number;
  dealt: number;
  /** True when another player wrote the dealt fib. */
  theirs: boolean;
  /** The option chosen, -1 after giving up, or null. */
  pick: number | null;
}

interface State {
  rounds: Round[];
  at: number;
  dealt: number;
  /** This player's question, and one spare to swap to. Empty in a challenge. */
  mine: Question[];
  fib: string | null;
  over: boolean;
  daily: boolean;
}

const entryOf = ({ q, fib }: Secret): Entry => ({
  text: q.ask,
  lines: [fib],
  reveal: `The truth: ${q.answer}`,
});
const secretOf = (s: Secret) => s as unknown as Json;
const sampleOf = (s: Secret): Sample<Json, Json> => ({
  entry: entryOf(s),
  secret: secretOf(s),
  group: s.q.id,
});

function readSecret(d: Dealt): Secret | null {
  try {
    const q = readQuestion(d.secret?.q);
    const fib = tidy(readText(d.secret.fib, FIB));
    return tooClose(fib, q) ? null : { q, fib };
  } catch {
    return null;
  }
}

function round({ q, fib }: Secret, dealt: number, theirs: boolean, random: Random): Round {
  const others = q.fibs.filter((f) => !twin(f, fib));
  // A near twin beats having too few answers.
  const rest = [...random.shuffle(others), ...q.fibs.filter((f) => !others.includes(f))];
  const options = random.shuffle([q.answer, fib, ...rest.slice(0, OPTIONS - 2)]);
  return {
    q,
    options,
    truth: options.indexOf(q.answer),
    fib: options.indexOf(fib),
    dealt,
    theirs,
    pick: null,
  };
}

const score = (rounds: Round[]) => rounds.filter((r) => r.pick === r.truth).length;

function current(s: State): Round {
  const r = s.rounds[s.at];
  if (!r) refuse('The questions are over');
  return r;
}
function writing(s: State): Question {
  if (s.at < s.rounds.length || !s.mine.length) refuse('Finish the questions first');
  return s.mine[0];
}

interface Shown {
  topic: string;
  ask: string;
  options: string[];
  told: { pick: number; truth: number; fib: number; theirs: boolean; note: string } | null;
}
interface Seen {
  at: number;
  /** Whether each answered question was right. */
  marks: boolean[];
  total: number;
  round: Shown | null;
  mine: { id: string; topic: string; ask: string; answer: string; also: string[] } | null;
  swap: boolean;
  fib: string | null;
  challenge: boolean;
  daily: boolean;
}

const show = (r: Round): Shown => ({
  topic: r.q.topic,
  ask: r.q.ask,
  options: r.options,
  told:
    r.pick === null
      ? null
      : { pick: r.pick, truth: r.truth, fib: r.fib, theirs: r.theirs, note: r.q.note },
});

export const game = defineGame({
  name: 'Fib Almanac',
  description: 'Spot the true answer to odd questions from history, then write a fib of your own.',
  daily: { distinct: 3 },
  data: ({ today, daily, day, keys, random }) =>
    today ?? (daily ? keys[dayNumber(day) % keys.length] : random.pick(keys)),

  setup({ content, dealt, personal, challenge, daily }): State {
    const rounds: Round[] = [];
    dealt.forEach((d, i) => {
      const got = readSecret(d);
      if (got && !rounds.some((r) => r.q.id === got.q.id))
        rounds.push(round(got, i, !d.example, personal));
    });
    const base = { rounds, at: 0, dealt: dealt.length, fib: null, over: false, daily };
    if (challenge && rounds.length) return { ...base, mine: [] };

    const left = personal
      .shuffle(readPool(content))
      .filter((q) => !rounds.some((r) => r.q.id === q.id));
    while (rounds.length < (challenge ? 1 : ROUNDS)) {
      const q = left.shift()!;
      rounds.push(round({ q, fib: personal.pick(q.fibs) }, -1, false, personal));
    }
    return { ...base, mine: challenge ? [] : left.slice(0, 2) };
  },

  moves: {
    guess(s, i: number) {
      const r = current(s);
      if (r.pick !== null) refuse('You already answered');
      if (!Number.isInteger(i) || i < 0 || i >= r.options.length) refuse('Pick one of the answers');
      r.pick = i;
      if (!s.mine.length) s.over = true;
    },
    pass(s) {
      const r = current(s);
      if (r.pick !== null) refuse('You already answered');
      r.pick = -1;
      if (!s.mine.length) s.over = true;
    },
    next(s) {
      if (current(s).pick === null) refuse('Pick an answer first');
      s.at++;
    },
    swap(s) {
      writing(s);
      if (s.mine.length < 2) refuse('You have used your swap');
      s.mine.shift();
    },
    write(s, raw: string) {
      const q = writing(s);
      const why = fibProblem(raw, q);
      if (why) refuse(why);
      s.fib = tidy(readText(raw, FIB));
      s.over = true;
    },
    skip(s) {
      writing(s);
      s.over = true;
    },
  },

  view(s, seat): Seen {
    const r = s.rounds[s.at];
    const q = !r && (seat !== null || s.over) ? s.mine[0] : undefined;
    return {
      at: s.at,
      marks: s.rounds.filter((x) => x.pick !== null).map((x) => x.pick === x.truth),
      total: s.rounds.length,
      round: r ? show(r) : null,
      mine: q
        ? { id: q.id, topic: q.topic, ask: q.ask, answer: q.answer, also: q.also ?? [] }
        : null,
      swap: !!q && s.mine.length > 1,
      fib: s.fib,
      challenge: !s.mine.length,
      daily: s.daily,
    };
  },

  end(s) {
    if (!s.over) return null;
    const n = score(s.rounds);
    if (!s.mine.length)
      return n
        ? { winners: [0], label: 'Found the truth' }
        : { winners: [], label: 'Missed the truth' };
    return { winners: [0], label: `Found ${n} of ${s.rounds.length} truths` };
  },

  bot(v, { random, content }) {
    if (v.round)
      return v.round.told ? ['next'] : ['guess', random.int(0, v.round.options.length - 1)];
    const q = v.mine && readPool(content).find((x) => x.id === v.mine!.id);
    const fib = q && random.shuffle(q.fibs).find((f) => !fibProblem(f, q));
    return fib ? ['write', fib] : ['skip'];
  },

  boards: {
    today: {
      title: "Today's fibs",
      period: 'day',
      when: (_, f) => f.daily,
      votes: {
        style: 'play',
        unit: 'fooled',
        ask: 'Which answer is true?',
        judging: { after: true },
      },
      entry: (s) => (s.fib ? entryOf({ q: s.mine[0], fib: s.fib }) : null),
      // Spread through the pool, which runs from easy to hard.
      examples: ({ content }) => {
        const pool = readPool(content);
        return Array.from({ length: 6 }, (_, i) => {
          const q = pool[Math.floor((i * pool.length) / 6)];
          return sampleOf({ q, fib: q.fibs[0] });
        });
      },
      deal: {
        count: ROUNDS,
        each: 1,
        secret: (s) => secretOf({ q: s.mine[0], fib: s.fib! }),
        group: (s) => s.mine[0].id,
        judge: (s) =>
          Array.from({ length: s.dealt }, (_, i) => {
            const r = s.rounds.find((x) => x.dealt === i);
            return r && r.pick !== null ? (r.pick === r.fib ? 1 : 0) : null;
          }),
      },
    },
  },
});

const LETTERS = 'ABCD';

function Mark({ kind }: { kind: 'yes' | 'no' }) {
  return (
    <svg className="f-mark" viewBox="0 0 16 16" aria-hidden="true">
      <path d={kind === 'yes' ? 'm3 8.5 3.2 3.2L13 4.5' : 'm4 4 8 8m0-8-8 8'} />
    </svg>
  );
}

function Progress({ marks, total, at }: { marks: boolean[]; total: number; at: number }) {
  return (
    <ol className="f-progress" aria-label="Progress">
      {Array.from({ length: total }, (_, i) => (
        <li
          key={i}
          data-mark={i < marks.length ? (marks[i] ? 'yes' : 'no') : undefined}
          data-now={i === at || undefined}
          aria-label={`Question ${i + 1}: ${i < marks.length ? (marks[i] ? 'found' : 'missed') : 'to come'}`}
        >
          {i < marks.length ? <Mark kind={marks[i] ? 'yes' : 'no'} /> : i + 1}
        </li>
      ))}
      <li className="f-last" data-now={at >= total || undefined}>
        Your fib
      </li>
    </ol>
  );
}

function verdict(t: NonNullable<Shown['told']>) {
  if (t.pick === t.truth) return "That's the truth!";
  if (t.pick < 0) return "Here's the truth.";
  return t.theirs && t.pick === t.fib ? "Another player's fib fooled you." : 'You fell for a fib.';
}

type Props = ViewProps<typeof game>;

function Guess({ s, r, move, live }: { s: Seen; r: Shown; move: Props['move']; live: boolean }) {
  const send = useSend();
  const t = r.told;
  const asking = live && !t;
  const guess = (i: number) => send(() => move('guess', i));
  const next = () => send(() => move('next'));
  useKeepFocus(live && `${s.at}${!!t}`);
  useKeys(
    live
      ? (k) => {
          if (t) {
            if (k !== 'Enter') return;
            next();
            return true;
          }
          const i = /^[1-4]$/.test(k)
            ? Number(k) - 1
            : k.length === 1
              ? LETTERS.indexOf(k.toUpperCase())
              : -1;
          if (i < 0 || i >= r.options.length) return;
          guess(i);
          return true;
        }
      : undefined,
  );
  return (
    <>
      <Heading kicker={r.topic} className="f-ask">
        {r.ask}
      </Heading>
      <fieldset key={s.at} className="f-options z-rise" aria-label="Answers">
        {r.options.map((o, i) => {
          const is = !t ? undefined : i === t.truth ? 'truth' : i === t.pick ? 'wrong' : 'fib';
          const tag = !t
            ? null
            : i === t.truth
              ? 'Truth'
              : t.theirs && i === t.fib
                ? "Player's fib"
                : i === t.pick
                  ? 'Fib'
                  : null;
          return (
            <button
              key={o}
              type="button"
              className="f-option"
              data-is={is}
              aria-disabled={!asking || undefined}
              onClick={() => asking && guess(i)}
              onKeyDown={(e) => {
                if (!t || !live || e.key !== 'Enter') return;
                e.preventDefault();
                if (!e.repeat) next();
              }}
            >
              <span className="f-letter" aria-hidden="true">
                {is === 'truth' ? (
                  <Mark kind="yes" />
                ) : is === 'wrong' ? (
                  <Mark kind="no" />
                ) : (
                  LETTERS[i]
                )}
              </span>
              <span className="f-words">{o}</span>
              {tag && <small>{tag}</small>}
            </button>
          );
        })}
      </fieldset>
      <Steady height={s.challenge ? undefined : 170} className="f-below">
        <div key={String(!!t)} className={t ? 'f-told z-rise' : 'f-told'}>
          <Status
            tone={t ? (t.pick === t.truth ? 'good' : t.pick < 0 ? undefined : 'bad') : undefined}
          >
            {t
              ? verdict(t)
              : s.challenge
                ? 'Which answer is true?'
                : 'One answer is true. The rest are fibs.'}
          </Status>
          {t && <Text className="f-note">{t.note}</Text>}
          {asking && (
            <ToolButton tool="reveal" onClick={() => send(() => move('pass'))}>
              Show me
            </ToolButton>
          )}
          {live && t && (
            <Button primary onClick={next}>
              {s.at < s.total - 1 ? 'Next question' : 'Write your fib'}
            </Button>
          )}
        </div>
      </Steady>
    </>
  );
}

function Write({
  s,
  q,
  move,
  live,
}: {
  s: Seen;
  q: NonNullable<Seen['mine']>;
  move: Props['move'];
  live: boolean;
}) {
  const [text, setText] = useDraft('', q.id, 'fib');
  const [error, setError] = useDraft<string | null>(null);
  const hint = useId();
  const box = useRef<HTMLDivElement>(null);
  const send = useSend((o) => {
    if (o.ok) setText('');
    else setError(o.reason);
  });
  const tip = coach(text, q);
  const fib = tidy(text);
  const submit = () => {
    if (live && tip.ok) send(() => move('write', text));
  };
  useEffect(() => {
    if (live && matchMedia('(pointer: fine)').matches)
      box.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [live, q.id]);

  return (
    <>
      <Heading
        kicker={`Your question · ${q.topic}`}
        detail={
          s.daily
            ? "Write a fake answer to fool tomorrow's players."
            : 'Write a believable fake answer.'
        }
        className="f-ask"
      >
        {q.ask}
      </Heading>
      <div className="f-desk" ref={box}>
        <div className="f-truth">
          <span className="f-letter" aria-hidden="true">
            <Mark kind="yes" />
          </span>
          <div>
            <small>The truth</small>
            <b>{q.answer}</b>
          </div>
        </div>
        <div className="f-write" data-bad={tip.bad || undefined}>
          <Field
            label="Your fib"
            value={text}
            maxLength={FIB.longest}
            placeholder="Make up an answer"
            disabled={!live}
            aria-describedby={hint}
            onChange={(v) => {
              setText(v);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
          />
          <span className="f-count" aria-hidden="true">
            {fib.length}/{FIB.longest}
          </span>
        </div>
        <div id={hint} className="f-tip">
          <Status error={!!error || tip.bad}>{error ?? tip.say}</Status>
        </div>
        <ul className="f-checks" aria-label="Fib check">
          <li data-on={tip.fresh || undefined}>
            <Mark kind="yes" /> Unlike the truth
          </li>
          <li data-on={tip.fits || undefined}>
            <Mark kind="yes" /> Blends in
          </li>
        </ul>
      </div>
      <Controls>
        {live && (
          <ToolButton tool="skip" onClick={() => send(() => move('skip'))}>
            Skip
          </ToolButton>
        )}
        {live && s.swap && (
          <ToolButton tool="reset" onClick={() => send(() => move('swap'))}>
            Swap question
          </ToolButton>
        )}
        {live && (
          <Button primary disabled={!tip.ok} onClick={submit}>
            {s.daily ? 'Send fib' : 'Finish'}
          </Button>
        )}
      </Controls>
    </>
  );
}

function Done({ s }: { s: Seen }) {
  return (
    <Column className="f-done z-rise">
      <Row className="f-marks">
        {s.marks.map((m, i) => (
          <span key={i} data-mark={m ? 'yes' : 'no'} role="img" aria-label={m ? 'Found' : 'Missed'}>
            <Mark kind={m ? 'yes' : 'no'} />
          </span>
        ))}
      </Row>
      {s.fib && s.mine ? (
        <>
          <Text look="quiet">{s.mine.ask}</Text>
          <div className="f-option" data-is="mine">
            <span className="f-words">{s.fib}</span>
            <small>Your fib</small>
          </div>
          <Text look="quiet">
            {s.daily
              ? 'Other players will try to spot it tomorrow.'
              : 'This was practice, so nobody else will see it.'}
          </Text>
        </>
      ) : (
        <Text look="quiet">No fib from you this time.</Text>
      )}
    </Column>
  );
}

export default function View({ state: s, move, myTurn, result }: Props) {
  const live = myTurn && !result;
  if (result && !s.challenge)
    return (
      <Board
        key="done"
        accent="lilac"
        width={480}
        fill={false}
        steady={false}
        className="fib-almanac"
      >
        <Done s={s} />
      </Board>
    );
  return (
    <Board
      key={s.round ? 'guess' : 'write'}
      accent="lilac"
      width={480}
      fill={false}
      className="fib-almanac"
    >
      {!s.challenge && <Progress marks={s.marks} total={s.total} at={s.at} />}
      {s.round ? (
        <Guess s={s} r={s.round} move={move} live={live} />
      ) : s.mine ? (
        <Write s={s} q={s.mine} move={move} live={live} />
      ) : (
        <Status>Writing a fib…</Status>
      )}
    </Board>
  );
}
