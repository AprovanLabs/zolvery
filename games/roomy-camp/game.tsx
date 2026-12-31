import { useRef } from 'react';
import {
  AutoSwitch,
  Board,
  type Cell,
  type Clue,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  turnBoard,
  turnOfDay,
  useAuto,
  useSheet,
  type ViewProps,
} from 'zolvery';
import {
  type Camp,
  CROSS,
  counts,
  faults,
  next,
  read,
  search,
  shapeOf,
  TENT,
  tentsOf,
  write,
} from './camp';
import bank from './puzzles.txt';

// `pnpm puzzles roomy-camp` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Camp>({
    name: 'Roomy Camp',
    description: 'Pitch a tent beside every tree, keep the tents apart, and match each count.',
    make(level, random, day) {
      const text = puzzles.pick(level, random, day);
      const n = Math.round(Math.sqrt(text.length));
      return turnBoard(text.split(''), n, n, turnOfDay(random, day)).join('');
    },
    read,
    distinct: 400,
    solve: (c) => onlySolution(search(c)),
    most: TENT,
    blank: CROSS,
    write,
    next,
  }),
);

const WHAT = ['empty', 'crossed out', 'tent'];

function Tent() {
  return (
    <svg className="z-figure" data-name="tent" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M19 3l5 6 5-6" fill="none" />
      <path d="M24 9l21 32H3z" fill="var(--z-fill)" />
      <path d="M24 24l8 17H16z" fill="var(--z-paper)" />
    </svg>
  );
}

export default function View({ move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'mark', many: 'marks' },
  });
  const auto = useAuto(false, { auto: true });
  const brush = useRef(CROSS);
  const { state: s, live } = sheet;
  const { size, trees, cells } = s;
  const g = shapeOf(size);
  const isTree = new Set(trees);
  const tents = tentsOf(cells);
  const { bad, why } = faults(s, cells);
  const clashing = new Set(bad);
  const have = counts(s, cells);

  // Shown beside the player's own crosses, so they leave with their tent.
  const implied = new Set<number>();
  if (auto) for (const t of tents) for (const j of g.around[t]) implied.add(j);

  const set = (i: number, v: number) => {
    if (isTree.has(i)) sheet.say('That square holds a tree.');
    else sheet.fill([[i, v]]);
  };
  const press = (i: number) => {
    const v = sheet.at(i);
    set(i, !v && implied.has(i) ? TENT : (v + 1) % 3);
  };
  const paint = (i: number, from: number, stroke: number) => {
    if (i === from) brush.current = sheet.at(from) === CROSS ? 0 : CROSS;
    if (isTree.has(i) || sheet.at(i) === TENT || (brush.current && implied.has(i))) return;
    sheet.fill([[i, brush.current]], stroke);
  };
  const key = (k: string, i: number) => {
    const c = k.toLowerCase();
    if (c === 'x') set(i, sheet.at(i) === CROSS ? 0 : CROSS);
    else if (c === 't') set(i, sheet.at(i) === TENT ? 0 : TENT);
    else if (k === 'Backspace' || k === 'Delete') set(i, 0);
    else return false;
    return true;
  };

  const cell = (i: number): Cell => {
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    if (isTree.has(i))
      return { label: `${where}, tree`, content: <Figure name="tree" />, piece: false };
    const v = cells[i];
    const wrong = sheet.isWrong(i);
    const clash = clashing.has(i);
    const ruled = !v && implied.has(i);
    const flag = wrong ? ', wrong' : clash ? ', clashes' : '';
    return {
      label: `${where}, ${ruled ? 'ruled out' : WHAT[v]}${flag}`,
      content: v === TENT ? <Tent /> : undefined,
      piece: v === TENT ? 'tent' : undefined,
      mark: (v === CROSS || ruled) && !result ? 'cross' : undefined,
      tone: (wrong || clash) && !result ? 'bad' : undefined,
      won: !!result && v === TENT,
    };
  };

  const clue = (kind: string, want: number, got: number, k: number): Clue => ({
    content: want,
    tone: got > want ? 'bad' : got === want ? 'used' : undefined,
    label: `${kind} ${k + 1} needs ${want}, has ${got}`,
  });

  let status = 'Give each tree one tent beside it. Tents never touch, even at corners.';
  if (why) status = why;
  else if (tents.length >= trees.length) status = 'Something is off. Look for a misplaced tent.';
  else if (sheet.started)
    status = 'Tap once to cross out, twice for a tent. Numbers count tents in each line.';

  return (
    <Board accent="clay" width={560}>
      <SheetHeader sheet={sheet} label="Tents" value={tents.length} max={trees.length} />
      <Grid
        columns={size}
        label="Campsite"
        maxCell={Math.round(480 / size)}
        motion="place"
        cell={cell}
        clues={{
          top: s.cols.map((n, k) => clue('Column', n, have.cols[k], k)),
          left: s.rows.map((n, k) => clue('Row', n, have.rows[k], k)),
        }}
        {...(live
          ? {
              onCell: press,
              onPaint: paint,
              onKey: key,
              onAlt: (i: number) => set(i, sheet.at(i) === TENT ? 0 : TENT),
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status}>
        <AutoSwitch label="Cross out around tents" auto />
      </SheetControls>
    </Board>
  );
}
