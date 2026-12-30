import {
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { easiest, faults, find, read } from './binary';
import { make } from './puzzles';
import './style.css';

export const game = defineGame(
  sheetPuzzle({
    name: 'Binary Puzzle',
    description: 'Fill the grid with circles and squares, balanced and never three in a row.',
    make,
    read,
    solve: (p) => onlySolution(find(p)),
    most: 2,
    given: (p) => p.given,
    next: easiest,
  }),
);

const WHAT = ['empty', 'circle', 'square'];
const KEYS: Record<string, number> = { c: 1, '0': 1, o: 1, s: 2, '1': 2, Backspace: 0, Delete: 0 };

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move);
  const { size, cells } = sheet.state;
  const { bad, why } = faults(size, cells);

  const set = (i: number, v: number) => {
    if (sheet.isFixed(i)) sheet.say('That one is fixed. Pick an empty cell.');
    else sheet.fill([[i, v]]);
  };
  const key = (k: string, i: number) => {
    const v = KEYS[k.length === 1 ? k.toLowerCase() : k];
    if (typeof v !== 'number') return false;
    set(i, v);
    return true;
  };

  const cell = (i: number): Cell => {
    const v = cells[i];
    const fixed = sheet.isFixed(i);
    const wrong = sheet.isWrong(i);
    const off = wrong || bad.has(i);
    const where = `Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}`;
    const flag = wrong ? ', wrong' : off ? ', breaks a rule' : '';
    return {
      label: `${where}, ${WHAT[v]}${fixed ? ', fixed' : ''}${flag}`,
      className: fixed ? 'b-fixed' : undefined,
      tone: off && !result ? 'bad' : undefined,
      content:
        v === 1 ? (
          <Figure name="disc" color="var(--z-accent)" />
        ) : v === 2 ? (
          <Figure name="square" color="var(--z-ink)" />
        ) : undefined,
      won: !!result && !fixed,
    };
  };

  let status = `${size / 2} of each in every row and column. Never three alike in a row.`;
  if (why) status = why;
  else if (!cells.includes(0)) status = 'Something is off. Look for a wrong shape.';
  else if (sheet.started) status = 'Tap for a circle, again for a square. No two lines may match.';

  return (
    <Board accent="sea" width={520}>
      <SheetHeader sheet={sheet} />
      <Grid
        columns={size}
        label="Binary Puzzle grid"
        look="framed"
        gap={size > 8 ? 3 : 4}
        maxCell={Math.round(460 / size)}
        motion="place"
        cell={cell}
        {...(sheet.live
          ? {
              onCell: (i: number) => set(i, (sheet.at(i) + 1) % 3),
              onAlt: (i: number) => set(i, (sheet.at(i) + 2) % 3),
              onKey: key,
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
