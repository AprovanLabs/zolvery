import { useMemo, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  Controls,
  defineGame,
  Grid,
  HintButton,
  Keypad,
  onlySolution,
  puzzleBank,
  SheetHeader,
  sheetPuzzle,
  ToolButton,
  turnOfDay,
  useSheet,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  DIGITS,
  digitsOf,
  flip,
  next,
  type Puzzle,
  parse,
  type Run,
  search,
  sets,
  standing,
  write,
} from './runs';
import './style.css';

// `pnpm puzzles kakuro` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Puzzle>({
    name: 'Kakuro',
    description: 'Fill each run with different digits that add up to its clue.',
    make: (level, random, day) => {
      const text = puzzles.pick(level, random, day);
      return turnOfDay(random, day) & 1 ? flip(text) : text;
    },
    read: (text) => parse(text).puzzle,
    distinct: 400,
    solve: (p) => onlySolution(search(p)),
    most: 9,
    write,
    next,
  }),
);

const PAD = [
  ['1', '2', '3', '4', '5'],
  ['6', '7', '8', '9', 'Backspace'],
];
// Shift and a digit on a US keyboard.
const SHIFTED = '!@#$%^&*(';

const way = (r: Run) => (r.down ? 'down' : 'across');

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, { write, unit: { one: 'digit', many: 'digits' } });
  const { state: s, live } = sheet;
  const { rows, cols, runs, cells } = s;
  const { through, clues, total } = useMemo(() => {
    const through: Run[][] = Array.from({ length: rows * cols }, () => []);
    const clues: Run[][] = Array.from({ length: rows * cols }, () => []);
    for (const r of runs) {
      clues[r.at].push(r);
      for (const i of r.cells) through[i].push(r);
    }
    return { through, clues, total: through.filter((t) => t.length).length };
  }, [rows, cols, runs]);
  const [at, setAt] = useState(() => through.findIndex((t, i) => t.length && !cells[i]));
  const [noting, setNoting] = useState(false);
  const [notes, setNotes] = useState<number[]>(() => cells.map(() => 0));
  const now = useRef(notes);
  const note = (list: number[]) => {
    now.current = list;
    setNotes(list);
  };

  const press = (key: string) => {
    if (!live) return false;
    if (key === 'n' || key === 'N') {
      setNoting(!noting);
      return true;
    }
    const shifted = key.length === 1 ? SHIFTED.indexOf(key) + 1 : 0;
    const d = shifted || (/^[1-9]$/.test(key) ? Number(key) : 0);
    const erase = key === 'Backspace' || key === 'Delete' || key === '0';
    if (!erase && !d) return false;
    sheet.say(null);
    const here = sheet.at(at);
    const list = now.current.slice();
    if (erase) {
      if (here) sheet.fill([[at, 0]]);
      else list[at] = 0;
    } else if (noting || shifted) {
      if (here) sheet.say('Erase this digit to add notes.');
      else list[at] ^= 1 << d;
    } else {
      sheet.fill([[at, d]]);
      for (const r of through[at]) for (const i of r.cells) if (i !== at) list[i] &= ~(1 << d);
    }
    note(list);
    return true;
  };

  const done = !!result?.winners.length;
  const stands = new Map(runs.map((r) => [r, standing(r, cells)]));
  const mine = live ? (through[at] ?? []) : [];
  const filled = cells.filter(Boolean).length;

  const cell = (i: number): Cell => {
    const t = through[i];
    if (!t.length) {
      const c = clues[i];
      if (!c.length) return { label: 'Block', tone: 'ink', disabled: true, className: 'k-block' };
      return {
        label: `Clue: ${c.map((r) => `${r.sum} ${way(r)}`).join(', ')}`,
        tone: 'ink',
        disabled: true,
        className: 'k-block',
        content: (
          <span className="k-clue">
            <svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 0 10 10" />
            </svg>
            {c.map((r) => (
              <b
                key={way(r)}
                data-way={way(r)}
                data-state={done ? undefined : stands.get(r)}
                data-on={mine.includes(r) || undefined}
              >
                {r.sum}
              </b>
            ))}
          </span>
        ),
      };
    }
    const v = cells[i];
    const wrong = sheet.isWrong(i);
    const bad = live && (wrong || (!!v && t.some((r) => stands.get(r) === 'off')));
    const marks = v || !live ? [] : digitsOf(notes[i]);
    const what = v ? String(v) : marks.length ? `notes ${marks.join(' ')}` : 'empty';
    const near = t.map((r) => `${r.sum} ${way(r)}`).join(' and ');
    return {
      label: `Row ${Math.floor(i / cols)}, column ${i % cols}, ${near}, ${what}${wrong ? ', wrong' : bad ? ', clashes' : ''}`,
      tone: done ? 'good' : bad ? 'bad' : undefined,
      color: mine.some((r) => t.includes(r)) ? 'var(--z-tint)' : undefined,
      className: bad ? 'k-cell k-bad' : 'k-cell',
      content: v ? (
        <span className="k-digit">{v}</span>
      ) : marks.length ? (
        <span className="k-notes">
          {DIGITS.map((d) => (
            <i key={d}>{notes[i] & (1 << d) ? d : ''}</i>
          ))}
        </span>
      ) : null,
    };
  };

  const off = runs.find((r) => stands.get(r) === 'off');
  let status = 'Fill each run with different digits 1 to 9 that make its clue.';
  if (off) status = `${off.sum} ${way(off)} can't work with those digits.`;
  else if (filled === total) status = 'Something is off. Look for a wrong digit.';
  else if (noting) status = 'Notes are on. Tap digits to pencil them in.';
  else if (sheet.started && mine.length)
    status = `${mine.map((r) => `${r.sum} ${way(r)} (${r.cells.length} cells)`).join(', ')}.`;

  // Easy boards list the sets that fit, to teach the idea.
  const help = live && s.level === 'easy';

  return (
    <Board accent="lilac" width={480} className="kakuro">
      <SheetHeader sheet={sheet} value={filled} max={total} />
      <Grid
        columns={cols}
        rows={rows}
        label="Kakuro grid"
        maxCell={Math.round(420 / cols)}
        motion="place"
        cell={cell}
        {...(live
          ? {
              cursor: at,
              onCursor: (i: number) => {
                setAt(i);
                sheet.say(null);
              },
              onKey: press,
            }
          : {})}
      />
      {help && (
        <ul className="k-help" aria-label="Sets that fit">
          {mine.map((r) => {
            let used = 0;
            for (const i of r.cells) if (cells[i]) used |= 1 << cells[i];
            const fit = sets(r.cells.length, r.sum).filter((m) => (m & used) === used);
            return (
              <li key={way(r)}>
                <b>
                  {r.sum} {way(r)}
                </b>
                <span>
                  {fit.length
                    ? fit
                        .slice(0, 4)
                        .map((m) => digitsOf(m).join('+'))
                        .join('  ')
                    : 'Nothing fits'}
                  {fit.length > 4 ? '  …' : ''}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {live && (
        <Keypad
          className="k-pad"
          label="Digits"
          rows={PAD}
          onKey={press}
          describe={(k) => {
            if (k === 'Backspace') return { label: 'Erase', wide: false };
            return noting ? { tone: 'soft' } : undefined;
          }}
        />
      )}
      {/* The usual puzzle tools, with Notes in place of Clear so they fit one row. */}
      <Controls
        status={live ? (sheet.news ?? status) : null}
        tone={live && sheet.news ? sheet.tone : undefined}
        error={live ? sheet.error : null}
        hints={s.hints}
      >
        {live && (
          <>
            <ToolButton
              tool="undo"
              onClick={sheet.undo}
              disabled={!sheet.canUndo}
              aria-keyshortcuts="U"
            />
            <ToolButton
              tool="notes"
              aria-pressed={noting}
              aria-keyshortcuts="N"
              onClick={() => setNoting(!noting)}
            />
            <HintButton tool="check" onClick={sheet.check} disabled={!sheet.started} />
            <HintButton tool="hint" onClick={sheet.hint} />
          </>
        )}
      </Controls>
    </Board>
  );
}
