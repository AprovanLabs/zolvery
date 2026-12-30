import { useRef } from 'react';
import {
  AutoSwitch,
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  useAuto,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { make } from './puzzles';
import { CROSS, clash, easiest, find, read, ruledOut, STAR } from './stars';

export const game = defineGame(
  sheetPuzzle({
    name: 'Star Battle',
    description: 'Place one star in every row, column, and region, with no two touching.',
    make,
    read,
    solve: (sky) => onlySolution(find(sky)),
    most: STAR,
    blank: CROSS,
    next: easiest,
  }),
);

const WHAT = ['empty', 'crossed out', 'star'];

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, { unit: { one: 'mark', many: 'marks' } });
  const auto = useAuto(false, { auto: true });
  const brush = useRef(CROSS);
  const s = sheet.state;
  const { size, regions, cells } = s;
  const live = sheet.live;

  const stars = cells.flatMap((v, i) => (v === STAR ? [i] : []));
  const clashing = new Set<number>();
  let why = '';
  for (const a of stars) {
    for (const b of stars) {
      const c = a < b ? clash(s, a, b) : null;
      if (!c) continue;
      clashing.add(a).add(b);
      why ||= c;
    }
  }

  // Shown beside the player's own crosses, so they leave with their star.
  const implied = new Set<number>();
  if (auto) for (const a of stars) for (const b of ruledOut(s, a)) implied.add(b);

  const set = (i: number, v: number) => sheet.fill([[i, v]]);
  const press = (i: number) => {
    const v = sheet.at(i);
    set(i, !v && implied.has(i) ? STAR : (v + 1) % 3);
  };
  const paint = (i: number, from: number, stroke: number) => {
    if (i === from) brush.current = sheet.at(from) === CROSS ? 0 : CROSS;
    const v = sheet.at(i);
    if (v !== STAR && !(brush.current && implied.has(i))) sheet.fill([[i, brush.current]], stroke);
  };
  const key = (k: string, i: number) => {
    const c = k.toLowerCase();
    if (c === 'x') set(i, sheet.at(i) === CROSS ? 0 : CROSS);
    else if (c === 's' || c === '*') set(i, sheet.at(i) === STAR ? 0 : STAR);
    else if (k === 'Backspace' || k === 'Delete') set(i, 0);
    else return false;
    return true;
  };

  const cell = (i: number): Cell => {
    const v = cells[i];
    const wrong = sheet.isWrong(i);
    const bad = wrong || clashing.has(i);
    const where = `Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}, region ${regions[i] + 1}`;
    const flag = wrong ? ', wrong' : bad ? ', clashes' : '';
    const what = !v && implied.has(i) ? 'ruled out' : WHAT[v];
    return {
      label: `${where}, ${what}${flag}`,
      content: v === STAR ? <Figure name="star" /> : undefined,
      mark: (v === CROSS || (!v && implied.has(i))) && !result ? 'cross' : undefined,
      tone: bad && !result ? 'bad' : undefined,
      won: !!result && v === STAR,
    };
  };

  let status = 'One star in each row, column, and region. Stars never touch.';
  if (why) status = why;
  else if (stars.length >= size) status = 'Something is off. Look for a misplaced star.';
  else if (sheet.started)
    status = 'Tap once to cross out, twice for a star. Drag to cross out many.';

  return (
    <Board accent="sand" width={500}>
      <SheetHeader sheet={sheet} label="Stars" value={stars.length} max={size} figure="star" />
      <Grid
        columns={size}
        label="Star Battle grid"
        regions={regions}
        maxCell={Math.round(470 / size)}
        motion="place"
        cell={cell}
        {...(live
          ? {
              onCell: press,
              onPaint: paint,
              onKey: key,
              onAlt: (i: number) => set(i, sheet.at(i) === STAR ? 0 : STAR),
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status}>
        <AutoSwitch label="Cross out around stars" auto />
      </SheetControls>
    </Board>
  );
}
