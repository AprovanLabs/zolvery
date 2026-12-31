import { type PointerEvent, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  Heading,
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
import { ASK, Drawing, guessAt } from './draw';
import { filled, makeRounds, miss, points, ROUNDS, type Round, TOP } from './tasks';
import './style.css';

interface Done {
  guess: number;
  points: number;
}
interface State {
  rounds: Round[];
  at: number;
  done: Done[];
}
interface Seen {
  at: number;
  round: Round;
  done: (Done & { round: Round })[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);
const MAX = ROUNDS * TOP;

export const game = defineGame({
  name: 'Judge by Eye',
  description: 'Match angles, halves, and counts by eye over four quick rounds.',
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ random }): State => ({ rounds: makeRounds(random), at: 0, done: [] }),
  moves: {
    guess(s, g: number) {
      if (s.done.length > s.at) refuse('This round is over');
      const r = s.rounds[s.at];
      if (!Number.isInteger(g) || g < r.min || g > r.max) refuse('Make a guess first');
      s.done.push({ guess: g, points: points(r, g) });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Make a guess first');
      if (s.at >= ROUNDS - 1) refuse('That was the last round');
      s.at++;
    },
  },
  view: (s): Seen => ({
    at: s.at,
    round: s.rounds[s.at],
    done: s.done.map((d, k) => ({ ...d, round: s.rounds[k] })),
  }),
  end: (s) =>
    s.done.length >= ROUNDS
      ? {
          winners: [0],
          label: `${total(s.done)} of ${MAX} (${s.done.map((d) => d.points).join(' · ')})`,
        }
      : null,
  bot(v, { random, strength }) {
    if (v.done.length > v.at) return ['next'];
    const r = v.round;
    const spread = strength === 'hard' ? 0.02 : strength === 'medium' ? 0.06 : 0.12;
    const g = Math.round(r.answer + (random.next() * 2 - 1) * spread * (r.max - r.min));
    return ['guess', Math.max(r.min, Math.min(r.max, g))];
  },
  boards: {
    today: {
      title: "Today's sharpest eyes",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.done),
    },
  },
});

const pct = (n: number) => `${Math.max(1, Math.round(n))}%`;

function verdict(r: Round, g: number): string {
  const d = g - r.answer;
  const m = miss(r, g);
  if (d === 0 || (r.task !== 'hinge' && r.task !== 'flock' && m < 0.5)) return 'Spot on!';
  switch (r.task) {
    case 'hinge':
      return `${Math.abs(d)}° too ${d > 0 ? 'wide' : 'narrow'}.`;
    case 'pour':
      return `You filled ${Math.round(filled(r.pts, g) * 100)}% of the jug.`;
    case 'flock':
      return `There were ${r.answer}. You had ${g}.`;
    case 'rope':
      return `${pct(m)} too ${d > 0 ? 'long' : 'short'}.`;
    case 'size':
      return `${pct(m)} too ${d > 0 ? 'big' : 'small'}.`;
    case 'balance':
      return `Too far ${d > 0 ? 'right' : 'left'}.`;
  }
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [draft, setDraft] = useDraft<number | null>(null);
  const shownAt = result && back !== null ? back : s.at;
  const done = s.done[shownAt];
  const r = done?.round ?? s.round;
  const choosing = live && !done;
  const guess = done ? done.guess : (draft ?? r.start);
  const held = useRef(false);
  const latest = useRef(guess);
  latest.current = guess;

  const set = (v: number) => {
    const g = Math.max(r.min, Math.min(r.max, Math.round(v)));
    latest.current = g;
    setDraft(g);
  };
  // Up means more, which for water is a smaller y.
  const sign = r.task === 'pour' ? -1 : 1;
  const level = sign > 0 ? guess - r.min : r.max - guess;
  const nudge = (k: number) => set(latest.current + k * r.step * sign);
  const lock = () => choosing && draft !== null && send(() => move('guess', draft));
  const next = () => send(() => move('next'));

  useKeepFocus(live && seq);
  useKeys(
    live
      ? (k, e) => {
          if (k === 'Enter') {
            if (!choosing) next();
            else if (draft !== null) lock();
            else return;
            return true;
          }
          if (!choosing) return;
          const by = e.shiftKey ? 10 : 1;
          if (k === 'ArrowRight' || k === 'ArrowUp') nudge(by);
          else if (k === 'ArrowLeft' || k === 'ArrowDown') nudge(-by);
          else return;
          return true;
        }
      : undefined,
  );

  const track = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const v = guessAt(
      r,
      ((e.clientX - box.left) / box.width) * 320,
      ((e.clientY - box.top) / box.height) * 320,
    );
    if (v !== null) set(v);
  };
  const direct = choosing && r.task !== 'flock';
  const info = ASK[r.task];

  return (
    <Board accent="lilac" width={440} className="judge">
      <Stats>
        <Stat label="Round" value={`${shownAt + 1}/${ROUNDS}`} />
        <Stat label="Score" value={`${total(s.done)}/${MAX}`} />
      </Stats>
      <Heading kicker={info.name}>{info.ask}</Heading>
      <svg
        key={shownAt}
        className="j-canvas"
        viewBox="0 0 320 320"
        data-task={r.task}
        data-live={direct || undefined}
        role="img"
        aria-label={done ? `${info.name}: ${verdict(r, done.guess)}` : info.ask}
        onPointerDown={(e) => {
          if (!direct) return;
          held.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          track(e);
        }}
        onPointerMove={(e) => direct && held.current && track(e)}
        onPointerUp={() => {
          held.current = false;
        }}
        onPointerCancel={() => {
          held.current = false;
        }}
      >
        <Drawing r={r} guess={guess} shown={!!done} />
      </svg>
      {choosing && (
        <div className="j-adjust">
          <Button aria-label="Less" onClick={() => nudge(r.task === 'flock' ? -1 : -2)}>
            −
          </Button>
          <input
            type="range"
            aria-label={info.ask}
            aria-valuetext={`${Math.round((level / (r.max - r.min)) * 100)}%`}
            min={0}
            max={r.max - r.min}
            value={level}
            onChange={(e) => {
              const v = Number(e.target.value);
              set(sign > 0 ? r.min + v : r.max - v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draft !== null) lock();
            }}
          />
          <Button aria-label="More" onClick={() => nudge(r.task === 'flock' ? 1 : 2)}>
            +
          </Button>
        </div>
      )}
      {done && r.task !== 'flock' && (
        <p className="j-key">
          <i /> The right answer
        </p>
      )}
      <Controls
        status={done ? `${verdict(r, done.guess)} +${done.points}` : choosing ? info.how : ''}
        tone={done ? (done.points >= 4 ? 'good' : done.points <= 1 ? 'bad' : undefined) : undefined}
      >
        {choosing && (
          <Button primary disabled={draft === null} onClick={lock}>
            Lock it in
          </Button>
        )}
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {result && (
        <div className="j-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={ASK[d.round.task].name}
              label={`${ASK[d.round.task].name}, ${d.points} points`}
              selected={k === shownAt}
              onClick={() => setBack(k)}
            >
              {d.points}
            </Tile>
          ))}
        </div>
      )}
    </Board>
  );
}
