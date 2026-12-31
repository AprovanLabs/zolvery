import { useMemo, useState } from 'react';
import {
  type Answered,
  Board,
  type Cell,
  Controls,
  defineGame,
  Grid,
  HintButton,
  Keypad,
  onlySolution,
  puzzleBank,
  type SheetFill,
  SheetHeader,
  sheetPuzzle,
  ToolButton,
  turnOfDay,
  useSheet,
  type ViewProps,
} from 'zolvery';
import {
  bit,
  type Cage,
  clashes,
  digitOf,
  given,
  MOST_VALUE,
  next,
  noted,
  notesOf,
  type Puzzle,
  peers,
  read,
  regions,
  SIZE,
  search,
  shape,
  turn,
  write,
} from './cages';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles killer-sudoku` generates these.
const puzzles = puzzleBank(bank);

const rules = sheetPuzzle<Puzzle>({
  name: 'Killer Sudoku',
  description: 'Solve a small sudoku where each outlined group adds up to its total.',
  make: (level, random, day) => turn(puzzles.pick(level, random, day), turnOfDay(random, day)),
  read,
  distinct: 400,
  solve: (p) => onlySolution(search(p)),
  most: MOST_VALUE,
  given,
  write,
  next,
});

// Notes live in the cells so they survive a reload. Help treats them as empty.
const ignoringNotes = (help: (s: Puzzle & Answered) => void) => (s: Puzzle & Answered) => {
  const kept = s.cells;
  s.cells = kept.map(digitOf);
  help(s);
  s.cells = s.cells.map((v, i) => v || kept[i]);
};

export const game = defineGame({
  ...rules,
  moves: {
    fill: rules.moves.fill,
    check: ignoringNotes(rules.moves.check),
    hint: ignoringNotes(rules.moves.hint),
  },
});

const DIGITS = [1, 2, 3, 4, 5, 6];
const PAD = [[...DIGITS.map(String), 'Backspace']];
// Shift and a digit on a US keyboard.
const SHIFTED = '!@#$%^';
const WORDS = ['', '', 'two', 'three', 'four'];

/** The part of a group's dashed outline that crosses cell `i`, in a 100 by 100 box. */
function outline(groups: number[], i: number): string {
  const r = shape.row(i);
  const c = shape.col(i);
  const same = (dr: number, dc: number) => {
    const j = shape.at(r + dr, c + dc);
    return j >= 0 && groups[j] === groups[i];
  };
  const A = 8;
  const B = 92;
  let d = '';
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    d += `M${x1} ${y1}L${x2} ${y2}`;
  };
  const top = !same(-1, 0);
  const bottom = !same(1, 0);
  const left = !same(0, -1);
  const right = !same(0, 1);
  const x1 = left ? A : 0;
  const x2 = right ? B : 100;
  const y1 = top ? A : 0;
  const y2 = bottom ? B : 100;
  if (top) line(x1, A, x2, A);
  if (bottom) line(x1, B, x2, B);
  if (left) line(A, y1, A, y2);
  if (right) line(B, y1, B, y2);
  // Inside corners.
  if (!top && !left && !same(-1, -1)) d += `M0 ${A}L${A} ${A}L${A} 0`;
  if (!top && !right && !same(-1, 1)) d += `M100 ${A}L${B} ${A}L${B} 0`;
  if (!bottom && !left && !same(1, -1)) d += `M0 ${B}L${A} ${B}L${A} 100`;
  if (!bottom && !right && !same(1, 1)) d += `M100 ${B}L${B} ${B}L${B} 100`;
  return d;
}

function asks(cage: Cage, cells: number[]): string {
  const n = cage.cells.length;
  if (n === 1) return 'Pick an empty cell.';
  const sum = cage.cells.reduce((a, i) => a + digitOf(cells[i]), 0);
  const gaps = cage.cells.filter((i) => !digitOf(cells[i])).length;
  if (gaps && gaps < n && sum < cage.total)
    return `These ${WORDS[n]} add up to ${cage.total}. ${cage.total - sum} to go.`;
  return `These ${WORDS[n]} add up to ${cage.total}.`;
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, { write, unit: { one: 'number', many: 'numbers' } });
  const { state: s, live } = sheet;
  const { cages, cells } = s;
  const groups = useMemo(() => regions({ cages }), [cages]);
  const lines = useMemo(() => groups.map((_, i) => outline(groups, i)), [groups]);
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      cells.findIndex((v) => !digitOf(v)),
    ),
  );
  const [noting, setNoting] = useState(false);

  const press = (key: string) => {
    if (!live) return false;
    if (key === 'n' || key === 'N') {
      setNoting(!noting);
      return true;
    }
    const shifted = key.length === 1 ? SHIFTED.indexOf(key) + 1 : 0;
    const d = shifted || (/^[1-6]$/.test(key) ? Number(key) : 0);
    const erase = key === 'Backspace' || key === 'Delete' || key === '0';
    if (!erase && !d) return false;
    if (sheet.isFixed(at)) {
      sheet.say('That number is fixed. Pick another cell.');
      return true;
    }
    const here = digitOf(sheet.at(at));
    if (erase) sheet.fill([[at, 0]]);
    else if (noting || shifted) {
      if (here) sheet.say('Erase this number to add notes.');
      else sheet.fill([[at, noted(notesOf(sheet.at(at)) ^ bit(d))]]);
    } else {
      const fills: SheetFill[] = [[at, d]];
      for (const i of shape.cells) {
        const mask = notesOf(sheet.at(i));
        if (i !== at && mask & bit(d) && (peers(i, at) || groups[i] === groups[at]))
          fills.push([i, noted(mask & ~bit(d))]);
      }
      sheet.fill(fills);
    }
    return true;
  };

  const clash = clashes(s, cells);
  const here = digitOf(cells[at]);
  const done = !!result?.winners.length;
  const fixed = s.fixed?.length ?? 0;
  const filled = cells.filter((v) => digitOf(v)).length - fixed;

  const cell = (i: number): Cell => {
    const v = digitOf(cells[i]);
    const cage = cages[groups[i]];
    const given = sheet.isFixed(i);
    const wrong = sheet.isWrong(i);
    const bad = live && (wrong || clash.has(i));
    const mask = live ? notesOf(cells[i]) : 0;
    const marks = DIGITS.filter((d) => mask & bit(d));
    const what = v
      ? `${v}${given ? ', fixed' : ''}`
      : marks.length
        ? `notes ${marks.join(' ')}`
        : 'empty';
    let tone: Cell['tone'];
    let color: string | undefined;
    if (done) tone = given ? undefined : 'good';
    else if (bad) tone = 'bad';
    else if (live && i !== at) {
      if (groups[i] === groups[at]) color = 'color-mix(in srgb, var(--z-accent) 50%, white)';
      else if (peers(i, at)) tone = 'soft';
    }
    return {
      label: `Row ${shape.row(i) + 1}, column ${shape.col(i) + 1}, group ${cage.total}, ${what}${wrong ? ', wrong' : bad ? ', clashes' : ''}`,
      tone,
      color,
      className: `k-cell${given ? ' k-fixed' : ''}${bad ? ' k-bad' : ''}${live && v && v === here && i !== at ? ' k-same' : ''}`,
      content: (
        <>
          {!given && (
            <svg
              className="k-cage"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d={lines[i]} />
            </svg>
          )}
          {!given && cage.cells[0] === i && <small className="k-total">{cage.total}</small>}
          {v ? (
            <span className="k-digit">{v}</span>
          ) : marks.length ? (
            <span className="k-notes">
              {DIGITS.map((d) => (
                <i key={d}>{mask & bit(d) ? d : ''}</i>
              ))}
            </span>
          ) : null}
        </>
      ),
    };
  };

  let status = 'Use 1 to 6 once in each row, column, and box.';
  if (filled) status = asks(cages[groups[at]], cells);
  if (clash.size) status = 'Something clashes. Look at the red cells.';
  else if (cells.every((v) => digitOf(v))) status = 'Something is off. Look for a wrong number.';
  else if (noting) status = 'Notes are on. Tap numbers to pencil them in.';

  return (
    <Board accent="lilac" width={480} className="killer-sudoku">
      <SheetHeader sheet={sheet} value={filled} />
      <Grid
        columns={SIZE}
        blocks={[2, 3]}
        label="Killer Sudoku grid"
        maxCell={72}
        motion={false}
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
      {live && (
        <Keypad
          className="k-pad"
          label="Numbers"
          rows={PAD}
          onKey={press}
          describe={(k) => {
            const d = Number(k);
            if (!d) return { label: 'Erase', wide: false };
            const spent = cells.filter((v) => v === d).length >= SIZE;
            return { tone: spent ? 'used' : noting ? 'soft' : undefined };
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
            <HintButton tool="check" onClick={sheet.check} disabled={!filled} />
            <HintButton tool="hint" onClick={sheet.hint} />
          </>
        )}
      </Controls>
    </Board>
  );
}
