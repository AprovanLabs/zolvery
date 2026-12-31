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
import {
  asks,
  clashes,
  clue,
  given,
  next,
  type Puzzle,
  read,
  regions,
  search,
  turn,
  write,
} from './cages';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles calcudoku` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Puzzle>({
    name: 'Calcudoku',
    description: 'Fill the grid without repeats so each outlined group reaches its target.',
    make: (level, random, day) => turn(puzzles.pick(level, random, day), turnOfDay(random, day)),
    read,
    distinct: 400,
    solve: (p) => onlySolution(search(p)),
    most: 6,
    given,
    write,
    next,
  }),
);

// Shift and a digit on a US keyboard.
const SHIFTED = '!@#$%^';

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, { write, unit: { one: 'number', many: 'numbers' } });
  const { state: s, live } = sheet;
  const { size, cages, cells } = s;
  const groups = useMemo(() => regions({ size, cages }), [size, cages]);
  const digits = Array.from({ length: size }, (_, k) => k + 1);
  const [at, setAt] = useState(() => Math.max(0, cells.indexOf(0)));
  const [noting, setNoting] = useState(false);
  const [notes, setNotes] = useState<number[]>(() => cells.map(() => 0));
  const now = useRef(notes);
  const note = (list: number[]) => {
    now.current = list;
    setNotes(list);
  };
  const peers = (a: number, b: number) =>
    a % size === b % size || Math.floor(a / size) === Math.floor(b / size);

  const press = (key: string) => {
    if (!live) return false;
    if (key === 'n' || key === 'N') {
      setNoting(!noting);
      return true;
    }
    const shifted = key.length === 1 ? SHIFTED.indexOf(key) + 1 : 0;
    const d = shifted || (/^[1-9]$/.test(key) ? Number(key) : 0);
    const erase = key === 'Backspace' || key === 'Delete' || key === '0';
    if (!erase && (!d || d > size)) return false;
    if (sheet.isFixed(at)) {
      sheet.say('That number is fixed. Pick another cell.');
      return true;
    }
    sheet.say(null);
    const here = sheet.at(at);
    const list = now.current.slice();
    if (erase) {
      if (here) sheet.fill([[at, 0]]);
      else list[at] = 0;
    } else if (noting || shifted) {
      if (here) sheet.say('Erase this number to add notes.');
      else list[at] ^= 1 << d;
    } else {
      sheet.fill([[at, d]]);
      for (let i = 0; i < list.length; i++) if (i !== at && peers(i, at)) list[i] &= ~(1 << d);
    }
    note(list);
    return true;
  };

  const clash = clashes(s, cells);
  const here = cells[at];
  const done = !!result?.winners.length;

  const cell = (i: number): Cell => {
    const v = cells[i];
    const cage = cages[groups[i]];
    const fixed = sheet.isFixed(i);
    const wrong = sheet.isWrong(i);
    const bad = live && (wrong || clash.has(i));
    const marks = v ? [] : digits.filter((d) => notes[i] & (1 << d));
    const what = v
      ? `${v}${fixed ? ', fixed' : ''}`
      : marks.length
        ? `notes ${marks.join(' ')}`
        : 'empty';
    let tone: Cell['tone'];
    if (done) tone = fixed ? undefined : 'good';
    else if (bad) tone = 'bad';
    return {
      label: `Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}, group ${clue(cage)}, ${what}${wrong ? ', wrong' : bad ? ', clashes' : ''}`,
      tone,
      color: live && i !== at && peers(i, at) ? 'var(--z-tint)' : 'var(--z-paper)',
      className: `c-cell${fixed ? ' c-fixed' : ''}${bad ? ' c-bad' : ''}${live && v && v === here && i !== at ? ' c-same' : ''}`,
      content: (
        <>
          {cage.cells[0] === i && cage.op && <small className="c-clue">{clue(cage)}</small>}
          {v ? (
            <span className="c-digit">{v}</span>
          ) : marks.length && live ? (
            <span
              className="c-notes"
              style={{ gridTemplateColumns: `repeat(${size > 4 ? 3 : 2}, 1fr)` }}
            >
              {digits.map((d) => (
                <i key={d}>{notes[i] & (1 << d) ? d : ''}</i>
              ))}
            </span>
          ) : null}
        </>
      ),
    };
  };

  let status = `Use 1 to ${size} once in each row and column. ${asks(cages[groups[at]])}`;
  if (sheet.started) status = asks(cages[groups[at]]);
  if (clash.size) status = 'Something clashes. Look at the red cells.';
  else if (!cells.includes(0)) status = 'Something is off. Look for a wrong number.';
  else if (noting) status = 'Notes are on. Tap numbers to pencil them in.';

  return (
    <Board accent="sky" width={480} className="calcudoku">
      <SheetHeader sheet={sheet} />
      <Grid
        columns={size}
        regions={groups}
        label="Calcudoku grid"
        maxCell={Math.round(420 / size)}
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
      {live && (
        <Keypad
          className="c-pad"
          label="Numbers"
          rows={[[...digits.map(String), 'Backspace']]}
          onKey={press}
          describe={(k) => {
            const d = Number(k);
            if (!d) return { label: 'Erase', wide: false };
            const spent = cells.filter((v) => v === d).length >= size;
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
            <HintButton tool="check" onClick={sheet.check} disabled={!sheet.started} />
            <HintButton tool="hint" onClick={sheet.hint} />
          </>
        )}
      </Controls>
    </Board>
  );
}
