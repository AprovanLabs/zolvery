import { useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Figure,
  type FigureName,
  Grid,
  SheetControls,
  type SheetFill,
  SheetHeader,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { areaOf, between, fault, type Plot, planting, squaresOf, write } from './plots';
import { gardenPlots } from './rules';
import './style.css';

export const game = defineGame(gardenPlots());

const CROPS: FigureName[] = ['sprout', 'flower', 'leaf', 'fruit'];
const SHADES = ['#cdeecf', '#e6f5d3', '#bfe6d6'];

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const play = useSheet<typeof state>(move, { write });
  const { state: s, live } = play;
  // The kit counts wrong squares. Players think in plots.
  const off = new Set(s.wrong.map((i) => s.cells[i])).size;
  const sheet =
    play.news && off
      ? { ...play, news: off === 1 ? '1 plot is wrong.' : `${off} plots are wrong.` }
      : play;
  const { size, clues, cells } = s;
  const [held, hold] = useState(-1);
  const [aim, setAim] = useState(-1);
  const [drag, setDrag] = useState<Plot | null>(null);
  const from = live ? held : -1;
  const preview = !live
    ? null
    : (drag ?? (from >= 0 ? between(size, from, aim < 0 ? from : aim) : null));
  const shown = new Set(preview ? squaresOf(size, preview) : []);
  const fits = preview ? !fault(s, preview) : false;

  const drop = () => {
    hold(-1);
    setAim(-1);
  };
  const lift = (i: number) => {
    const v = sheet.at(i);
    if (!v) return;
    const fills: SheetFill[] = [];
    for (let j = 0; j < cells.length; j++) if (sheet.at(j) === v) fills.push([j, 0]);
    sheet.fill(fills);
  };
  const plant = (p: Plot) => {
    drop();
    const why = fault(s, p);
    if (why) sheet.say(why);
    else sheet.fill(planting(s, p));
  };
  const press = (i: number) => {
    sheet.say(null);
    if (from >= 0) {
      if (i === from && clues[i] !== 1) drop();
      else plant(between(size, from, i));
    } else if (sheet.at(i)) lift(i);
    else if (clues[i] === 1) plant(between(size, i, i));
    else hold(i);
  };
  const pull = (a: number, b: number, end: boolean) => {
    if (!end) {
      drop();
      setDrag(between(size, a, b));
      return;
    }
    setDrag(null);
    if (a !== b) plant(between(size, a, b));
  };
  const key = (k: string, i: number) => {
    if (k === 'Escape' && from >= 0) drop();
    else if (k === 'Backspace' || k === 'Delete') {
      drop();
      lift(i);
    } else return false;
    return true;
  };

  const cell = (i: number): Cell => {
    const v = cells[i];
    const wrong = sheet.isWrong(i) && !result;
    const parts = [`Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}`];
    parts.push(clues[i] ? `number ${clues[i]}` : 'open');
    if (v) parts.push('planted');
    if (wrong) parts.push('wrong');
    if (i === from) parts.push('first corner');
    return {
      label: parts.join(', '),
      content:
        clues[i] || (v ? <Figure name={CROPS[v % CROPS.length]} className="g-crop" /> : undefined),
      className: clues[i] ? 'g-clue' : undefined,
      color: v ? SHADES[v % SHADES.length] : 'var(--z-paper)',
      tone: shown.has(i) ? (fits ? 'good' : 'hold') : wrong ? 'bad' : undefined,
      selected: i === from || undefined,
      won: !!result && !!clues[i],
    };
  };

  const total = clues.filter(Boolean).length;
  const planted = clues.filter((c, i) => c && cells[i]).length;
  let status = 'Drag out a rectangle around each number. The number is how many squares it covers.';
  if (preview && (drag || areaOf(preview) > 1))
    status = `${preview.cols} by ${preview.rows} covers ${areaOf(preview)}.${fits ? ' That fits.' : ''}`;
  else if (from >= 0) status = 'Now tap the opposite corner of the plot.';
  else if (planted) status = 'Fill the whole field. Tap a plot to remove it.';

  return (
    <Board accent="leaf" width={500} className="garden">
      <SheetHeader sheet={sheet} label="Plots" value={planted} max={total} />
      <Grid
        columns={size}
        label="Field"
        maxCell={Math.round(460 / size)}
        motion="place"
        regions={cells.map((v) => v - 1)}
        cell={cell}
        {...(live
          ? {
              onCell: press,
              onDrag: pull,
              onKey: key,
              onAim: from >= 0 ? (i: number | null) => setAim(i ?? -1) : undefined,
              onAlt: (i: number) => {
                drop();
                lift(i);
              },
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
