import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  cleanText,
  countOf,
  defineGame,
  Figure,
  Heading,
  Keypad,
  readText,
  refuse,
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
  bankSize,
  type Content,
  contentFor,
  entryOf,
  houseClue,
  isRight,
  type Outcome,
  PER_DAY,
  POINTS,
  practiceFor,
  RATINGS,
  readContent,
  readSecret,
  type Secret,
  worth,
} from './clues';
import { ANGLES, advise, CLUE, clueProblem, FEWEST, MOST, type Prompt, wordCount } from './words';
import './style.css';

const ROUNDS = 3;
const CHOICES = 3;

interface Round extends Secret {
  /** Place in the deal. */
  dealt: number;
  example: boolean;
  open: boolean;
  misses: string[];
  outcome: Outcome | null;
  rating: number;
}

interface State {
  rounds: Round[];
  dealt: number;
  at: number;
  challenge: boolean;
  daily: boolean;
  choices: Prompt[];
  mine: Secret | null;
  /** The built-in clue for the same word, shown after practice. */
  house: string[] | null;
  done: boolean;
}

const contentOf = ({ content, day, daily }: { content: unknown; day: string; daily: boolean }) => {
  const c = readContent(content, day);
  return daily ? c : practiceFor(day);
};

function current(s: State, solved = false): Round {
  const r = s.rounds[s.at];
  if (!r || s.done) refuse('There is no clue to solve');
  if (!solved && r.outcome) refuse('This clue is over');
  if (solved && !r.outcome) refuse('Finish this clue first');
  return r;
}

function finish(s: State, r: Round, outcome: Outcome) {
  r.outcome = outcome;
  r.open = true;
  if (s.challenge) s.done = true;
}

const writing = (s: State) => {
  if (s.challenge || s.done || s.at < s.rounds.length) refuse('Finish the clues first');
};

const solvedIn = (rounds: { outcome: Outcome | null }[]) =>
  rounds.filter((r) => r.outcome && r.outcome !== 'missed').length;
const scoreOf = (rounds: { outcome: Outcome | null }[]) =>
  rounds.reduce((n, r) => n + (r.outcome ? POINTS[r.outcome] : 0), 0);

const SPARE = [
  ['Everyone has met it, few stop to wonder', 'Think of the first thing that comes to mind'],
  ['A quiet riddle hiding in plain sight', 'You probably know exactly what this is'],
];

