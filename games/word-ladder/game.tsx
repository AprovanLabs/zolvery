import { useRef, useState } from 'react';
import {
  Badge,
  Board,
  type Cell,
  defineGame,
  Grid,
  Keypad,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  useKeys,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { apart, done, help, type Puzzle, problem, top } from './ladder';
import { load, puzzles, solve, words } from './words';
import './style.css';

export const game = defineGame(
  stepPuzzle<Puzzle, string>({
    name: 'Word Ladder',
    description: 'Turn one word into another, changing a single letter at each step.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read: load,
    solve,
    problem: (s, step) => problem(words, s, step),
    done,
    help: (s) => help(words, s),
  }),
);

/** Rungs on screen while climbing. Older ones fold into a strip. */
const roomy = () => typeof matchMedia === 'function' && matchMedia('(min-width: 600px)').matches;

interface Draft {
  mark: string;
  /** Letters typed so far when spelling the whole word. */
  typed: string;
  /** The one place being changed, or -1. */
  spot: number;
  /** A letter tried in that place that didn't work. */
  put: string;
}
const blank = (mark: string): Draft => ({ mark, typed: '', spot: -1, put: '' });
const up = (w: string) => w.toUpperCase();
const steps = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;

export default function View({ move, result }: ViewProps<typeof game>) {
  // Letters are heard before the shared undo keys, so U and Z can be typed.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const n = s.from.length;
  const now = top(s);
  const mark = s.steps.join(' ');
  const [saved, save] = useState<Draft>(() => blank(mark));
  // Several keys can arrive before the next render.
  const latest = useRef(saved);
  const draft = saved.mark === mark ? saved : blank(mark);
  if (latest.current.mark !== mark) latest.current = draft;
  const set = (d: Draft) => {
    latest.current = d;
    save(d);
  };

  const swap = (spot: number, l: string) => now.slice(0, spot) + l + now.slice(spot + 1);
  const submit = (w: string) => {
    const why = problem(words, { ...s, steps: play.now() }, w);
    if (why) return play.say(`${why}.`);
    set(blank(mark));
    play.add(w);
  };

  const press = (key: string) => {
    if (!live) return;
    const d = latest.current;
    if (key === 'Enter') {
      return submit(d.spot < 0 ? d.typed : d.put ? swap(d.spot, d.put) : now);
    }
    play.say(null);
    if (key === 'Backspace') {
      if (d.put) set({ ...d, put: '' });
      else if (d.spot >= 0) set(blank(mark));
      else if (d.typed) set({ ...d, typed: d.typed.slice(0, -1) });
      else play.undo();
    } else if (key === 'Escape') set(blank(mark));
    else if (d.spot >= 0) {
      // Changing one picked letter plays the word at once.
      set({ ...d, put: key });
      submit(swap(d.spot, key));
    } else if (d.typed.length < n) set({ ...d, typed: d.typed + key });
  };
  keys.current = (k) => {
    if (!live) return false;
    if (/^[a-zA-Z]$/.test(k)) press(k.toLowerCase());
    else if (k === 'Enter' || k === 'Backspace' || k === 'Escape') press(k);
    else if ((k === 'ArrowLeft' || k === 'ArrowRight') && !latest.current.typed) {
      const at = latest.current.spot;
      const by = k === 'ArrowLeft' ? -1 : 1;
      play.say(null);
      set({ ...blank(mark), spot: at < 0 ? (by > 0 ? 0 : n - 1) : (at + by + n) % n });
    } else return false;
    return true;
  };

  const ladder = [s.from, ...s.steps];
  const count = s.steps.length;
  const over = !!result || done(s);
  const [wide] = useState(roomy);
  const space = Math.min(wide ? 4 : 3, Math.max(2, s.par));
  const hidden = over ? 0 : Math.max(0, ladder.length - (space - 1));
  const shown = ladder.slice(hidden);
  const input = over ? -1 : shown.length;
  const rows = over ? shown.length : space;
  const close = apart(now, s.to) === 1;

  const cell = (i: number): Cell => {
    const r = Math.floor(i / n);
    const c = i % n;
    if (r === input) {
      const one = draft.spot >= 0;
      const here = one && c === draft.spot;
      const l = one ? (here ? draft.put : now[c]) : draft.typed[c];
      return {
        label: `Letter ${c + 1}, ${l ? up(l) : `blank, was ${up(now[c])}`}`,
        content: <span className={l ? undefined : 'w-ghost'}>{up(l || now[c])}</span>,
        selected: here,
        tone: here && l ? 'bad' : l && l !== now[c] ? 'accent' : undefined,
        className: 'w-now',
        piece: false,
      };
    }
    if (r > input && !over) {
      return { label: 'Open rung', empty: true, disabled: true, className: 'w-open' };
    }
    const k = hidden + r;
    const w = ladder[k];
    const last = over && k === ladder.length - 1;
    const changed = k > 0 && w[c] !== ladder[k - 1][c];
    return {
      label: `${k ? `Step ${k}` : 'Start'}, ${up(w[c])}`,
      content: up(w[c]),
      tone: last ? 'good' : changed ? 'accent' : 'soft',
      won: last,
      disabled: true,
      piece: false,
    };
  };

  const tap = (i: number) => {
    if (Math.floor(i / n) !== input) return;
    const c = i % n;
    play.say(null);
    set(draft.spot === c ? blank(mark) : { ...blank(mark), spot: c });
  };

  let status = `Turn ${up(s.from)} into ${up(s.to)}. Tap a letter to change it, or type a whole word.`;
  if (draft.spot >= 0) status = `Pick a letter to replace ${up(now[draft.spot])}.`;
  else if (close) status = `${up(s.to)} is one letter away.`;
  else if (count) status = `${steps(count)} so far. Par is ${s.par}.`;

  const size = over ? 60 : wide ? 76 : 62;
  return (
    <Board accent="sky" width={540} className="ladder">
      <SheetHeader sheet={play} label="Steps" value={count} max={Math.max(s.par, count)} />
      <div className="w-climb">
        {hidden > 0 && (
          <p className="w-past">
            {(hidden > 5
              ? [ladder[0], '…', ...ladder.slice(hidden - 3, hidden)]
              : ladder.slice(0, hidden)
            )
              .map(up)
              .join(' › ')}
          </p>
        )}
        <Grid
          columns={n}
          rows={rows}
          look="tiles"
          gap={5}
          maxCell={size}
          aspect={1.4}
          label="Ladder"
          motion={false}
          cell={cell}
          onCell={live && !over ? tap : undefined}
          onKey={
            live && !over
              ? (k) => {
                  // Enter plays a typed word even while a cell has focus.
                  if (k === 'Enter') return latest.current.typed ? keys.current(k) : false;
                  return k.startsWith('Arrow') && !latest.current.typed ? keys.current(k) : false;
                }
              : undefined
          }
        />
        {!over && (
          <div className="w-goal" style={{ width: n * size + (n - 1) * 5 }}>
            <Grid
              columns={n}
              rows={1}
              look="tiles"
              gap={5}
              maxCell={size}
              aspect={1.4}
              label="Goal"
              motion={false}
              cell={(c) => ({
                label: `Goal, ${up(s.to[c])}`,
                content: up(s.to[c]),
                tone: 'ink',
                disabled: !close,
              })}
              onCell={live ? () => submit(s.to) : undefined}
            />
          </div>
        )}
      </div>
      {over && (
        <Badge tone={count <= s.par ? 'good' : 'soft'}>
          {steps(count)}, par {s.par}
        </Badge>
      )}
      <SheetControls sheet={play} status={status} />
      {live && !over && <Keypad enter onKey={press} />}
    </Board>
  );
}
