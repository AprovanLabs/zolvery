import { type CSSProperties, useMemo, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  FASTEST_SOLVE,
  HintButton,
  refuse,
  solved,
  useDraft,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { draw, forDay, type Level } from './puzzles';
import {
  deadEnd,
  gathered,
  help,
  type Pegs,
  problem,
  replay,
  stranded,
  toOf,
  top,
  WIDEST,
} from './tower';
import './style.css';

interface State {
  start: Pegs;
  goal: number;
  /** A shortest solution. Its length is par. */
  known: number[];
  path: number[];
  hints: number;
}

export const game = defineGame({
  name: 'Wider Tower',
  description: 'Stack every disc on one peg. Each disc grows whenever you move it.',
  settings: {
    level: {
      type: 'choice',
      label: 'Difficulty',
      options: [
        { value: 'easy', label: 'Easy' },
        { value: 'medium', label: 'Medium' },
        { value: 'hard', label: 'Hard' },
      ],
      default: 'medium',
    },
  },
  daily: { optional: true, attempts: 1 },
  setup: ({ daily, day, settings, random }): State => ({
    ...(daily ? forDay(day) : draw(settings.level as Level, random)),
    path: [],
    hints: 0,
  }),
  moves: {
    shift(s, m: number) {
      const why = problem(replay(s.start, s.path), m);
      if (why) refuse(why);
      s.path = [...s.path, m];
    },
    undo(s) {
      if (!s.path.length) refuse('Nothing to undo');
      s.path = s.path.slice(0, -1);
    },
    clear(s) {
      if (!s.path.length) refuse('Nothing to undo');
      s.path = [];
    },
    hint(s) {
      s.path = help(s.start, s.goal, s.path, s.known);
      s.hints++;
    },
  },
  end: (s) =>
    gathered(replay(s.start, s.path), s.goal)
      ? solved(s.hints, `Solved in ${s.path.length} moves`)
      : null,
  bot: (s) => {
    const next = help(s.start, s.goal, s.path, s.known);
    const kept = next.length === s.path.length + 1;
    return kept ? ['shift', next[next.length - 1]] : ['undo'];
  },
  boards: { today: FASTEST_SOLVE },
});

const NAMES = ['Left', 'Middle', 'Right'];
const width = (d: number) => `${22 + ((d - 1) / (WIDEST - 1)) * 74}%`;

function Disc({ d, look }: { d: number; look?: string }) {
  return (
    <span
      className="w-disc"
      data-look={look}
      data-full={d >= WIDEST || undefined}
      style={{ width: width(d) }}
    >
      {d}
    </span>
  );
}

export default function View({ state, move, myTurn, result, daily }: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft(-1);
  const [error, setError] = useState('');
  const { start, goal, known, path } = state;
  const pegs = replay(start, path);
  const live = myTurn && !result;
  const par = known.length;
  const last = path.length ? path[path.length - 1] : -1;
  const count = start.reduce((n, p) => n + p.length, 0);
  const stuck = useMemo(
    () => live && path.length > 0 && deadEnd(replay(start, path), goal),
    [live, start, path, goal],
  );
  const from = live ? held : -1;
  const lifted = from >= 0 ? top(pegs[from]) : 0;

  const act = (go: Parameters<typeof send>[0]) => {
    setError('');
    send(go);
  };
  const press = (i: number) => {
    if (!live) return;
    setError('');
    if (from === i) return setHeld(-1);
    if (from >= 0) {
      const m = from * 3 + i;
      const why = problem(pegs, m);
      if (why) return setError(why);
      return act(() => move('shift', m));
    }
    const d = top(pegs[i]);
    if (!d) return setError('That peg is empty. Pick a disc first');
    if (d >= WIDEST) return setError(`A ${WIDEST} is too wide to move`);
    setHeld(i);
  };
  const undo = () => {
    if (live && path.length) act(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === '1' || k === '2' || k === '3') press(Number(k) - 1);
    else if (k === 'Escape' && from >= 0) {
      setHeld(-1);
      setError('');
    } else if (k === 'Backspace' || k === 'u' || k === 'z') undo();
    else return;
    return true;
  });

  let status = '';
  if (result) {
    const over = path.length - par;
    status = over > 0 ? `${over} over par.` : 'Right on par. Perfect!';
  } else if (live) {
    if (stuck)
      status = stranded(pegs, goal)
        ? `A ${WIDEST} is stranded off the goal. Undo to try again.`
        : 'Dead end. Undo to try another way.';
    else if (from >= 0) status = `Where should the ${lifted} go? It will grow to ${lifted + 1}.`;
    else if (last >= 0) {
      const d = top(pegs[toOf(last)]);
      status =
        d >= WIDEST ? `The 8 grew to ${WIDEST} and stays put.` : `The ${d - 1} grew to ${d}.`;
    } else
      status = `${daily ? "Today's tower. " : ''}Gather every disc on the flagged peg. Discs grow when moved.`;
  }

  return (
    <Board className="wider" width={480}>
      <div className="w-head">
        <div className="w-count" role="img" aria-label={`Moves ${path.length}`}>
          <span>Moves</span>
          <b>{path.length}</b>
        </div>
        <div className="w-count w-par" role="img" aria-label={`Par ${par}`}>
          <span>Par</span>
          <b>{par}</b>
        </div>
      </div>
      <fieldset
        className="w-pegs"
        aria-label="Pegs"
        style={{ '--w-rows': count + 1 } as CSSProperties}
      >
        {pegs.map((peg, i) => {
          const open = from >= 0 && from !== i && !problem(pegs, from * 3 + i);
          const discs = peg.length ? `discs ${peg.join(', ')} from the bottom` : 'empty';
          const label = `${NAMES[i]} peg${i === goal ? ', goal' : ''}: ${discs}${open ? `, drop here to make ${lifted + 1}` : ''}`;
          return (
            <button
              key={i}
              type="button"
              className="w-peg"
              aria-label={label}
              aria-pressed={from === i}
              aria-disabled={!live || undefined}
              data-goal={i === goal || undefined}
              data-open={open || undefined}
              data-shut={(from >= 0 && from !== i && !open) || undefined}
              data-done={result ? true : undefined}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                press(i);
              }}
            >
              <span className="w-flag" aria-hidden="true">
                {i === goal && (
                  <>
                    <svg viewBox="0 0 16 20" aria-hidden="true">
                      <path d="M2 19V2" />
                      <path className="w-cloth" d="M2 2h12l-3 4.5L14 11H2z" />
                    </svg>
                    Goal
                  </>
                )}
              </span>
              <span className="w-stack" aria-hidden="true">
                {open && <Disc d={lifted + 1} look="ghost" />}
                {peg
                  .map((d, j) => {
                    const isTop = j === peg.length - 1;
                    const look = !isTop
                      ? undefined
                      : from === i
                        ? 'held'
                        : last >= 0 && toOf(last) === i
                          ? 'grew'
                          : undefined;
                    return <Disc key={isTop ? `${j}-${path.length}` : j} d={d} look={look} />;
                  })
                  .reverse()}
              </span>
              <span className="w-base" aria-hidden="true" />
            </button>
          );
        })}
      </fieldset>
      <Controls status={status} error={error || null} hints={state.hints} className="w-controls">
        {live && (
          <>
            <Button disabled={!path.length} onClick={undo}>
              Undo
            </Button>
            <Button disabled={!path.length} onClick={() => act(() => move('clear'))}>
              Start over
            </Button>
            <HintButton onClick={() => act(() => move('hint'))}>Hint</HintButton>
          </>
        )}
      </Controls>
    </Board>
  );
}
