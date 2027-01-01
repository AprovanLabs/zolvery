import { type ReactNode, useRef, useState } from 'react';
import type { Outcome, Strength } from '../api';
import {
  editSteps,
  fillSheet,
  fillsBetween,
  type Sheet,
  type SheetFill,
  type SheetWrite,
  type StepEdit,
  type Steps,
  sharedSteps,
} from '../play/sheet';
import { useMatch } from '../view/context';
import type { FigureName } from './figure';
import { useKeepFocus, useKeys } from './keys';
import { Meter } from './pieces';
import { Controls, HintButton, ToolButton, useEdits } from './puzzle';

export interface SheetOptions<V extends Sheet> {
  /** The same `write` the rules use. */
  write?: SheetWrite<V>;
  /** What a check counts when it reports mistakes, such as `{ one: 'domino', many: 'dominoes', cells: 2 }`. */
  unit?: { one: string; many: string; cells?: number };
}

export interface SheetPlay<V extends Sheet> {
  /** The sheet with every fill applied, including those on their way. */
  state: V;
  /** True while the player may fill cells. */
  live: boolean;
  /** Fills cells as one step that undo takes back. Fills in the same `stroke` join one step. */
  fill(fills: SheetFill[], stroke?: number): void;
  /** A cell's value, counting fills made since the last render. */
  at(cell: number): number;
  undo(): void;
  clear(): void;
  check(): void;
  hint(): void;
  canUndo: boolean;
  /** True once the player has filled a cell. */
  started: boolean;
  isFixed(cell: number): boolean;
  /** True when a check found this cell wrong. */
  isWrong(cell: number): boolean;
  /** Says why a press did nothing. The next fill clears it. */
  say(error: string | null): void;
  error: string | null;
  /** What the latest check found, until the sheet changes. */
  news: string | null;
  /** Whether `news` is good or bad. */
  tone?: 'good' | 'bad';
}

const KEPT = 200;

/** Whether the player may act, and the undo keys, for either kind of puzzle. */
function usePlay(undo: () => void, keys: RegExp) {
  const match = useMatch();
  const live = match.me !== null && match.turn.includes(match.me) && !match.result;
  useKeepFocus(live && match.seq);
  useKeys(
    live
      ? (k) => {
          if (!keys.test(k)) return;
          undo();
          return true;
        }
      : undefined,
  );
  return live;
}
const NAMES: Record<Strength, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/**
 * Plays a `sheetPuzzle`. Pass the view's `move`. Fills show at once, and U or
 * Z undoes. Draw the buttons with `<SheetControls>`.
 */
export function useSheet<V extends Sheet>(
  move: (name: any, ...args: any[]) => Promise<Outcome>,
  { write, unit = { one: 'cell', many: 'cells' } }: SheetOptions<V> = {},
): SheetPlay<V> {
  const live = usePlay(() => undo(), /^[uUzZ]$/);
  const apply = (s: V, f: SheetFill) => fillSheet(s, [f], write);
  const edits = useEdits<V, SheetFill>(apply, (list) => move('fill', list), 40);
  const s = edits.state;
  const [past, setPast] = useState<{ back: SheetFill[]; stroke?: number }[]>([]);
  const [error, say] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ cells: string; hints: number } | null>(null);
  // Several fills can arrive before the next render.
  const now = useRef(s.cells);
  now.current = s.cells;
  const steps = useRef(past);
  steps.current = past;
  const keep = (list: typeof past) => {
    steps.current = list;
    setPast(list);
  };

  const fixed = new Set(s.fixed ?? []);
  const wrong = new Set(s.wrong);

  const send = (fills: SheetFill[]) => {
    const before = now.current;
    now.current = fillSheet({ ...s, cells: before }, fills, write).cells;
    edits.add(...fills);
    return fillsBetween(now.current, before);
  };
  const fill = (fills: SheetFill[], stroke?: number) => {
    if (!live) return;
    const list = fills.filter(([i, v]) => !fixed.has(i) && now.current[i] !== v);
    say(null);
    if (!list.length) return;
    const back = send(list);
    if (!back.length) return;
    const all = steps.current;
    const last = all[all.length - 1];
    if (stroke !== undefined && last?.stroke === stroke) {
      const seen = new Set(last.back.map(([i]) => i));
      const joined = [...last.back, ...back.filter(([i]) => !seen.has(i))];
      keep([...all.slice(0, -1), { back: joined, stroke }]);
    } else keep([...all.slice(-KEPT), { back, stroke }]);
  };
  const undo = () => {
    const all = steps.current;
    const last = all[all.length - 1];
    if (!live || !last) return;
    say(null);
    keep(all.slice(0, -1));
    send(last.back);
  };

  let news: string | null = null;
  if (checked && checked.hints === s.hints && checked.cells === s.cells.join()) {
    const n = Math.ceil(s.wrong.length / (unit.cells ?? 1));
    news = n
      ? `${n} ${n === 1 ? `${unit.one} is` : `${unit.many} are`} wrong.`
      : 'No mistakes so far.';
  }

  return {
    state: s,
    live,
    fill,
    at: (i) => now.current[i],
    undo,
    clear: () => fill(now.current.map((_, i): SheetFill => [i, 0])),
    check() {
      say(null);
      const cells = now.current.join();
      const hints = s.hints + 1;
      void edits.after(() => move('check')).then((out) => out.ok && setChecked({ cells, hints }));
    },
    hint() {
      say(null);
      keep([]);
      void edits.after(() => move('hint'));
    },
    canUndo: past.length > 0,
    started: s.cells.some((v, i) => v !== 0 && !fixed.has(i)),
    isFixed: (i) => fixed.has(i),
    isWrong: (i) => wrong.has(i),
    say,
    error,
    news,
    tone: news ? (s.wrong.length ? 'bad' : 'good') : undefined,
  };
}