export const game = defineGame({
  name: 'Riddlewright',
  description: 'Solve two-part clues from other players, then write one of your own.',
  daily: { content: ({ day }) => contentFor(day), distinct: Math.floor(bankSize() / PER_DAY) },
  setup: (ctx): State => {
    const { dealt, personal, challenge, daily } = ctx;
    const rounds: Round[] = [];
    dealt.forEach((d, i) => {
      const secret = readSecret(d.secret, d.entry);
      if (secret)
        rounds.push({
          ...secret,
          dealt: i,
          example: d.example,
          open: false,
          misses: [],
          outcome: null,
          rating: 0,
        });
    });
    let choices: Prompt[] = [];
    if (!challenge) {
      const { words } = contentOf(ctx);
      const fresh = words.filter((w) => !rounds.some((r) => r.word === w.word));
      choices = personal.shuffle(fresh.length ? fresh : words).slice(0, CHOICES);
    }
    return {
      rounds,
      dealt: dealt.length,
      at: 0,
      challenge,
      daily,
      choices,
      mine: null,
      house: null,
      done: challenge && !rounds.length,
    };
  },
  moves: {
    guess(s, typed: string) {
      const r = current(s);
      const g = typeof typed === 'string' ? typed.toLowerCase() : '';
      if (!/^[a-z]+$/.test(g) || g.length !== r.word.length)
        refuse(`Guess a word of ${r.word.length} letters`);
      if (r.misses.includes(g)) refuse('You already tried that');
      if (isRight(g, r)) return finish(s, r, r.open ? 'late' : 'early');
      r.misses.push(g);
      if (r.open) finish(s, r, 'missed');
      else r.open = true;
    },
    open(s) {
      const r = current(s);
      if (r.open) refuse('Both halves are showing');
      r.open = true;
    },
    pass(s) {
      finish(s, current(s), 'missed');
    },
    rate(s, n: number) {
      const r = current(s, true);
      if (!Number.isInteger(n) || n < 1 || n > RATINGS.length) refuse('Pick a rating');
      r.rating = n;
      s.at++;
    },
    write(s, arg: { pick: number; clue: string[] }) {
      writing(s);
      const p = Number.isInteger(arg?.pick) ? s.choices[arg.pick] : undefined;
      if (!p) refuse('Pick one of your words');
      const why = clueProblem(arg.clue, p);
      if (why) refuse(why);
      s.mine = { word: p.word, also: p.also, clue: arg.clue.map((t) => readText(t, CLUE)) };
      if (!s.daily) s.house = houseClue(p.word)?.clue ?? null;
      s.done = true;
    },
    skip(s) {
      writing(s);
      s.done = true;
    },
  },
  view: (s, seat) => {
    const mine = seat !== null;
    const r = s.rounds[s.at];
    const show = (x: Round) => ({
      clue: x.open ? x.clue : [x.clue[0]],
      length: x.word.length,
      first: x.open ? x.word[0] : '',
      answer: x.outcome ? x.word : '',
      misses: x.misses,
      outcome: x.outcome,
      example: x.example,
    });
    return {
      at: s.at,
      total: s.rounds.length,
      challenge: s.challenge,
      past: s.rounds
        .filter((x) => x.outcome)
        .map((x) => ({ answer: x.word, outcome: x.outcome, rating: x.rating })),
      now: mine && r && (!s.done || s.challenge) ? show(r) : null,
      choices: mine && !s.done && s.at >= s.rounds.length ? s.choices : [],
      mine: mine && s.mine ? { word: s.mine.word, clue: s.mine.clue } : null,
      house: mine ? s.house : null,
      done: s.done,
    };
  },
  end: (s) => {
    if (!s.done) return null;
    const n = solvedIn(s.rounds);
    if (s.challenge) {
      const o = s.rounds[0]?.outcome;
      if (!o) return { winners: [], label: 'No clue to solve' };
      return o === 'missed'
        ? { winners: [], label: 'Stumped this time' }
        : { winners: [0], label: o === 'early' ? 'Solved on the sly half' : 'Solved' };
    }
    if (!s.rounds.length) return { winners: [0], label: s.mine ? 'Clue written' : 'No clue today' };
    return { winners: [0], label: `Solved ${n} of ${s.rounds.length}` };
  },
  bot: (v, { content, day, daily, random }) => {
    if (v.done) return null;
    const r = v.now;
    if (r) {
      if (r.outcome) return ['rate', random.int(1, 3)];
      const c: Content = contentOf({ content, day, daily });
      const known = c.examples.find((e) => e.clue[0] === r.clue[0]);
      if (!r.clue[1] && (!known || random.next() < 0.6)) return ['open'];
      return known ? ['guess', known.word] : ['pass'];
    }
    const p = v.choices[0];
    const options = [houseClue(p.word)?.clue, ...SPARE];
    const clue = options.find((o) => o && !clueProblem(o, p));
    return clue ? ['write', { pick: 0, clue }] : ['skip'];
  },
  boards: {
    today: {
      title: "Today's clues",
      period: 'day',
      when: (_, f) => f.daily,
      format: 'verse',
      votes: { style: 'play', range: [0, 5], judging: { after: true } },
      entry: (s) => s.mine && entryOf(s.mine),
      examples: (ctx) =>
        contentOf(ctx).examples.map((e) => ({ entry: entryOf(e), secret: e, group: e.word })),
      deal: {
        count: ROUNDS,
        each: 1,
        secret: (s) => s.mine,
        group: (s) => s.mine?.word ?? '',
        judge: (s) =>
          Array.from({ length: s.dealt }, (_, i) => {
            const r = s.rounds.find((x) => x.dealt === i);
            return r?.outcome && r.rating ? worth(r.outcome, r.rating) : null;
          }),
      },
    },
  },
});

const NAMES = ['Sly half', 'Plain half'];
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

