import { useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  refuse,
  Stat,
  Stats,
  ToolButton,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  find,
  LONGEST,
  nameOf,
  type Prompt,
  plain,
  points,
  ROUNDS,
  readPrompts,
  TRIES,
  tier,
} from './answers';
import './style.css';

// `pnpm puzzles past-the-obvious` writes one set of prompts per file in data/days.

interface Pick {
  name: string;
  points: number;
}
interface Done {
  ask: string;
  topic: string;
  scope: string;
  safe: Pick | null;
  bold: Pick | null;
  /** The bolder try that didn't count. */
  missed: string;
  points: number;
  count: number;
  common: Pick[];
  rare: Pick[];
}
interface State {
  at: number;
  ask: string;
  topic: string;
  scope: string;
  count: number;
  safe: Pick | null;
  misses: string[];
  /** Why the latest try didn't count. */
  note: string;
  done: Done[];
}

// Answers stay in the loaded content, so state holds nothing secret.
const shown = (p: Prompt) => ({
  ask: p.ask,
  topic: p.topic,
  scope: p.scope,
  count: p.answers.length,
});

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);
const pickOf = (p: Prompt, rank: number): Pick => ({
  name: nameOf(p.answers[rank] ?? p.also![rank - p.answers.length]),
  points: points(rank, p.answers.length),
});

function finish(s: State, p: Prompt, bold: Pick | null, missed = '') {
  const n = p.answers.length;
  const mine = [s.safe?.name, bold?.name];
  const others = p.answers.map((_, i) => pickOf(p, i)).filter((k) => !mine.includes(k.name));
  // A few rare answers, starting where full marks begin.
  const top = others.findIndex((k) => k.points >= 90);
  const from = Math.max(
    Math.min(2, others.length),
    Math.min(top < 0 ? others.length : top, others.length - 3),
  );
  const rare = others.slice(from, from + 3);
  s.done.push({
    ask: p.ask,
    topic: p.topic,
    scope: p.scope,
    safe: s.safe,
    bold,
    missed,
    points: Math.max(s.safe?.points ?? 0, bold?.points ?? 0),
    count: n,
    common: others.slice(0, 2),
    rare,
  });
  s.safe = null;
  s.misses = [];
  s.note = '';
}

const current = (s: State, content: unknown): Prompt => {
  if (s.done.length > s.at) refuse('This round is over');
  return (content as Prompt[])[s.at];
};

