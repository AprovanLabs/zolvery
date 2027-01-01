import { type PointerEvent, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Choice,
  Controls,
  defineGame,
  Heading,
  refuse,
  Status,
  Steady,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { ASK, Detail, Drawing, grabbable, guessAt, plain, room } from './draw';
import {
  FIT,
  LEEWAY,
  MAX,
  MOST,
  makeRounds,
  missing,
  NEAR,
  off,
  points,
  ROUNDS,
  type Round,
} from './tasks';
import './style.css';

interface Done {
  guess: number;
  leeway: number;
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

const left = (done: Done[]) => done.reduce((n, d) => n - d.leeway, LEEWAY);
const earned = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);
const total = (done: Done[]) => earned(done) + left(done);

export const game = defineGame({
  name: 'Keen Eye',
  description:
    'Size the missing piece by eye: the last slice of a pie, the water a tank still needs. Spend your spare leeway wisely.',
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ random }): State => ({ rounds: makeRounds(random), at: 0, done: [] }),
  moves: {
    // Takes the guess and the leeway spent on it.
    fit(s, arg: number[]) {
      if (s.done.length > s.at) refuse('This round is over');
      const r = s.rounds[s.at];
      const [g, l] = Array.isArray(arg) ? arg : [Number.NaN, Number.NaN];
      if (!Number.isInteger(g) || g < r.min || g > r.max) refuse('Size your piece first');
      if (!Number.isInteger(l) || l < 0 || l > Math.min(MOST, left(s.done)))
        refuse('Not enough leeway');
      s.done.push({ guess: g, leeway: l, points: points(r, g, l) });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Size your piece first');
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
          label: `${total(s.done)} of ${MAX} (${s.done.map((d) => d.points).join(' · ')}${left(s.done) ? ` + ${left(s.done)} spare` : ''})`,
        }
      : null,
  bot(v, { random, strength }) {
    if (v.done.length > v.at) return ['next'];
    const r = v.round;
    const spread = strength === 'hard' ? 0.03 : strength === 'medium' ? 0.08 : 0.15;
    const g = Math.round(r.answer + (random.next() * 2 - 1) * spread * (r.max - r.min));
    return [
      'fit',
      [Math.max(r.min, Math.min(r.max, g)), strength === 'hard' ? 0 : Math.min(1, left(v.done))],
    ];
  },
  boards: {
    today: {
      title: "Today's best fits",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.done),
    },
  },
});

function verdict(r: Round, g: number): string {
  const d = off(r, g);
  const pct = (base: number) => Math.round((Math.abs(d) / base) * 100);
  if (d === 0 || (r.task !== 'pie' && r.task !== 'flock' && pct(missing(r)) === 0)) return 'Exact!';
  const more = d > 0;
  switch (r.task) {
    case 'pie':
      return `${Math.abs(d)}° too ${more ? 'big' : 'small'}.`;
    case 'tank':
      return `${Math.max(1, pct(r.whole))}% ${more ? 'over' : 'under'} the target.`;
    case 'flock':
      return `${Math.abs(d)} too ${more ? 'many' : 'few'}.`;
    case 'bridge':
    case 'trail':
      return `${Math.max(1, pct(r.whole))}% too ${more ? 'long' : 'short'}.`;
  }
}

const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

