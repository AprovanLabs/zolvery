import { useRef, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Panel,
  puzzleBank,
  Row,
  Scorecard,
  SheetControls,
  SheetHeader,
  Stat,
  Stats,
  stepPuzzle,
  Tile,
  useKeys,
  useSteps,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  COUNT,
  calc,
  cleared,
  done,
  help,
  OPS,
  type Op,
  PER,
  type Puzzle,
  places,
  problem,
  ROUNDS,
  read,
  roundOf,
  SIGN,
  type Step,
  solveAll,
  stepsIn,
  why,
  written,
} from './sums';
import './style.css';

// `pnpm puzzles target-number` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Puzzle, Step>({
    name: 'Target Number',
    description: 'Combine all four numbers with simple arithmetic to hit the target.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read,
    solve: solveAll,
    problem,
    done,
    help,
  }),
);

const NAMES: Record<Op, string> = { '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide' };
const KEYS: Record<string, Op> = { '+': '+', '-': '-', '*': '*', x: '*', X: '*', '/': '/' };

const MARKS: Record<Op, string> = {
  '+': 'M12 5v14M5 12h14',
  '-': 'M5 12h14',
  '*': 'M7 7l10 10M17 7 7 17',
  '/': 'M5 12h14M12 6v.01M12 18v.01',
};

const whole = (numbers: number[], steps: Step[]) => written(numbers, steps).text.find(Boolean);

export default function View({ move, result }: ViewProps<typeof game>) {
  // Heard before the shared undo keys, so undo stays inside this round.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const r = roundOf(s);
  const got = cleared(s);
  const { numbers, target } = s.rounds[r];
  const mine = stepsIn(s, r);
  const at = places(numbers, mine);
  const { lines, text } = written(numbers, mine);
  const full = mine.length === PER;
  const left = at.find(Boolean) ?? 0;

  const mark = JSON.stringify(s.steps);
  const [pick, setPick] = useState<{ mark: string; a: number; op: Op | null }>({
    mark,
    a: -1,
    op: null,
  });
  const { a, op } = pick.mark === mark ? pick : { a: -1, op: null };
  const choose = (a: number, op: Op | null) => {
    play.say(null);
    setPick({ mark, a, op });
  };

  const press = (i: number) => {
    if (!live || full || !at[i]) return;
    if (i === a) return choose(-1, null);
    if (a < 0 || !op) return choose(i, null);
    let step: Step = [a, op, i];
    if (!calc(at[a], op, at[i])) {
      // Players who pick 3 − 8 mean 8 − 3.
      if (!calc(at[i], op, at[a])) {
        const [x, y] = at[a] > at[i] ? [at[a], at[i]] : [at[i], at[a]];
        return play.say(`${why(x, op, y)}.`);
      }
      step = [i, op, a];
    }
    setPick({ mark, a: -1, op: null });
    play.add(step);
  };
  const operate = (o: Op) => {
    if (!live || full) return;
    if (a < 0) return play.say('Pick a number first.');
    choose(a, o === op ? null : o);
  };
  const undo = () => {
    if (a >= 0) choose(-1, null);
    else if (play.now().length > r * PER) play.undo();
  };
  keys.current = (k) => {
    if (!live) return false;
    if (k === 'Backspace' || /^[uUzZ]$/.test(k)) undo();
    else if (k === 'Escape') choose(-1, null);
    else if (Object.hasOwn(KEYS, k)) operate(KEYS[k]);
    else return false;
    return true;
  };

  const cell = (i: number): Cell => {
    const v = at[i];
    if (!v) return { label: 'Empty place', empty: true, disabled: true };
    const made = text[i] !== String(numbers[i]);
    return {
      label: made ? `${v}, from ${text[i]}` : String(v),
      content: <span className={String(v).length > 2 ? 'n-long' : undefined}>{v}</span>,
      piece: `${r}:${text[i]}`,
      selected: live && i === a,
      tone: full ? (result ? 'good' : 'bad') : made ? 'accent' : undefined,
      disabled: full,
    };
  };

  let status = `Use all four numbers to make ${target}. Pick one to start.`;
  if (full) status = `That makes ${left}, not ${target}. Undo a step and try again.`;
  else if (a >= 0 && op) status = `${at[a]} ${SIGN[op]} … Pick the second number.`;
  else if (a >= 0) status = `Now pick what to do with ${at[a]}.`;
  else if (mine.length) status = 'Keep going until one number is left.';
  else if (r > 0) {
    const was = s.rounds[r - 1];
    status = `${whole(was.numbers, stepsIn(s, r - 1))} = ${was.target}. Now make ${target}.`;
  }

  const bar = {
    ...play,
    undo,
    clear: () => {
      choose(-1, null);
      play.keep(r * PER);
    },
    canUndo: mine.length > 0 || a >= 0,
    started: mine.length > 0,
  };

  return (
    <Board accent="clay" width={540} className="target">
      <SheetHeader sheet={bar} label="Targets" value={got} max={ROUNDS} figure="star" />
      {result ? (
        <Panel tone="accent" title="Your answers">
          <Scorecard
            rows={s.rounds.map((x, k) => {
              const sum = whole(x.numbers, stepsIn(s, k));
              return {
                label: <span className="n-sum">{sum}</span>,
                name: `${sum} = ${x.target}`,
                value: `= ${x.target}`,
              };
            })}
          />
        </Panel>
      ) : (
        <>
          <Stats className="n-goal">
            <Stat label={`Target ${r + 1} of ${ROUNDS}`} value={target} tone="accent" big />
          </Stats>
          <Grid
            columns={COUNT}
            rows={1}
            look="raised"
            gap={10}
            maxCell={122}
            aspect={1}
            label="Numbers"
            motion="place"
            cell={cell}
            onCell={live ? press : undefined}
          />
          <Row columns={4} className="n-ops">
            {OPS.map((o) => (
              <Tile
                key={o}
                label={NAMES[o]}
                selected={op === o}
                disabled={!live || full}
                onClick={() => operate(o)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={MARKS[o]} />
                </svg>
              </Tile>
            ))}
          </Row>
          <ol className="n-work" aria-label="Working">
            {Array.from({ length: PER }, (_, k) => (
              <li key={k} data-open={!lines[k] || undefined}>
                {lines[k] ?? (k === mine.length && a >= 0 ? `${at[a]} ${op ? SIGN[op] : ''}` : '')}
              </li>
            ))}
          </ol>
        </>
      )}
      <SheetControls sheet={bar} status={status} />
    </Board>
  );
}
