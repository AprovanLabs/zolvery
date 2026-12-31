import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  Meter,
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
import { MISSES, MOST, ROUNDS, type Round, readRounds, SIZE, worth } from './pairs';
import './style.css';

// `pnpm puzzles fact-pairs` writes one game per file to data/<n>.json.
const GAMES = 240;

interface State {
  rounds: Round[];
  /** For each round, the pair shown in each row of the right column. */
  order: number[][];
  at: number;
  /** Points for each left item this round, or -1 while open. */
  got: number[];
  /** Wrong tries with each left item. */
  tried: number[];
  /** Wrong tries this round as [left, right]. */
  misses: [number, number][];
  last: { left: number; right: number; ok: boolean } | null;
  scores: number[];
}

interface Seen {
  at: number;
  title: string;
  sides: [string, string];
  left: string[];
  right: string[];
  /** The right row each left item is matched with, or -1. */
  match: number[];
  got: number[];
  misses: number;
  last: State['last'];
  scores: number[];
  titles: string[];
}

const sum = (l: number[]) => l.reduce((n, x) => n + Math.max(0, x), 0);
const over = (s: { at: number; scores: number[] }) => s.scores.length > s.at;
const fresh = () => Array<number>(SIZE).fill(-1);
const none = () => Array<number>(SIZE).fill(0);

function close(s: State) {
  s.got = s.got.map((g) => Math.max(0, g));
  s.scores.push(sum(s.got));
}

export const game = defineGame({
  name: 'Fact Pairs',
  description: 'Match each item with its partner across three short trivia topics.',
  daily: { optional: true, attempts: 1, distinct: GAMES },
  data: ({ daily, day, keys, random }) =>
    daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
  setup: ({ content, random }): State => {
    const rounds = readRounds(content).map((r) => ({ ...r, pairs: random.shuffle(r.pairs) }));
    const order = rounds.map(() => {
      const o = random.shuffle([0, 1, 2, 3, 4]);
      // Keep at most one partner straight across.
      while (o.filter((p, i) => p === i).length > 1) o.push(o.shift()!);
      return o;
    });
    return {
      rounds,
      order,
      at: 0,
      got: fresh(),
      tried: none(),
      misses: [],
      last: null,
      scores: [],
    };
  },
  moves: {
    pair(s, args: { left: number; right: number }) {
      if (over(s)) refuse('This round is over');
      const { left, right } = args ?? ({} as { left: number; right: number });
      const ok = (i: number) => Number.isInteger(i) && i >= 0 && i < SIZE;
      if (!ok(left) || !ok(right)) refuse('Choose one item from each side');
      const partner = s.order[s.at][right];
      if (s.got[left] >= 0 || s.got[partner] >= 0) refuse('That one is already matched');
      if (s.misses.some(([l, r]) => l === left && r === right))
        refuse('You already tried that pair');
      const hit = left === partner;
      s.last = { left, right, ok: hit };
      if (hit) {
        s.got[left] = worth(s.tried[left]);
        const open = s.got.flatMap((g, i) => (g < 0 ? [i] : []));
        if (open.length === 1) s.got[open[0]] = worth(s.tried[open[0]]);
        if (open.length <= 1) close(s);
      } else {
        s.tried[left]++;
        s.misses.push([left, right]);
        if (s.misses.length >= MISSES) close(s);
      }
    },
    next(s) {
      if (!over(s)) refuse('Finish this round first');
      s.at++;
      s.got = fresh();
      s.tried = none();
      s.misses = [];
      s.last = null;
    },
  },
  view(s): Seen {
    const r = s.rounds[s.at];
    const o = s.order[s.at];
    return {
      at: s.at,
      title: r.title,
      sides: r.sides,
      left: r.pairs.map((p) => p[0]),
      right: o.map((p) => r.pairs[p][1]),
      match: s.got.map((g, i) => (g >= 0 ? o.indexOf(i) : -1)),
      got: s.got,
      misses: s.misses.length,
      last: s.last,
      scores: s.scores,
      titles: s.rounds.slice(0, s.at + 1).map((x) => x.title),
    };
  },
  end: (s) => {
    if (s.scores.length < ROUNDS) return null;
    const n = sum(s.scores);
    return { winners: n ? [0] : [], label: `Scored ${n} of ${MOST}` };
  },
  bot(v, { content }) {
    if (over(v)) return ['next'];
    const left = v.got.indexOf(-1);
    const want = readRounds(content)[v.at].pairs.find((p) => p[0] === v.left[left])![1];
    return ['pair', { left, right: v.right.indexOf(want) }];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => sum(s.scores),
    },
  },
});