function Letters({
  length,
  text,
  given = 0,
  tone,
  label,
}: {
  length: number;
  text: string;
  given?: number;
  tone?: 'good' | 'bad';
  label: string;
}) {
  return (
    <div
      className="r-letters"
      role="img"
      aria-label={label}
      data-tone={tone}
      style={{ '--n': length } as CSSProperties}
    >
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          data-given={i < given || undefined}
          data-full={text[i] ? true : undefined}
          data-next={(!tone && i === text.length) || undefined}
        >
          {text[i] && (
            <b key={text[i]} className="z-bump">
              {text[i].toUpperCase()}
            </b>
          )}
        </span>
      ))}
    </div>
  );
}

/** Three small marks for the ratings: a flat line, a wave, a spark. */
function Mark({ n }: { n: number }) {
  return (
    <svg className="r-mark" viewBox="0 0 32 32" aria-hidden="true">
      {n === 0 && <path d="M5 17h22" />}
      {n === 1 && <path d="M4 17c4-8 8-8 12 0s8 8 12 0" />}
      {n === 2 && (
        <path
          data-fill
          d="M16 3c1.5 8 5 11.5 13 13-8 1.5-11.5 5-13 13-1.5-8-5-11.5-13-13 8-1.5 11.5-5 13-13z"
        />
      )}
    </svg>
  );
}

function Half({ i, text }: { i: number; text: string }) {
  return (
    <div className="r-half">
      <span className="r-name">{NAMES[i]}</span>
      <p className="r-clue z-appear">{text}</p>
    </div>
  );
}

const verdict = (o: Outcome) =>
  o === 'early'
    ? 'Cracked it on the sly half! +2'
    : o === 'late'
      ? 'Solved with both halves. +1'
      : 'This one got away.';

type Props = ViewProps<typeof game>;
const UNTYPED = { stage: 1, text: '' };

