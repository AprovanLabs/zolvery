import { Fragment, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  Row,
  refuse,
  Stat,
  Stats,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import facts from './facts.txt';
import {
  ask,
  best,
  dailyRounds,
  dice,
  FULL,
  makeRounds,
  OFFERED,
  PENALTY,
  points,
  ROUNDS,
  type Round,
  readRounds,
  readTopics,
  show,
  sides,
  skipped,
  type Topic,
} from './rounds';
import './style.css';

let known: Topic[] | null = null;
const topics = () => (known ??= readTopics(facts));

interface Done {
  pair: number[];
  points: number;
}

interface State {
  rounds: Round[];
  at: number;
  done: Done[];
}

interface Seen {
  at: number;
  topic: string;
  prompt: string;
  unit: string;
  target: number;
  names: string[];
  done: (Done & { round: Round })[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);
const isPick = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < OFFERED;

export const game = defineGame({
  name: 'Either Side',
  description:
    'Pick the two facts that fall just on either side of a target year, height, or size.',
  daily: {
    optional: true,
    attempts: 1,
    distinct: 365,
    content: ({ day }) => dailyRounds(topics(), dayNumber(day)),
  },
  setup: ({ content, random }): State => ({
    rounds:
      content !== null && content !== undefined
        ? readRounds(content)
        : makeRounds(topics(), dice(random.int(1, 2000000000))),
    at: 0,
    done: [],
  }),
  moves: {
    pick(s, pair: number[]) {
      if (s.done.length > s.at) refuse('This round is over');
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(isPick) || pair[0] === pair[1])
        refuse('Choose two different answers');
      s.done.push({ pair: [pair[0], pair[1]], points: points(s.rounds[s.at], pair[0], pair[1]) });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Finish this round first');
      if (s.at >= ROUNDS - 1) refuse('That was the last round');
      s.at++;
    },
  },
  view(s): Seen {
    const r = s.rounds[s.at];
    return {
      at: s.at,
      topic: r.topic,
      prompt: r.prompt,
      unit: r.unit,
      target: r.target,
      names: r.facts.map((f) => f.name),
      done: s.done.map((d, k) => ({ ...d, round: s.rounds[k] })),
    };
  },
  end: (s) =>
    s.done.length >= ROUNDS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content, random }) {
    if (v.done.length > v.at) return ['next'];
    // The bot recalls the facts as a well-read player would.
    let round: Round | undefined = content?.[v.at];
    if (!round) {
      const t = topics().find((x) => x.name === v.topic);
      const found = v.names.map((n) => t?.facts.find((f) => f.name === n));
      if (!found.every((f) => f)) return ['pick', random.shuffle([0, 1, 2, 3, 4, 5]).slice(0, 2)];
      round = { ...v, facts: found as Round['facts'] };
    }
    return ['pick', best(round)];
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

const NONE: number[] = [];

/** Heights and latitudes read best with the greatest on top. */
const downward = (unit: string) => unit === 'm' || unit === 'lat';

function verdict(r: Round, d: Done): string {
  const [a, b] = d.pair;
  const n = skipped(r, a, b);
  const [low, high] = sides(r.unit);
  if (n < 0)
    return `Both are ${r.facts[a].value < r.target ? low : high} ${show(r.unit, r.target)}. +0`;
  if (n === 0) return `Right on either side! +${FULL}`;
  return `${n === 1 ? 'One answer' : `${n} answers`} caught in between. +${d.points}`;
}

function Mark({ on }: { on: boolean }) {
  return (
    <svg className="e-mark" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1.5" y="1.5" width="17" height="17" rx="5" />
      {on && <path d="M6 10.5l2.8 2.8L14 7.5" />}
    </svg>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [pair, setPair] = useDraft(NONE);
  const shown = result && back !== null ? back : s.at;
  const done = s.done[shown];
  const r = done?.round ?? s;
  const choosing = live && !done;
  const target = show(r.unit, r.target);

  const toggle = (i: number) => {
    if (!choosing) return;
    if (pair.includes(i)) setPair(pair.filter((k) => k !== i));
    else setPair([...pair.slice(-1), i]);
  };
  const check = () => {
    if (choosing && pair.length === 2) send(() => move('pick', pair));
  };
  const next = () => send(() => move('next'));
  useKeepFocus(live && seq);
  useKeys(
    live
      ? (k) => {
          if (choosing && /^[1-6]$/.test(k)) {
            toggle(Number(k) - 1);
            return true;
          }
          if (choosing && k === 'Escape') {
            setPair(NONE);
            return true;
          }
          if (k === 'Enter') {
            if (!choosing) next();
            else if (pair.length === 2) check();
            else return;
            return true;
          }
        }
      : undefined,
  );

  let status = '';
  if (done) status = verdict(done.round, done);
  else if (choosing)
    status =
      pair.length === 2
        ? `Each answer caught between your two costs ${PENALTY}.`
        : pair.length
          ? 'Now pick one on the other side.'
          : `The closest pair scores ${FULL}.`;

  let list = s.names.map((_, i) => i);
  let ideal: number[] = [];
  let inside = (_: number) => false;
  if (done) {
    const f = done.round.facts;
    list = list.sort((a, b) => (f[a].value - f[b].value) * (downward(r.unit) ? -1 : 1));
    ideal = best(done.round);
    if (done.points > 0) {
      const [a, b] = done.pair.map((i) => f[i].value).sort((x, y) => x - y);
      inside = (i) => f[i].value > a && f[i].value < b;
    }
  }
  const split = done
    ? list.filter((i) => done.round.facts[i].value < r.target !== downward(r.unit)).length
    : -1;

  return (
    <Board accent="sea" width={520} className="either-side">
      <Stats>
        <Stat label="Round" value={`${shown + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <div className="e-head">
        <Heading kicker={r.prompt}>{target}</Heading>
        {!done && <p>{ask(r.unit)}</p>}
      </div>
      {done ? (
        <ol key={`d${shown}`} className="e-list z-grow" aria-label="Answers in order">
          {list.map((i, k) => {
            const f = done.round.facts[i];
            const mine = done.pair.includes(i);
            const top = ideal.includes(i);
            return (
              <Fragment key={i}>
                {k === split && (
                  <li className="e-line">
                    <span>{target}</span>
                  </li>
                )}
                <li
                  className="e-row z-rise"
                  style={{ animationDelay: `${k * 40}ms` }}
                  data-mine={mine || undefined}
                  data-best={top || undefined}
                  data-inside={inside(i) || undefined}
                >
                  <Mark on={mine} />
                  <span className="e-name">
                    {f.name}
                    {mine && <span className="e-hidden">, your pick</span>}
                  </span>
                  {top && !mine ? <small>Closest</small> : inside(i) && <small>−{PENALTY}</small>}
                  <b>{show(r.unit, f.value)}</b>
                </li>
              </Fragment>
            );
          })}
        </ol>
      ) : (
        <fieldset key={`c${shown}`} className="e-list z-grow" aria-label="Answers">
          {s.names.map((name, i) => {
            const on = pair.includes(i);
            return (
              <button
                key={i}
                type="button"
                className="e-row"
                aria-pressed={on}
                disabled={!choosing}
                onClick={() => toggle(i)}
                onKeyDown={(e) => {
                  // After choosing with the keys, Enter checks the pair.
                  if (e.key === 'Enter' && pair.length === 2) {
                    e.preventDefault();
                    if (!e.repeat) check();
                  }
                }}
              >
                <Mark on={on} />
                <span className="e-name">{name}</span>
              </button>
            );
          })}
        </fieldset>
      )}
      <Controls
        className={live ? 'e-controls' : undefined}
        status={status}
        tone={done && done.points === FULL ? 'good' : undefined}
      >
        {choosing && pair.length === 2 && (
          <Button primary onClick={check}>
            Check
          </Button>
        )}
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {result && s.done.length > 1 && (
        <Row columns={s.done.length} className="e-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={`Round ${k + 1}`}
              label={`Round ${k + 1}, ${d.points} points`}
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
