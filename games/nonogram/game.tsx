import { useRef, useState } from 'react';
import {
  Board,
  type Cell,
  type Clue,
  defineGame,
  Grid,
  Heading,
  SheetControls,
  SheetHeader,
  ToolButton,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { CROSS, linesOf, runs, SHADE, sameRuns, settle } from './picture';
import { nonogram } from './rules';
import './style.css';

export const game = defineGame(nonogram());

const WHAT = ['empty', 'crossed out', 'shaded'];

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, { unit: { one: 'square', many: 'squares' } });
  const [crossing, setCrossing] = useState(false);
  const brush = useRef({ value: SHADE, was: 0, axis: '', stroke: 0 });
  const { state: s, live } = sheet;
  const { size, cells } = s;
  const lines = linesOf(size);
  const clues = s.rows.concat(s.cols);
  const met = lines.map((line, l) => sameRuns(runs(cells, line), clues[l]));
  const broken = lines.map(
    (line, l) =>
      !met[l] &&
      !settle(
        clues[l],
        line.map((i) => cells[i]),
      ),
  );
  const implied = new Set<number>();
  lines.forEach((line, l) => {
    if (met[l]) for (const i of line) if (!cells[i]) implied.add(i);
  });

  const tool = crossing ? CROSS : SHADE;
  const toggle = (i: number, v: number) => sheet.fill([[i, sheet.at(i) === v ? 0 : v]]);
  const paint = (i: number, from: number, stroke: number) => {
    const b = brush.current;
    if (b.stroke !== stroke) {
      b.stroke = stroke;
      b.was = sheet.at(from);
      b.value = b.was === tool ? 0 : tool;
      b.axis = '';
    }
    if (i !== from) {
      const dr = Math.abs(Math.floor(i / size) - Math.floor(from / size));
      const dc = Math.abs((i % size) - (from % size));
      // A stroke keeps to the row or column it set off along.
      if (!b.axis) b.axis = dc >= dr ? 'row' : 'col';
      if (b.axis === 'row' ? dr : dc) return;
    }
    if (sheet.at(i) !== b.was) return;
    if (b.value === CROSS && implied.has(i)) return;
    sheet.fill([[i, b.value]], stroke);
  };
  const key = (k: string, i: number) => {
    const c = k.toLowerCase();
    if (c === 'x') toggle(i, CROSS);
    else if (c === 'f') toggle(i, SHADE);
    else if (k === 'Backspace' || k === 'Delete') sheet.fill([[i, 0]]);
    else return false;
    return true;
  };

  const cell = (i: number): Cell => {
    const v = cells[i];
    const wrong = sheet.isWrong(i) && !result;
    const crossed = v === CROSS || implied.has(i);
    return {
      label: `Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}, ${WHAT[crossed ? CROSS : v]}${wrong ? ', wrong' : ''}`,
      tone: wrong ? 'bad' : v === SHADE ? 'ink' : undefined,
      mark: !result && (crossed || wrong) ? 'cross' : undefined,
      className: v === SHADE ? 'n-on' : undefined,
    };
  };
  const clue = (l: number): Clue => {
    const list = clues[l].length ? clues[l] : [0];
    const where = l < size ? `Row ${l + 1}` : `Column ${l - size + 1}`;
    return {
      content: (
        <span className="n-runs">
          {list.map((n, k) => (
            <b key={k}>{n}</b>
          ))}
        </span>
      ),
      tone: broken[l] ? 'bad' : met[l] ? 'used' : undefined,
      label: `${where}: ${list.join(' ')}${broken[l] ? ', does not fit' : met[l] ? ', done' : ''}`,
    };
  };
  const block = size % 5 === 0 ? 5 : size % 4 === 0 ? 4 : size % 3 === 0 ? 3 : 0;
  const done = met.filter(Boolean).length;

  let status = 'Each number is a run of shaded squares. Leave a gap between runs.';
  if (broken.includes(true)) status = 'A marked line can no longer fit its numbers.';
  else if (sheet.started)
    status = crossing
      ? 'Tap or drag to cross out squares you know stay blank.'
      : 'Tap or drag to shade. Use Cross to mark blanks.';

  return (
    <Board accent="lilac" width={520} className={result ? 'nono n-over' : 'nono'}>
      <SheetHeader sheet={sheet} label="Lines" value={done} max={lines.length} />
      <Grid
        columns={size}
        label="Picture"
        maxCell={Math.round(380 / size)}
        motion={false}
        blocks={block && !result ? [block, block] : undefined}
        cell={cell}
        clues={
          result
            ? undefined
            : {
                top: s.cols.map((_, k) => clue(size + k)),
                left: s.rows.map((_, k) => clue(k)),
              }
        }
        {...(live
          ? {
              onCell: (i: number) => toggle(i, tool),
              onPaint: paint,
              onKey: key,
              onAlt: (i: number) => toggle(i, crossing ? SHADE : CROSS),
            }
          : {})}
      />
      {result ? (
        state.title && (
          <Heading kicker="The picture" className="z-appear">
            {state.title}
          </Heading>
        )
      ) : (
        <SheetControls sheet={sheet} status={status}>
          <ToolButton aria-pressed={crossing} onClick={() => setCrossing(!crossing)}>
            Cross
          </ToolButton>
        </SheetControls>
      )}
    </Board>
  );
}
