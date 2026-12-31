import { useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Controls,
  defineGame,
  Figure,
  Grid,
  refuse,
  Stat,
  Stats,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { Animal, Print } from './art';
import {
  type Clue,
  LOOKS,
  N,
  night,
  PATHS,
  ROUNDS,
  type Round,
  RUNNERS,
  type Runner,
  suspects,
  tracks,
  where,
  wisest,
} from './laps';
import './style.css';

interface State {
  rounds: Round[];
  at: number;
  looks: Clue[][];
}
interface Seen {
  at: number;
  path: number;
  clues: Clue[];
  /** Points for each finished round. */
  scores: number[];
  caught: number[];
  /** Shown once the round is over. */
  runner: Runner | null;
}

const len = (r: Round) => PATHS[r.path].length;
const found = (l: readonly Clue[]) => l.length > 0 && l[l.length - 1].age === 0;
const over = (l: readonly Clue[]) => found(l) || l.length >= LOOKS;
export const points = (l: readonly Clue[]) => (found(l) ? LOOKS + 1 - l.length : 0);
const total = (s: State) => s.looks.reduce((n, l) => n + points(l), 0);
const turns = (n: number) => `${n} turn${n === 1 ? '' : 's'}`;

export const game = defineGame({
  name: 'Midnight Laps',
  description: 'Read the tracks on a garden path to catch whoever is sneaking laps after dark.',
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ random }): State => ({ rounds: night(random), at: 0, looks: [[], [], []] }),
  moves: {
    look(s, spot: number) {
      const r = s.rounds[s.at];
      const l = s.looks[s.at];
      if (over(l)) refuse('This round is over');
      if (!Number.isInteger(spot) || spot < 0 || spot >= len(r))
        refuse('Look somewhere on the path');
      l.push({ spot, t: l.length, age: tracks(r.runner, len(r), l.length, spot) });
    },
    next(s) {
      if (!over(s.looks[s.at])) refuse('Keep looking');
      if (s.at >= ROUNDS - 1) refuse('That was the last round');
      s.at++;
    },
  },
  view(s): Seen {
    const r = s.rounds[s.at];
    const done = s.looks.filter(over);
    return {
      at: s.at,
      path: r.path,
      clues: [r.first, ...s.looks[s.at]],
      scores: done.map(points),
      caught: done.map((l, i) => (found(l) ? s.rounds[i].runner.who : -1)),
      runner: over(s.looks[s.at]) ? r.runner : null,
    };
  },
  end(s) {
    if (!over(s.looks[ROUNDS - 1])) return null;
    const n = s.looks.filter(found).length;
    const marks = s.looks.map((l) => (found(l) ? String(l.length) : '×')).join(' ');
    return {
      winners: n ? [0] : [],
      label: `Caught ${n} of ${ROUNDS} for ${total(s)} point${total(s) === 1 ? '' : 's'} (${marks})`,
    };
  },
  bot(v, { random, strength }) {
    if (v.runner) return ['next'];
    const n = PATHS[v.path].length;
    if (strength === 'easy') return ['look', random.int(0, n - 1)];
    return ['look', wisest(n, v.clues, v.clues.length - 1)];
  },
  boards: {
    today: {
      title: "Tonight's catch",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: total,
    },
  },
});

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  useKeepFocus(live && seq);
  const path = PATHS[s.path];
  const n = path.length;
  const used = s.clues.length - 1;
  const done = !!s.runner;
  // While a finished round shows, time stands at the last look.
  const t = done ? used - 1 : used;
  const looking = live && !done;
  const [guess, setGuess] = useState(-1);
  const next = () => {
    setGuess(-1);
    send(() => move('next'));
  };
  const maybe = looking ? suspects(n, s.clues) : [];
  const fits = RUNNERS.map((_, i) => maybe.some((r) => r.who === i));
  const focus = looking && fits[guess] ? guess : -1;
  const could = new Set(
    maybe.filter((r) => focus < 0 || r.who === focus).map((r) => where(r, n, t)),
  );
  useKeys(
    live && done
      ? (k) => {
          if (k !== 'Enter') return;
          next();
          return true;
        }
      : undefined,
  );

  const latest = new Map<number, Clue>();
  for (const c of s.clues) latest.set(c.spot, c);
  const last = s.clues[used];
  const here = s.runner ? where(s.runner, n, t) : -1;
  const sum = s.scores.reduce((a, b) => a + b, 0);

  const cell = (i: number): Cell => {
    const spot = path.indexOf(i);
    if (spot < 0) {
      const deco = (i * 7 + s.path * 3) % 11;
      return {
        content:
          deco === 0 ? (
            <Figure name="tree" className="l-deco" />
          ) : deco === 5 ? (
            <Figure name="flower" className="l-deco" color="var(--z-paper)" />
          ) : null,
        label: 'Lawn',
        className: 'l-lawn',
        disabled: true,
        piece: false,
      };
    }
    const c = latest.get(spot);
    const age = c && c.age > 0 ? c.age + t - c.t : -1;
    const name = `Path spot ${spot + 1}`;
    if (spot === here)
      return {
        content: (
          <span className="l-mark">
            <Animal who={s.runner!.who} />
          </span>
        ),
        label: `${name}, the ${RUNNERS[s.runner!.who].name.toLowerCase()}`,
        className: 'l-spot l-here',
        tone: found(s.clues) ? 'good' : 'bad',
        piece: false,
      };
    if (done && s.runner) {
      const a = tracks(s.runner, n, t, spot);
      return {
        content:
          a > 0 ? (
            <span className="l-age" data-old>
              {a}
            </span>
          ) : null,
        label: a > 0 ? `${name}, passed ${turns(a)} ago` : name,
        className: 'l-spot',
        piece: false,
      };
    }
    const open = could.has(spot);
    const empty = !!c && age < 0 && c === last;
    return {
      content:
        age > 0 ? (
          <span className="l-age" key={`${c!.t}`}>
            <Print />
            <b>{age}</b>
          </span>
        ) : open ? (
          <span className="l-mark">{focus >= 0 ? <Animal who={focus} /> : '?'}</span>
        ) : empty ? (
          <span className="l-none" />
        ) : null,
      label: `${name}${age > 0 ? `, tracks from ${turns(age)} ago` : empty ? ', no tracks' : ''}${open ? ', could be here' : ''}${looking ? ', look here' : ''}`,
      className: `l-spot${!open && age < 0 && !empty ? ' l-bare' : ''}${open ? ' l-could' : ''}${open && focus >= 0 ? ' l-ghost' : ''}`,
      last: !!c && c === last && used > 0,
      piece: false,
    };
  };

  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (s.runner) {
    const who = RUNNERS[s.runner.who].name.toLowerCase();
    if (found(s.clues)) {
      status = `Caught the ${who} in ${used} look${used === 1 ? '' : 's'}! +${s.scores[s.at]}`;
      tone = 'good';
    } else {
      status = `It was the ${who} all along.`;
      tone = 'bad';
    }
  } else if (live) {
    const left = could.size === 1 ? 'Only one spot fits now.' : `${could.size} spots fit.`;
    if (focus >= 0)
      status = `If it's the ${RUNNERS[focus].name.toLowerCase()}, it's on ${could.size === 1 ? 'this spot' : `one of these ${could.size} spots`}.`;
    else if (!used)
      status = `Someone left these tracks ${turns(last.age)} ago. Look where they could be now.`;
    else if (last.age > 0)
      status = `Missed! Those tracks are ${turns(last.age + 1)} old now. ${left}`;
    else status = `No tracks there, and they've moved on. ${left}`;
  }

  const trail = s.runner
    ? Array.from({ length: Math.min(n - 1, RUNNERS[s.runner.who].pace * 3 + 1) }, (_, k) => k)
        .reverse()
        .map((k) => path[(((here - s.runner!.way * k) % n) + n) % n])
    : null;

  return (
    <Board accent="lilac" width={440} className="laps">
      <Stats>
        <Stat label="Points" value={sum} />
        <Stat label="Round" value={`${s.at + 1}/${ROUNDS}`} />
        <Stat label="Looks left" value={LOOKS - used} />
      </Stats>
      <ul className="l-cast" aria-label="Who it could be">
        {RUNNERS.map((r, i) => (
          <li key={r.name}>
            <button
              type="button"
              data-on={s.runner?.who === i || undefined}
              data-off={(s.runner ? s.runner.who !== i : looking && !fits[i]) || undefined}
              aria-pressed={looking ? focus === i : undefined}
              disabled={!looking || !fits[i]}
              onClick={() => setGuess(focus === i ? -1 : i)}
            >
              <Animal who={i} />
              <span>
                <b>{r.name}</b>
                {looking && !fits[i] ? 'ruled out' : `${r.pace} step${r.pace > 1 ? 's' : ''}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Grid
        columns={N}
        label="Garden path"
        maxCell={64}
        motion={false}
        className="l-yard"
        cell={cell}
        trail={[
          { cells: [...path, path[0]], color: 'var(--z-used)', width: 0.5 },
          ...(trail ? [{ cells: trail, color: 'var(--z-accent)', width: 0.4 }] : []),
        ]}
        onCell={
          looking
            ? (i) => {
                setGuess(-1);
                send(() => move('look', path.indexOf(i)));
              }
            : undefined
        }
      />
      <Controls status={status} tone={tone}>
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
    </Board>
  );
}