/** What `SheetHeader` and `SheetControls` need from `useSheet` or `useSteps`. */
export interface SheetBar {
  state: Pick<Sheet, 'hints' | 'level'> & Partial<Pick<Sheet, 'cells' | 'fixed'>>;
  live: boolean;
  undo(): void;
  clear(): void;
  check?(): void;
  hint(): void;
  canUndo: boolean;
  started: boolean;
  error: string | null;
  news: string | null;
  /** Whether `news` is good or bad. */
  tone?: 'good' | 'bad';
}

export interface StepsPlay<V extends Steps> extends SheetBar {
  /** The puzzle with every step applied, including those on their way. */
  state: V;
  /** The steps taken, counting those made since the last render. */
  now(): V['steps'];
  /** Adds steps. */
  add(...steps: V['steps']): void;
  /** Goes back to the first `count` steps. */
  keep(count: number): void;
  /** Replaces the steps taken. */
  set(steps: V['steps']): void;
  /** Settles for the solve reached, in a puzzle ranked by `fewest` or `ranked`. */
  finish(): void;
  /** Says why a press did nothing. The next step clears it. */
  say(error: string | null): void;
}

/**
 * Plays a `stepPuzzle`. Pass the view's `move`. Steps show at once, and
 * Backspace, U, or Z undoes. Draw the buttons with `<SheetControls>`.
 */
export function useSteps<V extends Steps>(
  move: (name: any, ...args: any[]) => Promise<Outcome>,
): StepsPlay<V> {
  const live = usePlay(() => undo(), /^([uUzZ]|Backspace)$/);
  const edits = useEdits<V, StepEdit>(
    (v, e) => editSteps(v, [e]),
    (list) => move('step', list),
    40,
  );
  const s = edits.state;
  const [error, say] = useState<string | null>(null);
  const now = useRef<unknown[]>(s.steps);
  now.current = s.steps;
  const edit = (keep: number, more: unknown[]) => {
    if (!live) return;
    say(null);
    if (keep === now.current.length && !more.length) return;
    now.current = now.current.slice(0, keep).concat(more);
    edits.add([keep, more]);
  };
  const keep = (count: number) => edit(Math.max(0, Math.min(count, now.current.length)), []);
  const undo = () => keep(now.current.length - 1);
  return {
    state: s,
    live,
    now: () => now.current,
    add: (...steps) => edit(now.current.length, steps),
    keep,
    set(steps) {
      const k = sharedSteps(now.current, steps);
      edit(k, steps.slice(k));
    },
    undo,
    clear: () => keep(0),
    hint() {
      say(null);
      void edits.after(() => move('hint'));
    },
    finish() {
      say(null);
      void edits.after(() => move('finish'));
    },
    canUndo: s.steps.length > 0,
    started: s.steps.length > 0,
    say,
    error,
    news: null,
  };
}

/** The line above a `sheetPuzzle`: its difficulty and how far along the player is. */
export function SheetHeader({
  sheet,
  label = 'Filled',
  value,
  max,
  figure,
  pips,
}: {
  sheet: SheetBar;
  label?: string;
  /** Defaults to the number of cells the player has filled. */
  value?: number;
  /** Defaults to the number of cells left to the player. */
  max?: number;
  /** Draws progress as figures. */
  figure?: FigureName;
  /** Draws progress as labeled pips, for a few of something such as moves left. */
  pips?: boolean;
}) {
  const { cells = [], level, fixed = [] } = sheet.state;
  const total = max ?? cells.length - fixed.length;
  const done = value ?? cells.filter((v) => v !== 0).length - fixed.length;
  return (
    <div className="z-sheet-head">
      <span>{level ? NAMES[level] : 'Today'}</span>
      <Meter
        label={label}
        value={Math.min(done, total)}
        max={total}
        figure={figure}
        bar={!figure && !pips}
        hideLabel={!!figure}
      />
    </div>
  );
}

/**
 * Guidance and the Undo, Clear, Check, and Hint tools under a `sheetPuzzle`.
 * Put an `AutoSwitch` inside to keep it beneath them.
 */
export function SheetControls({
  sheet,
  status,
  reset,
  children,
}: {
  sheet: SheetBar;
  status?: ReactNode;
  /** Offers Start over, also on R, in place of Clear, for puzzles played by moving. */
  reset?: boolean;
  /** Buttons shown before the others, or an `AutoSwitch`. */
  children?: ReactNode;
}) {
  useKeys(
    reset && sheet.live
      ? (k) => {
          if (k !== 'r' && k !== 'R') return;
          sheet.clear();
          return true;
        }
      : undefined,
  );
  return (
    <Controls
      status={sheet.live ? (sheet.news ?? status) : null}
      tone={sheet.live && sheet.news ? sheet.tone : undefined}
      error={sheet.live ? sheet.error : null}
      hints={sheet.state.hints}
    >
      {sheet.live && (
        <>
          {children}
          <ToolButton
            tool="undo"
            onClick={sheet.undo}
            disabled={!sheet.canUndo}
            aria-keyshortcuts="U"
          />
          <ToolButton
            tool={reset ? 'reset' : 'clear'}
            onClick={sheet.clear}
            disabled={!sheet.started}
            aria-keyshortcuts={reset ? 'R' : undefined}
          />
          {sheet.check && (
            <HintButton tool="check" onClick={sheet.check} disabled={!sheet.started} />
          )}
          <HintButton tool="hint" onClick={sheet.hint} />
        </>
      )}
    </Controls>
  );
}