/** Lays matched partners beside their items and fills the gaps with the rest. */
function arrange(match: number[]): number[] {
  const rest = [0, 1, 2, 3, 4].filter((r) => !match.includes(r));
  return match.map((r) => (r >= 0 ? r : rest.shift()!));
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const done = over(s);
  const send = useSend();
  const [held, setHeld] = useDraft<{ side: 0 | 1; i: number } | null>(null);
  useKeepFocus(live && seq);
  const next = () => send(() => move('next'));
  useKeys(
    live && done
      ? (k) => {
          if (k !== 'Enter') return;
          next();
          return true;
        }
      : undefined,
  );

  const tap = (side: 0 | 1, i: number) => {
    if (!held || held.side === side) {
      setHeld(held && held.i === i ? null : { side, i });
      return;
    }
    const [left, right] = side === 0 ? [i, held.i] : [held.i, i];
    send(() => move('pair', { left, right }));
  };

  const rows = arrange(s.match);
  const total = sum(s.scores) + (done ? 0 : sum(s.got));
  const wrong = s.last && !s.last.ok && !done ? s.last : null;

  let status = held ? 'Now tap its partner.' : 'Tap an item, then its partner.';
  let tone: 'good' | 'bad' | undefined;
  if (done) {
    const n = s.scores[s.at];
    status =
      n === SIZE * 2
        ? 'Every pair on the first try! +10'
        : s.got.includes(0)
          ? `Three misses. Here are the pairs. +${n}`
          : `All matched. +${n}`;
    if (!s.got.includes(0)) tone = 'good';
  } else if (!held && wrong) {
    status = `${s.left[wrong.left]} doesn't go with ${s.right[wrong.right]}.`;
    tone = 'bad';
  } else if (!held && s.last?.ok) {
    status = `That's a pair! +${s.got[s.last.left]}`;
    tone = 'good';
  }

  const tile = (side: 0 | 1, row: number) => {
    const i = side === 0 ? row : rows[row];
    const text = side === 0 ? s.left[i] : s.right[i];
    const g = s.got[row];
    if (g >= 0)
      return (
        <div
          key={`${side}${i}`}
          className="fp-done z-appear"
          data-side={side}
          data-got={g ? 'yes' : 'no'}
        >
          <span>{text}</span>
          {side === 1 && <b>{g ? `+${g}` : '0'}</b>}
        </div>
      );
    const on = held?.side === side && held.i === i;
    const miss = !held && wrong && (side === 0 ? wrong.left : wrong.right) === i;
    return (
      <Tile
        key={`${side}${i}${miss ? seq : ''}`}
        className={`fp-tile${miss ? ' z-shake' : ''}`}
        selected={on}
        tone={miss ? 'bad' : undefined}
        onClick={live ? () => tap(side, i) : undefined}
      >
        {text}
      </Tile>
    );
  };

  return (
    <Board accent="sand" width={520} className="factpairs">
      <Stats>
        <Stat label="Topic" value={`${s.at + 1}/${ROUNDS}`} />
        <Stat
          label="Misses left"
          value={<Meter label="Misses left" hideLabel value={MISSES - s.misses} max={MISSES} />}
        />
        <Stat label="Score" value={total} />
      </Stats>
      <Heading>{s.title}</Heading>
      <div key={s.at} className="fp-grid z-grow">
        <span className="fp-side">{s.sides[0]}</span>
        <span className="fp-side">{s.sides[1]}</span>
        {s.left.map((_, row) => [tile(0, row), tile(1, row)])}
      </div>
      <Controls status={status} tone={tone}>
        {live && done && (
          <Button primary onClick={next}>
            Next topic
          </Button>
        )}
      </Controls>
      {result && s.scores.length > 1 && (
        <Row columns={3} className="fp-sum">
          {s.scores.map((n, k) => (
            <Tile key={k} caption={s.titles[k]} tone={n === SIZE * 2 ? 'good' : 'soft'}>
              {n}
            </Tile>
          ))}
        </Row>
      )}
    </Board>
  );
}
