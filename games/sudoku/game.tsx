import { useState } from 'react';
import {
  Board,
  type Cell,
  Controls,
  defineGame,
  FASTEST_SOLVE,
  Grid,
  HintButton,
  Keypad,
  refuse,
  solved,
  ToolButton,
  useEdits,
  type ViewProps,
} from 'zolvery';
import { draw } from './puzzles';
import {
  apply,
  bit,
  CELLS,
  clashes,
  digit,
  type Edit,
  isGrid,
  LEVEL_NAMES,
  type Level,
  peers,
  revert,
  type Sheet,
  search,
  shape,
  unique,
} from './sudoku';
import './style.css';

interface State extends Sheet {
  /** Null in the daily match, where everyone plays the same puzzle. */
  level: Level | null;
  given: string;
  solution: string;
  /** Checks and reveals used. */
  hints: number;
}

const isInt = (v: unknown, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;

function open(s: State, i: unknown): number {
  if (!shape.isCell(i)) refuse('There is no such cell');
  if (s.given[i] !== '0') refuse('That number is part of the puzzle');
  return i;
}

const write = (s: State, e: Edit) => Object.assign(s, apply(s, e));

export const game = defineGame({
  name: 'Sudoku',
  description: 'Fill the grid so every row, column, and box holds 1 to 9.',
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
  daily: { optional: true, attempts: 1, content: ({ random }) => draw('medium', random) },
  setup: ({ content, settings, random }): State => {
    const level = settings.level as Level;
    const given = content ?? draw(level, random);
    if (!isGrid(given) || !given.includes('0')) {
      throw new Error('A puzzle is 81 digits, row by row, with 0 for each empty cell');
    }
    const solution = unique(given);
    if (!solution) throw new Error('A puzzle must have exactly one solution');
    return {
      level: content === null ? level : null,
      given,
      solution,
      grid: given,
      notes: Array<number>(CELLS).fill(0),
      wrong: [],
      hints: 0,
    };
  },
  moves: {
    fill(s, edits: Edit[]) {
      if (!Array.isArray(edits) || !edits.length || edits.length > CELLS) {
        refuse('Choose a cell to fill');
      }
      for (const e of edits) {
        if (!Array.isArray(e) || e.length !== 3) refuse('Choose a cell to fill');
        const i = open(s, e[0]);
        if (!isInt(e[1], 9)) refuse('Use a number from 1 to 9');
        if (!isInt(e[2], 511)) refuse('Notes hold numbers from 1 to 9');
        write(s, [i, e[1], e[2]]);
      }
    },
    check(s) {
      if (s.grid === s.given) refuse('Fill in a number first');
      s.wrong = [];
      for (let i = 0; i < CELLS; i++) {
        if (s.grid[i] !== '0' && s.grid[i] !== s.solution[i]) s.wrong.push(i);
      }
      s.hints++;
    },
    // Fills `cell`, or the next unsolved cell after it when `cell` is already right.
    reveal(s, cell: number) {
      if (!shape.isCell(cell)) refuse('There is no such cell');
      let i = cell;
      while (s.grid[i] === s.solution[i]) i = (i + 1) % CELLS;
      write(s, [i, digit(s.solution, i), 0]);
      s.hints++;
    },
  },
  view: ({ solution: _, ...seen }) => seen,
  end: (s) =>
    s.grid === s.solution
      ? solved(s.hints, s.level ? `Solved ${LEVEL_NAMES[s.level].toLowerCase()} Sudoku` : 'Solved')
      : null,
  bot: (v) => {
    const solution = search(v.given, 1).first;
    if (!solution) return null;
    const edits: Edit[] = [];
    for (let i = 0; i < CELLS; i++) {
      if (v.grid[i] !== solution[i]) edits.push([i, digit(solution, i), 0]);
    }
    return ['fill', edits];
  },
  boards: { today: FASTEST_SOLVE },
});

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const PAD = [
  ['1', '2', '3', '4', '5'],
  ['6', '7', '8', '9', 'Backspace'],
];
// Shift and a digit on a US keyboard.
const SHIFTED = '!@#$%^&*(';

type Seen = ViewProps<typeof game>['state'];

export default function View({ state: sent, move, myTurn, result }: ViewProps<typeof game>) {
  const edits = useEdits<Seen, Edit>(apply, (list) => move('fill', list), CELLS);
  const s = edits.state;
  const [at, setAt] = useState(() => Math.max(0, sent.given.indexOf('0')));
  const [noting, setNoting] = useState(false);
  const [past, setPast] = useState<Edit[][]>([]);
  const [checked, setChecked] = useState<{ grid: string; hints: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clash = clashes(s.grid);
  const here = digit(s.grid, at);
  const left = DIGITS.map((d) => 9 - (s.grid.split(String(d)).length - 1));
  const over = !!result;

  const go = (i: number) => {
    setAt(i);
    setError(null);
  };
  const edit = (e: Edit) => {
    const next = apply(s, e);
    const back = revert(s, next);
    if (!back.length) return;
    setPast((p) => [...p.slice(-99), back]);
    edits.add(e);
  };
  const undo = () => {
    const back = past[past.length - 1];
    if (!back) return;
    setPast(past.slice(0, -1));
    edits.add(...back);
    go(back[0][0]);
  };

  const press = (key: string) => {
    if (!myTurn) return false;
    const shifted = key.length === 1 ? SHIFTED.indexOf(key) + 1 : 0;
    const d = shifted || (/^[1-9]$/.test(key) ? Number(key) : 0);
    const erase = key === 'Backspace' || key === 'Delete' || key === '0';
    if (key === 'n' || key === 'N') {
      setNoting(!noting);
      return true;
    }
    if (key === 'u' || key === 'U') {
      undo();
      return true;
    }
    if (!d && !erase) return false;
    if (s.given[at] !== '0') {
      setError('That number is fixed. Pick an empty cell.');
      return true;
    }
    setError(null);
    if (erase) edit([at, 0, 0]);
    else if (noting || shifted) {
      if (here) setError('Erase this number to add notes.');
      else edit([at, 0, s.notes[at] ^ bit(d)]);
    } else edit([at, d, 0]);
    return true;
  };

  const check = async () => {
    setError(null);
    const out = await edits.after(() => move('check'));
    if (out.ok) setChecked({ grid: s.grid, hints: s.hints + 1 });
  };
  const reveal = () => {
    setError(null);
    setPast([]);
    void edits.after(() => move('reveal', at));
  };

  const cell = (i: number): Cell => {
    const d = digit(s.grid, i);
    const given = s.given[i] !== '0';
    const wrong = s.wrong.includes(i);
    const bad = wrong || clash[i];
    const notes = d ? [] : DIGITS.filter((n) => s.notes[i] & bit(n));
    const what = d
      ? `${d}${given ? ', fixed' : ''}`
      : notes.length
        ? `notes ${notes.join(' ')}`
        : 'empty';
    const why = wrong ? ', wrong' : clash[i] ? ', repeated' : '';
    let tone: Cell['tone'];
    if (over) tone = result.winners.length && !given ? 'good' : undefined;
    else if (bad) tone = 'bad';
    else if (i !== at && peers(i, at)) tone = 'soft';
    return {
      label: `Row ${shape.row(i) + 1}, column ${shape.col(i) + 1}, ${what}${why}`,
      tone,
      className: `s-cell ${given ? 's-given' : 's-mine'}${bad ? ' s-bad' : ''}${
        !over && d && d === here && i !== at ? ' s-same' : ''
      }`,
      content: d ? (
        <span>{d}</span>
      ) : notes.length ? (
        <span className="s-notes">
          {DIGITS.map((n) => (
            <i key={n} data-same={n === here || undefined}>
              {s.notes[i] & bit(n) ? n : ''}
            </i>
          ))}
        </span>
      ) : null,
    };
  };

  let status = s.level ? `${LEVEL_NAMES[s.level]}. ` : '';
  let tone: 'good' | 'bad' | undefined;
  if (checked && checked.grid === s.grid && checked.hints === s.hints) {
    const n = s.wrong.length;
    tone = n ? 'bad' : 'good';
    status = n ? `${n} ${n === 1 ? 'number is' : 'numbers are'} wrong.` : 'No mistakes so far.';
  } else if (!s.grid.includes('0')) status += 'Something is off. Look for a wrong number.';
  else if (noting) status += 'Notes are on. Tap numbers to pencil them in.';
  else status += 'Pick a cell, then a number.';

  return (
    <Board fill width={480} className="sudoku">
      <Grid
        columns={9}
        blocks={[3, 3]}
        label="Sudoku grid"
        maxCell={50}
        cell={cell}
        {...(myTurn ? { cursor: at, onCursor: go, onKey: press } : {})}
      />
      {myTurn && (
        <Keypad
          className="s-pad"
          label="Numbers"
          rows={PAD}
          onKey={press}
          describe={(k) => {
            const d = Number(k);
            if (!d) return { label: 'Erase', wide: false };
            const n = Math.max(0, left[d - 1]);
            return {
              label: `${d}, ${n} left`,
              tone: noting ? 'soft' : n ? undefined : 'used',
              content: (
                <>
                  <b>{d}</b>
                  <small>{n}</small>
                </>
              ),
            };
          }}
        />
      )}
      <Controls status={myTurn ? status : null} tone={tone} error={error} hints={s.hints}>
        {myTurn && (
          <>
            <ToolButton tool="undo" onClick={undo} disabled={!past.length} aria-keyshortcuts="U" />
            <ToolButton
              tool="notes"
              aria-pressed={noting}
              aria-keyshortcuts="N"
              onClick={() => setNoting(!noting)}
            />
            <HintButton tool="check" onClick={check} disabled={s.grid === s.given} />
            <HintButton tool="reveal" onClick={reveal} />
          </>
        )}
      </Controls>
    </Board>
  );
}
