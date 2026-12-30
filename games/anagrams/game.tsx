import { useState } from 'react';
import {
  Badge,
  Board,
  Button,
  defineGame,
  Heading,
  LetterRack,
  Panel,
  Row,
  Seats,
  Status,
  seatColor,
  TableBar,
  useDraft,
  useKeepFocus,
  usePace,
  useSend,
  useSpelling,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  acting,
  type Claim,
  choose,
  claim,
  EACH,
  missed,
  next,
  outcome,
  POINTS,
  pass,
  points,
  problem,
  ROUNDS,
  roundScore,
  SHORTEST,
  start,
  starter,
  taken,
} from './words';
import './style.css';

export const game = defineGame({
  name: 'Anagrams',
  description: 'Take turns claiming words hidden in seven shared letters.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'short', label: '2 rounds' },
        { value: 'long', label: '4 rounds' },
      ],
      default: 'short',
    },
  },
  setup: ({ settings, random }) => start(ROUNDS[String(settings.length)] ?? 2, random),
  turn: acting,
  moves: {
    play(s, word: string, { seat }) {
      claim(s, seat, word);
    },
    pass(s, _, { seat }) {
      pass(s, seat);
    },
    next(s, both, { seat, random }) {
      next(s, seat, random, both);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => {
    if (s.done) return ['next'];
    const w = choose(s, strength, random);
    return w ? ['play', w] : ['pass'];
  },
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

const up = (w: string) => w.toUpperCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as Record<string, string>;

function Glyph({ d }: { d: string }) {
  return (
    <svg className="an-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const SHUFFLE =
  'M3 7h3.5c5 0 6 10 11 10H21M18 14l3 3-3 3M3 17h3.5c1.6 0 2.8-1 3.9-2.4M13.6 9.4C14.7 8 15.9 7 17.5 7H21M18 4l3 3-3 3';
const BACK = 'M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7zM12 9.5l5 5M17 9.5l-5 5';

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const { rack, round, sets, claims } = state;
  const table = useTable();
  const pace = usePace(claims, round, 650);
  const seen = claims.slice(0, pace.shown);
  const last: Claim | undefined = seen[seen.length - 1];
  const done = state.done && !pace.busy;
  const over = !!result && !pace.busy;
  const active = table.active && !pace.busy;
  const playing = active && !state.done;
  const mover = (starter(round) + seen.length) % 2;

  const [wrong, setError] = useState('');
  const [shakes, setShakes] = useState(0);
  const [asking, setAsking] = useDraft(false);
  const send = useSend((o) => {
    if (!o.ok) setError(o.reason);
  });
  useKeepFocus(active && done && 'next');

  const fail = (text: string) => {
    setError(text);
    setShakes((n) => n + 1);
  };
  const submit = (word: string) => {
    if (!playing) return;
    const why = problem(state, word);
    if (why) return fail(`${why}.`);
    spelling.clear();
    send(() => move('play', word));
  };
  // A word can be prepared while the other player thinks.
  const spelling = useSpelling(rack, {
    key: table.shared ? `${round}.${claims.length}` : round,
    listen: !state.done && !result && me !== null,
    onEnter: submit,
    onEdit: () => setError(''),
    onMiss: (l) => setError(`No ${l} left to use.`),
  });
  const { word } = spelling;
  const dup = word.length >= SHORTEST && taken(seen, word);

  const scores = state.scores.map((n, i) => n - roundScore(claims.slice(pace.shown), i));
  const told = (c: Claim) =>
    c.word
      ? `${table.say(c.seat, 'took', 'took')} ${up(c.word)} for ${points(c.word)}.`
      : `${table.say(c.seat, 'passed', 'passed')}.`;
  const left = EACH - seen.filter((c) => c.seat === mover).length;

  let hint: string;
  if (over && !state.done) hint = 'The game ended early.';
  else if (done) {
    const [a, b] = [roundScore(claims, 0), roundScore(claims, 1)];
    const lead = a > b ? 0 : 1;
    const how =
      a === b
        ? `Round ${round + 1} is tied.`
        : `${table.say(lead, 'take', 'takes')} round ${round + 1}, ${Math.max(a, b)} to ${Math.min(a, b)}.`;
    hint = active || over ? how : `Waiting for ${table.name(state.ready[0] ? 1 : 0)}…`;
  } else if (!playing) hint = `${table.name(mover)} is thinking…`;
  else if (wrong) hint = wrong;
  else if (asking)
    hint = last && !last.word ? 'Pass too and end the round?' : 'Pass this turn for no points?';
  else if (dup) hint = `${table.say(dup.seat, 'already took', 'already took')} ${up(word)}.`;
  else if (word)
    hint =
      word.length < SHORTEST
        ? 'Words need three letters or more.'
        : (last ? `${told(last)} ` : '') + `${up(word)} scores ${pts(points(word))}.`;
  else {
    const ask = left === 1 ? 'Your last word this round.' : 'Find a word.';
    const turn = table.shared
      ? `${table.turnOf(mover)} ${left === 1 ? 'Last word this round.' : 'Find a word.'}`
      : ask;
    hint = last
      ? `${told(last)} ${turn}`
      : `${table.turnOf(mover)} Claim a word of 3 or more letters.`;
  }

  const column = (seat: number) => {
    const mine = seen.filter((c) => c.seat === seat);
    return (
      <ol className="an-col" style={tint(seat)} aria-label={`${table.whose(seat)} words`}>
        {Array.from({ length: EACH }, (_, i) => {
          const c = mine[i];
          if (!c)
            return (
              <li
                key={i}
                data-open
                data-now={(!done && !over && mover === seat && i === mine.length) || undefined}
                aria-label="Open"
              />
            );
          return (
            <li
              key={i}
              className="z-appear"
              data-pass={!c.word || undefined}
              data-last={(c === last && !done) || undefined}
              aria-label={c.word ? `${up(c.word)}, ${pts(points(c.word))}` : 'Passed'}
            >
              <span>{c.word ? up(c.word) : 'Pass'}</span>
              <b>{points(c.word)}</b>
            </li>
          );
        })}
      </ol>
    );
  };

  const value = points(word);
  const skip = () => {
    setError('');
    if (!asking) return setAsking(true);
    spelling.clear();
    send(() => move('pass'));
  };

  return (
    <Board accent="lilac" width={600} className="anagrams">
      <Seats
        compact
        scores={scores}
        label="Scores"
        turn={pace.busy ? [mover] : done && !over ? [] : undefined}
      />
      <div className="an-claims">
        {column(0)}
        {column(1)}
      </div>

      {done ? (
        <Panel tone="accent" className="z-rise an-recap">
          <Heading kicker={`Round ${round + 1} of ${sets.length}`}>Words left behind</Heading>
          <div className="an-missed">
            {missed(state).map((w) => (
              <Badge key={w}>
                {up(w)} <small>{points(w)}</small>
              </Badge>
            ))}
          </div>
        </Panel>
      ) : (
        <Panel tone="accent" className="an-table">
          <TableBar>
            <span>
              Round {round + 1} of {sets.length}
            </span>
            <span>{left === 1 ? 'Last word' : `Word ${EACH - left + 1} of ${EACH}`}</span>
          </TableBar>
          {me === null || over ? (
            <LetterRack letters={rack} />
          ) : (
            <LetterRack
              spelling={spelling}
              tone={(wrong && word) || dup ? 'bad' : undefined}
              shake={shakes}
              placeholder={playing ? 'Tap or type letters' : 'Plan your next word'}
            />
          )}
        </Panel>
      )}

      <Status
        error={playing && !!wrong}
        tone={playing && asking && !wrong ? 'hold' : undefined}
        turn={playing && me}
        done={over && !state.done}
      >
        {hint}
      </Status>

      {done && !over && active && (
        <Button
          primary
          onClick={() => send(() => (table.shared ? move('next', true) : move('next')))}
        >
          Start round {round + 2}
        </Button>
      )}

      {!done && !over && me !== null && (
        <>
          <Row className="an-actions">
            {asking ? (
              <>
                <Button onClick={() => setAsking(false)}>Keep looking</Button>
                <Button primary onClick={skip}>
                  Yes, pass
                </Button>
              </>
            ) : (
              <>
                <Button disabled={!playing} onClick={skip}>
                  Pass
                </Button>
                <Button
                  aria-label="Shuffle"
                  title="Shuffle"
                  className="an-icon"
                  onClick={spelling.shuffle}
                >
                  <Glyph d={SHUFFLE} />
                </Button>
                <Button
                  aria-label="Clear"
                  title="Clear"
                  className="an-icon"
                  disabled={!word}
                  onClick={spelling.clear}
                >
                  <Glyph d={BACK} />
                </Button>
                <Button
                  primary
                  className="an-play"
                  disabled={!playing || !value || !!dup}
                  onClick={() => submit(word)}
                >
                  {value ? `Play +${value}` : 'Play'}
                </Button>
              </>
            )}
          </Row>
          <dl className="an-scale" aria-label="Points by word length">
            {[3, 4, 5, 6, 7].map((n) => (
              <div key={n} data-on={word.length === n || undefined}>
                <dt>{n} letters</dt>
                <dd>{POINTS[n]}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Board>
  );
}