function Solve({ state: s, move, myTurn, seq }: Props) {
  const r = s.now!;
  // The whole guess so far, so letters typed before opening carry over.
  const [typed, setTyped] = useDraft(UNTYPED, s.at);
  const carried =
    typed.stage === r.clue.length || (typed.stage === 1 && !r.misses.length && typed.text);
  const after = (t: string) => (carried && t.startsWith(r.first) ? t.slice(r.first.length) : '');
  const latest = useRef('');
  latest.current = after(typed.text);
  const [error, setError] = useDraft<string | null>(null);
  const send = useSend((o) => setError(o.ok ? null : o.reason));
  const live = myTurn && !s.done;
  const asking = live && !r.outcome;
  const rating = live && !!r.outcome;
  const open = r.clue.length > 1;
  const word = r.first + after(typed.text);

  const put = (t: string) => {
    latest.current = t;
    setTyped({ stage: r.clue.length, text: r.first + t });
    setError(null);
  };
  const key = (k: string) => {
    const t = latest.current;
    if (k === 'Backspace') put(t.slice(0, -1));
    else if (k === 'Enter') {
      const g = r.first + t;
      if (g.length < r.length) setError(`Fill in all ${r.length} letters`);
      else send(() => move('guess', g));
    } else if (r.first.length + t.length < r.length) put(t + k);
  };
  const rate = (n: number) => send(() => move('rate', n));
  useKeepFocus(rating && seq);
  useKeys(
    rating
      ? (k) => {
          const n = '123'.indexOf(k);
          if (k.length !== 1 || n < 0) return;
          rate(n + 1);
          return true;
        }
      : undefined,
  );

  const miss = r.misses[r.misses.length - 1];
  const status = r.outcome
    ? verdict(r.outcome)
    : miss
      ? `Not ${miss.toUpperCase()}. One more guess.`
      : open
        ? 'Both halves and the first letter. One guess.'
        : 'Guess now for 2 points, or open the plain half.';

  return (
    <Board accent="sand" width={500} className="riddlewright">
      {!s.challenge && (
        <div className="r-score">
          <span>
            Clue {s.at + 1} of {s.total}
          </span>
          <span className="r-steps" aria-hidden="true">
            {Array.from({ length: s.total }, (_, i) => (
              <i
                key={i}
                data-outcome={s.past[i]?.outcome ?? undefined}
                data-now={i === s.at || undefined}
              />
            ))}
          </span>
          <span key={scoreOf(s.past)} className="z-bump">
            {countOf(scoreOf(s.past), 'point')}
          </span>
        </div>
      )}
      <div className="r-card">
        <div key={s.at} className="r-halves">
          <Half i={0} text={r.clue[0]} />
          {open ? (
            <Half i={1} text={r.clue[1]} />
          ) : (
            <button
              type="button"
              className="r-half r-fold"
              disabled={!asking}
              onClick={() => send(() => move('open'))}
            >
              <span className="r-name">{NAMES[1]}</span>
              <span className="r-unfold">
                <Figure name="eye" size={26} />
                Open for a hint
              </span>
            </button>
          )}
        </div>
        <div className="r-answer">
          {r.outcome ? (
            <Letters
              key="done"
              length={r.length}
              text={r.answer}
              tone={r.outcome === 'missed' ? 'bad' : 'good'}
              label={`Answer: ${r.answer}`}
            />
          ) : (
            <div key={r.misses.length} className={miss ? 'r-shake z-shake' : 'r-shake'}>
              <Letters
                length={r.length}
                text={word}
                given={r.first.length}
                label={`${r.length} letters${word ? `: ${word}` : ''}`}
              />
            </div>
          )}
          <div className="r-meta">
            <span>
              {countOf(r.length, 'letter')}
              {r.example && !s.challenge ? ' · Example clue' : ''}
            </span>
            {asking && open && (
              <ToolButton tool="skip" onClick={() => send(() => move('pass'))}>
                Give up
              </ToolButton>
            )}
          </div>
        </div>
      </div>
      <Controls
        status={status}
        error={error}
        tone={r.outcome ? (r.outcome === 'missed' ? 'bad' : 'good') : undefined}
      />
      {!s.done && (
        <Steady height={176} className="r-dock">
          {asking && (
            <Keypad
              listen
              enter
              onKey={key}
              describe={(k) => (k === 'Enter' ? { content: 'Guess', label: 'Guess' } : undefined)}
            />
          )}
          {rating && (
            <div className="r-rate z-rise">
              <Heading>How was that clue?</Heading>
              <div className="r-ratings">
                {RATINGS.map((name, i) => (
                  <button key={name} type="button" onClick={() => rate(i + 1)}>
                    <Mark n={i} />
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Steady>
      )}
    </Board>
  );
}

const EMPTY = ['', ''];
const BLANK: { pick: number; drafts: Record<string, string[]> } = { pick: 0, drafts: {} };

function Write({ state: s, move, myTurn, daily }: Props) {
  const [kept, keep] = useDraft(BLANK, 'write', 'clue');
  const pick = s.choices[kept.pick] ? kept.pick : 0;
  const p = s.choices[pick];
  const draft = kept.drafts[pick] ?? EMPTY;
  const setPick = (i: number) => keep({ ...kept, pick: i });
  const setDraft = (d: string[]) => keep({ pick, drafts: { ...kept.drafts, [pick]: d } });
  const [angle, setAngle] = useState(p.word.length + p.word.charCodeAt(0));
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = useSend((o) => setError(o.ok ? null : o.reason));
  const boxes = useRef<(HTMLTextAreaElement | null)[]>([]);
  const help = advise(draft, p, angle);
  const ready = !clueProblem(draft, p);

  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) boxes.current[0]?.focus({ preventScroll: true });
  }, []);

  const submit = () => {
    if (ready && myTurn) send(() => move('write', { pick, clue: draft.map(cleanText) }));
  };
  const onKey = (i: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.repeat) return;
    if (i === 0 && !e.metaKey && !e.ctrlKey) boxes.current[1]?.focus();
    else submit();
  };

  return (
    <Board accent="sand" width={500} className="riddlewright">
      <Heading
        kicker={daily ? 'Your turn to write' : 'Practice writing'}
        detail="Tease with the sly half, then help with the plain one."
      >
        Write a clue
      </Heading>
      <fieldset className="r-words" aria-label="Secret word">
        {s.choices.map((c, i) => (
          <button
            key={c.word}
            type="button"
            aria-pressed={i === pick}
            onClick={() => {
              setPick(i);
              setError(null);
            }}
          >
            {cap(c.word)}
          </button>
        ))}
      </fieldset>
      <div className="r-card r-write">
        {NAMES.map((name, i) => {
          const n = wordCount(draft[i]);
          const fit =
            help.kind === 'stop' && help.at === i
              ? 'stop'
              : n > MOST
                ? 'stop'
                : n >= FEWEST
                  ? 'full'
                  : 'open';
          return (
            <label key={name} className="r-half" data-fit={fit}>
              <span className="r-top">
                <span className="r-name">{name}</span>
                <span className="r-count">
                  <span className="r-pips" aria-hidden="true">
                    {Array.from({ length: MOST }, (_, k) => (
                      <i key={k} data-on={k < n || undefined} data-need={k < FEWEST || undefined} />
                    ))}
                  </span>
                  <b>
                    {n}/{MOST}
                    <span className="z-hidden"> words</span>
                  </b>
                </span>
              </span>
              <textarea
                ref={(el) => {
                  boxes.current[i] = el;
                }}
                aria-label={name}
                aria-invalid={fit === 'stop' || undefined}
                rows={2}
                maxLength={CLUE.longest}
                value={draft[i]}
                placeholder={i ? 'Something clearer' : 'Something sly'}
                enterKeyHint={i ? 'done' : 'next'}
                autoComplete="off"
                disabled={!myTurn}
                onKeyDown={onKey(i)}
                onChange={(e) => {
                  const t = e.target.value.replace(/\n/g, ' ');
                  setDraft(draft.map((d, k) => (k === i ? t : d)));
                  setError(null);
                  setLeaving(false);
                }}
              />
            </label>
          );
        })}
      </div>
      <Controls
        height={150}
        status={leaving ? "Skip writing? You can't add a clue later." : help.text}
        error={error}
        tone={
          leaving || help.kind === 'warn'
            ? 'hold'
            : help.kind === 'stop'
              ? 'bad'
              : help.kind === 'ready'
                ? 'good'
                : undefined
        }
      >
        {leaving ? (
          <>
            <ToolButton onClick={() => setLeaving(false)}>Keep writing</ToolButton>
            <ToolButton tool="skip" onClick={() => send(() => move('skip'))}>
              Yes, skip
            </ToolButton>
          </>
        ) : (
          <div className="r-actions">
            <Button primary disabled={!ready || !myTurn} onClick={submit}>
              {daily ? 'Submit clue' : 'Finish clue'}
            </Button>
            <div className="r-tools">
              <ToolButton tool="skip" onClick={() => setLeaving(true)}>
                Skip writing
              </ToolButton>
              <ToolButton
                tool="hint"
                disabled={help.kind !== 'tip' || help.at !== 0}
                onClick={() => setAngle((angle + 1) % ANGLES.length)}
              >
                Another idea
              </ToolButton>
            </div>
          </div>
        )}
      </Controls>
    </Board>
  );
}

const HOW: Record<Outcome, string> = { early: 'Sly half', late: 'Both halves', missed: 'Missed' };

function Done({ state: s, daily }: Props) {
  return (
    <Board accent="sand" width={500} className="riddlewright">
      {s.past.length > 0 && (
        <ol className="r-recap" aria-label="Clues you played">
          {s.past.map((x, i) => (
            <li key={i} data-outcome={x.outcome}>
              <b>{cap(x.answer)}</b>
              <span>{HOW[x.outcome!]}</span>
            </li>
          ))}
        </ol>
      )}
      {s.mine && (
        <div className="r-card r-done">
          <span className="r-name">Your clue for {cap(s.mine.word)}</span>
          {s.mine.clue.map((t, i) => (
            <p key={i} className="r-clue">
              {t}
            </p>
          ))}
        </div>
      )}
      {s.mine && daily && <Text look="quiet">Other players get your clue tomorrow.</Text>}
      {s.house && (
        <div className="r-house">
          <span className="r-name">How we clued it</span>
          {s.house.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
      )}
      {!s.mine && !s.past.length && <Text look="quiet">There was no clue to play.</Text>}
    </Board>
  );
}

export default function View(props: Props) {
  const s = props.state;
  if (s.now) return <Solve key="solve" {...props} />;
  if (s.choices.length) return <Write key="write" {...props} />;
  return <Done key="done" {...props} />;
}