/** A button that keeps stepping while it is held down. */
function Nudge({ label, sign, onStep }: { label: string; sign: string; onStep: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const repeated = useRef(false);
  const step = useRef(onStep);
  step.current = onStep;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const again = (wait: number) => {
    timer.current = setTimeout(() => {
      repeated.current = true;
      step.current();
      again(70);
    }, wait);
  };
  return (
    <Button
      aria-label={label}
      onPointerDown={() => {
        repeated.current = false;
        stop();
        again(380);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (!repeated.current || e.detail === 0) step.current();
        repeated.current = false;
      }}
    >
      {sign}
    </Button>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [draft, setDraft] = useDraft<number | null>(null);
  const [spend, setSpend] = useDraft(0);
  const [widening, setWidening] = useState(false);
  const shownAt = result && back !== null ? back : s.at;
  const done = s.done[shownAt];
  const r = done?.round ?? s.round;
  const choosing = live && !done;
  const guess = done ? done.guess : (draft ?? r.start);
  const spare = left(s.done);
  const most = Math.min(MOST, spare);
  const leeway = done ? done.leeway : spend;
  const held = useRef(false);
  const latest = useRef(guess);
  latest.current = guess;

  const set = (v: number) => {
    const g = Math.max(r.min, Math.min(r.max, Math.round(v)));
    latest.current = g;
    setDraft(g);
  };
  const nudge = (k: number) => set(latest.current + k);
  const fit = () => choosing && draft !== null && send(() => move('fit', [draft, spend]));
  const next = () => send(() => move('next'));
  const cycle = () => {
    if (!most) return;
    setWidening(true);
    setSpend(spend >= most ? 0 : spend + 1);
  };

  useKeepFocus(live && seq);
  useKeys(
    live
      ? (k, e) => {
          if (k === 'Enter') {
            if (!choosing) next();
            else if (draft !== null) fit();
            else return;
            return true;
          }
          if (!choosing) return;
          const by = e.shiftKey ? 10 : 1;
          if (k === 'ArrowRight' || k === 'ArrowUp') nudge(by);
          else if (k === 'ArrowLeft' || k === 'ArrowDown') nudge(-by);
          else if (k === 'w' || k === 'W') cycle();
          else return;
          return true;
        }
      : undefined,
  );

  const spot = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * 320, ((e.clientY - box.top) / box.height) * 320];
  };
  const track = (e: PointerEvent<SVGSVGElement>) => {
    const v = guessAt(r, ...spot(e));
    if (v !== null) set(v);
  };
  const direct = choosing && r.task !== 'flock';
  const info = ASK[r.task];
  const big = r.task === 'flock' ? 1 : 2;
  const over = s.done.length >= ROUNDS;
  const share = Math.round(((guess - r.min) / (r.max - r.min)) * 100);
  const zoned = r.task !== 'flock';
  const said = done ? verdict(r, done.guess) : '';
  const outcome = done
    ? done.points === FIT
      ? 'It fits!'
      : done.points
        ? 'So close'
        : 'Missed'
    : '';
  const score = over ? `${total(s.done)} of ${MAX} points` : pts(earned(s.done));

  return (
    <Board accent="sky" width={440} className="judge">
      <Heading
        kicker={`Round ${shownAt + 1} of ${ROUNDS} · ${score}`}
        detail={done ? said : <Detail r={r} />}
      >
        {done ? outcome : info.ask}
      </Heading>
      <div className="j-stage z-grow">
        <svg
          key={shownAt}
          className="j-canvas"
          viewBox="0 0 320 320"
          data-task={r.task}
          data-live={direct || undefined}
          role="img"
          aria-label={done ? `${info.name}: ${said}` : `${info.name}. ${info.ask}. ${plain(r)}`}
          onPointerDown={(e) => {
            if (!direct || !grabbable(r, ...spot(e))) return;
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
          <Drawing r={r} guess={guess} leeway={leeway} shown={!!done} />
        </svg>
      </div>
      <Steady className="j-turn">
        {choosing && (
          <>
            <div className="j-answer">
              <p className="j-how">{info.how}</p>
              <div className="j-adjust">
                <Nudge label="Less" sign="−" onStep={() => nudge(-big)} />
                <input
                  type="range"
                  aria-label={info.slider}
                  aria-valuetext={`${share}%`}
                  min={r.min}
                  max={r.max}
                  value={guess}
                  onChange={(e) => set(Number(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && draft !== null) fit();
                    else if (e.shiftKey && e.key.startsWith('Arrow')) {
                      e.preventDefault();
                      nudge(e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 10 : -10);
                    } else if (e.key === 'w' || e.key === 'W') cycle();
                  }}
                />
                <Nudge label="More" sign="+" onStep={() => nudge(big)} />
              </div>
            </div>
            <div className="j-room-for">
              <div className="j-goal-line">
                <p>
                  {zoned && <i />}
                  <span>
                    <b>{pts(FIT)}</b> if off by {room(r, spend)} or less
                  </span>
                </p>
                {most > 0 && (
                  <button
                    type="button"
                    className="j-widen"
                    aria-expanded={widening}
                    onClick={() => setWidening(!widening)}
                  >
                    {spend ? `−${pts(spend)}` : 'More room'}
                  </button>
                )}
              </div>
              {widening && most > 0 && (
                <div className="j-more">
                  <Choice
                    label="Room for error this round"
                    value={spend}
                    onChange={setSpend}
                    options={Array.from({ length: most + 1 }, (_, l) => ({
                      value: l,
                      label: (
                        <>
                          ±{room(r, l)}
                          <small>{l ? `−${pts(l)}` : 'Free'}</small>
                        </>
                      ),
                    }))}
                  />
                  <p className="j-spare">
                    Spend spare points for more room for error. You have {spare} left, and each one
                    you keep adds to your final score.
                    {info.of && ` Percentages are of ${info.of}.`} A near miss earns {pts(NEAR)}.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
        {done && (
          <Status tone={done.points === FIT ? 'good' : done.points ? undefined : 'bad'}>
            {done.points === FIT
              ? `+${pts(done.points)}`
              : done.points
                ? `+${pts(NEAR)} for a near miss`
                : '+0 points'}
          </Status>
        )}
        {done && (
          <p className="j-key">
            <span>
              {zoned && <i />} {pts(FIT)} within {room(r, done.leeway)}
            </span>
            {said !== 'Exact!' &&
              (off(r, done.guess) > 0 ? (
                <span>
                  <i className="j-k-over" /> {info.miss[1]}
                </span>
              ) : (
                <span>
                  <i className="j-k-short" /> {info.miss[0]}
                </span>
              ))}
          </p>
        )}
      </Steady>
      <Controls>
        {choosing && (
          <Button primary disabled={draft === null} onClick={fit}>
            {info.go}
          </Button>
        )}
        {live && done && (
          <Button primary onClick={next}>
            Next round
          </Button>
        )}
      </Controls>
      {result && (
        <>
          <div className="j-back">
            {s.done.map((d, k) => (
              <Tile
                key={k}
                caption={ASK[d.round.task].name}
                label={`${ASK[d.round.task].name}, ${pts(d.points)}`}
                selected={k === shownAt}
                onClick={() => setBack(k)}
              >
                {d.points}
              </Tile>
            ))}
          </div>
          {spare > 0 && (
            <p className="j-key">
              Includes {spare} spare {spare === 1 ? 'point' : 'points'} you kept
            </p>
          )}
        </>
      )}
    </Board>
  );
}