export const game = defineGame({
  name: 'Past the Obvious',
  description: 'Give a safe answer, then a bolder one. The rarer answer that fits wins the points.',
  daily: { optional: true, attempts: 1, distinct: 81 },
  data: ({ today, daily, day, keys, random }) =>
    today ?? (daily ? keys[dayNumber(day) % keys.length] : random.pick(keys)),
  setup: ({ content }): State => ({
    at: 0,
    ...shown(readPrompts(content)[0]),
    safe: null,
    misses: [],
    note: '',
    done: [],
  }),
  moves: {
    answer(s, typed: string, { content }) {
      const p = current(s, content);
      if (typeof typed !== 'string' || typed.length > LONGEST || !plain(typed))
        refuse('Type an answer');
      const said = typed.trim().replace(/\s+/g, ' ');
      if (s.misses.some((m) => plain(m) === plain(said))) refuse('You already tried that');
      const hit = find(p, said);
      if (hit.kind === 'hit') {
        const pick = pickOf(p, hit.rank);
        if (!s.safe) {
          s.safe = pick;
          s.misses = [];
          s.note = '';
          return;
        }
        if (pick.name === s.safe.name) refuse(`${pick.name} is already your safe answer`);
        finish(s, p, pick);
        return;
      }
      s.misses.push(said);
      s.note =
        hit.kind === 'other' ? `${hit.name} doesn't fit this one.` : `"${said}" isn't on our list.`;
      if (s.misses.length >= TRIES[s.safe ? 1 : 0]) finish(s, p, null, s.safe ? said : '');
    },
    pass(s, _, { content }) {
      finish(s, current(s, content), null);
    },
    next(s, _, { content }) {
      if (s.done.length <= s.at) refuse('Finish this round first');
      if (s.at >= ROUNDS - 1) refuse('That was the last round');
      s.at++;
      Object.assign(s, shown((content as Prompt[])[s.at]));
    },
  },
  end: (s) =>
    s.done.length >= ROUNDS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content, random }) {
    if (v.done.length > v.at) return ['next'];
    const list = (content as Prompt[])[v.at].answers.map(nameOf);
    const half = Math.floor(list.length / 2);
    return ['answer', list[v.safe ? random.int(half, list.length - 1) : random.int(0, half - 1)]];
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

function Slot({
  label,
  pick,
  empty,
  kept,
  live,
}: {
  label: string;
  pick: Pick | null;
  empty: string;
  kept?: boolean;
  live?: boolean;
}) {
  return (
    <div
      className="o-slot"
      data-empty={!pick || undefined}
      data-live={live || undefined}
      data-kept={kept || undefined}
    >
      <span className="o-label">
        {label}
        {kept && <em> · kept</em>}
      </span>
      {pick ? (
        <>
          <b className="o-name">{pick.name}</b>
          <span className="o-score">
            <b>{pick.points}</b> {tier(pick.points)}
          </span>
        </>
      ) : (
        <span className="o-empty">{empty}</span>
      )}
    </div>
  );
}

function Track({ safe, bold }: { safe: Pick | null; bold: Pick | null }) {
  const at = (p: Pick) => ({ left: `${((p.points - 10) / 90) * 100}%` });
  return (
    <div className="o-track" aria-hidden="true">
      <div className="o-rail">
        {safe && <i style={at(safe)}>1</i>}
        {bold && (
          <i data-bold style={at(bold)}>
            2
          </i>
        )}
      </div>
      <div className="o-ends">
        <span>Obvious</span>
        <span>Rare</span>
      </div>
    </div>
  );
}

function verdict(d: Done) {
  if (!d.safe) return 'No answer this round. +0';
  if (d.bold && d.bold.points > d.safe.points) return `Bolder paid off! +${d.points}`;
  if (d.bold) return `Your safe answer holds. +${d.points}`;
  if (d.missed) return `"${d.missed}" didn't count. You keep ${d.points}.`;
  return `You kept your safe answer. +${d.points}`;
}

const kept = (d: Done) => (d.bold && d.safe && d.bold.points > d.safe.points ? d.bold : d.safe);

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const [refused, setRefused] = useState<{ seq: number; why: string } | null>(null);
  const error = refused?.seq === seq ? refused.why : null;
  const send = useSend((o) => setRefused(o.ok ? null : { seq, why: o.reason }));
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const shownAt = result && back !== null ? back : s.at;
  const done = s.done[shownAt];
  const r = done ?? s;
  const asking = live && !done;
  const left = TRIES[s.safe ? 1 : 0] - s.misses.length;

  useEffect(() => {
    if (!asking) return;
    if (matchMedia('(pointer: fine)').matches) box.current?.focus({ preventScroll: true });
  }, [asking]);

  const submit = () => {
    const said = text.trim();
    if (!plain(said)) return;
    send(() =>
      move('answer', said).then((o) => {
        if (o.ok) setText('');
        return o;
      }),
    );
  };
  const pass = () => {
    setText('');
    send(() => move('pass'));
  };
  const next = () => send(() => move('next'));
  useKeepFocus(live && !!done && seq);
  useKeys(
    live && done
      ? (k) => {
          if (k !== 'Enter') return;
          next();
          return true;
        }
      : undefined,
  );

  const tries = left === 1 ? 'One try left.' : `${left} tries left.`;
  let status = '';
  if (done) status = verdict(done);
  else if (asking)
    status = s.note
      ? `${s.note} ${tries}`
      : s.safe
        ? 'Now go bolder. You keep whichever scores more.'
        : 'Start with an answer you are sure of.';

  const best = done && kept(done);
  return (
    <Board accent="lilac" width={540} className="past-the-obvious">
      <Stats>
        <Stat label="Round" value={`${shownAt + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <div className="o-head">
        <Heading kicker={r.topic}>{r.ask}</Heading>
        <p>
          {r.count} answers · {r.scope}
        </p>
      </div>
      <div key={shownAt} className="o-play">
        <div className="o-slots">
          <Slot
            label="1 · Safe"
            pick={done ? done.safe : s.safe}
            empty={done ? 'None' : 'Your first answer'}
            live={asking && !s.safe}
            kept={!!done?.safe && best === done.safe}
          />
          <Slot
            label="2 · Bolder"
            pick={done?.bold ?? null}
            empty={done ? (done.missed ? `${done.missed} (missed)` : 'Passed') : 'Something rarer'}
            live={asking && !!s.safe}
            kept={!!done?.bold && best === done.bold}
          />
        </div>
        <Track safe={done ? done.safe : s.safe} bold={done?.bold ?? null} />
        {asking && (
          <div className="o-form">
            <input
              ref={box}
              aria-label={s.safe ? 'Bolder answer' : 'Safe answer'}
              placeholder={s.safe ? 'A bolder answer' : 'A safe answer'}
              value={text}
              maxLength={LONGEST}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="words"
              spellCheck={false}
              enterKeyHint="go"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              onChange={(e) => {
                setText(e.target.value);
                setRefused(null);
              }}
            />
            <Button
              primary
              onClick={submit}
              disabled={!plain(text)}
              onMouseDown={(e) => e.preventDefault()}
            >
              Answer
            </Button>
          </div>
        )}
        {done && (
          <div className="o-more z-appear">
            <div>
              <span>Most expected</span>
              <ul>
                {done.common.map((k) => (
                  <li key={k.name}>
                    {k.name} <b>{k.points}</b>
                  </li>
                ))}
              </ul>
            </div>
            {done.rare.length > 0 && (
              <div>
                <span>Rarer picks</span>
                <ul>
                  {done.rare.map((k) => (
                    <li key={k.name}>
                      {k.name} <b>{k.points}</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
      <Controls
        status={status}
        error={asking ? error : null}
        tone={
          done
            ? done.bold && done.safe && done.bold.points > done.safe.points
              ? 'good'
              : done.safe
                ? undefined
                : 'bad'
            : s.note
              ? 'bad'
              : undefined
        }
      >
        {asking &&
          (s.safe ? (
            <Button onClick={pass}>Keep {s.safe.points} points</Button>
          ) : (
            <ToolButton tool="skip" onClick={pass}>
              Skip round
            </ToolButton>
          ))}
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {result && s.done.length > 1 && (
        <ol className="o-recap" aria-label="Your answers">
          {s.done.map((d, k) => (
            <li key={k}>
              <button type="button" aria-pressed={k === shownAt} onClick={() => setBack(k)}>
                <span>
                  <small>{d.ask}</small>
                  {kept(d)?.name ?? 'No answer'}
                </span>
                <b>{d.points}</b>
              </button>
            </li>
          ))}
        </ol>
      )}
    </Board>
  );
}
