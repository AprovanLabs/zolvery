import { useMemo, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  type Trail,
  turnBoard,
  turnOfDay,
  useSheet,
  type ViewProps,
} from 'zolvery';
import {
  next,
  type Route,
  read,
  received,
  routeOf,
  routes,
  search,
  shapeOf,
  type Town,
  write,
} from './post';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles parcel-miles` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Town>({
    name: 'Parcel Miles',
    description: 'Each house sends one parcel. Its number adds up how far its deliveries came.',
    make(level, random, day) {
      const text = puzzles.pick(level, random, day);
      const n = Math.round(Math.sqrt(text.length));
      return turnBoard(text.split(''), n, n, turnOfDay(random, day)).join('');
    },
    read,
    solve: (t) => onlySolution(search(t, 2, 500)),
    most: 4,
    write,
    next,
  }),
);

const WAYS = ['up', 'right', 'down', 'left'];
const miles = (n: number) => `${n} ${n === 1 ? 'mile' : 'miles'}`;

export default function View({ move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'parcel', many: 'parcels' },
  });
  const { state: s, live } = sheet;
  const { size, houses, clues, cells } = s;
  const g = shapeOf(size);
  const all = useMemo(() => routes({ size, houses, clues }), [size, houses, clues]);
  const [held, hold] = useState(-1);
  const [aim, setAim] = useState<Route | null>(null);
  const from = live ? held : -1;

  const sent = houses.map((c, h) => routeOf(all, h, cells[c]));
  const got = received(s, all, cells);
  const done = sent.filter(Boolean).length;
  const full = done === houses.length;
  const over = (h: number) => clues[h] >= 0 && (got[h] > clues[h] || (full && got[h] !== clues[h]));

  const send = (h: number, r: Route | null) => {
    hold(-1);
    sheet.fill([[houses[h], r ? r.dir + 1 : 0]]);
  };

  /** The route from house h that passes through or ends at square i. */
  const along = (h: number, i: number) =>
    all[h].find((r) => i !== houses[h] && g.line(houses[h], houses[r.to])?.includes(i));

  const press = (i: number) => {
    const h = houses.indexOf(i);
    if (from >= 0) {
      const r = along(from, i);
      if (r) return send(from, sent[from] === r ? null : r);
    }
    sheet.say(null);
    if (h >= 0) hold(h === from ? -1 : h);
    else {
      // Pressing a drawn route picks up its sender.
      const owner = sent.findIndex((r, k) => r && along(k, i) === r);
      hold(from >= 0 ? -1 : owner);
    }
  };

  const aimed = (a: number, b: number): Route | null => {
    const h = houses.indexOf(a);
    if (h < 0 || a === b) return null;
    const dr = g.row(b) - g.row(a);
    const dc = g.col(b) - g.col(a);
    const dir = Math.abs(dr) > Math.abs(dc) ? (dr > 0 ? 2 : 0) : dc > 0 ? 1 : 3;
    return all[h].find((r) => r.dir === dir) ?? null;
  };
  const drag = (a: number, b: number, end: boolean) => {
    const h = houses.indexOf(a);
    if (h < 0) return;
    const r = aimed(a, b);
    if (!end) {
      hold(h);
      setAim(r);
      return;
    }
    setAim(null);
    if (r) send(h, r);
  };

  const trail: Trail[] = [];
  if (from >= 0) {
    for (const r of all[from]) {
      if (r === sent[from]) continue;
      trail.push({
        cells: [houses[from], houses[r.to]],
        color: aim === r ? 'var(--z-deep)' : 'var(--p-maybe)',
        width: 0.08,
        dashed: aim !== r,
        arrow: true,
        inset: 0.42,
        label: r.far,
      });
    }
  }
  sent.forEach((r, h) => {
    if (!r) return;
    const swap = sent[r.to]?.to === h;
    trail.push({
      cells: [houses[h], houses[r.to]],
      color: result
        ? 'var(--z-deep)'
        : sheet.isWrong(houses[h]) || over(r.to)
          ? 'var(--p-bad)'
          : 'var(--z-deep)',
      width: 0.1,
      arrow: true,
      inset: 0.42,
      offset: swap ? 0.16 : 0,
      label: swap && h > r.to ? undefined : r.far,
    });
  });

  const cell = (i: number): Cell => {
    const h = houses.indexOf(i);
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    if (h < 0)
      return {
        label: `${where}, open`,
        disabled: from < 0 && !sent.some((r, k) => r && along(k, i) === r),
      };
    const clue = clues[h];
    const r = sent[h];
    const target = from >= 0 && all[from].some((x) => x.to === h);
    const state =
      sheet.isWrong(i) || over(h) ? 'bad' : clue >= 0 && got[h] === clue ? 'good' : undefined;
    const parts = [where, clue >= 0 ? `house ${clue}` : 'house'];
    if (r) parts.push(`sends ${WAYS[r.dir]}`);
    if (clue >= 0) parts.push(`gets ${got[h]}`);
    if (target) parts.push('can receive');
    if (sheet.isWrong(i)) parts.push('wrong');
    return {
      label: parts.join(', '),
      selected: h === from || undefined,
      tone: target ? 'hold' : undefined,
      className: 'p-lot',
      piece: false,
      content: (
        <span className="p-house" data-is={state} data-sent={r ? true : undefined}>
          {clue >= 0 ? clue : <Figure name="house" />}
          {clue > 0 && got[h] > 0 && state !== 'good' && <small>{got[h]}</small>}
        </span>
      ),
    };
  };

  let status = '';
  const bad = houses.findIndex((_, h) => over(h));
  if (from >= 0) {
    status = sent[from]
      ? 'Pick another house, or the same one to take the parcel back.'
      : 'Pick a house to send to. The small numbers are miles.';
  } else if (bad >= 0) status = `The ${clues[bad]} gets ${miles(got[bad])}.`;
  else if (!done)
    status = 'Send one parcel from each house. A number is the total miles it receives.';
  else status = 'Each number adds up the miles of the parcels that house receives.';

  return (
    <Board width={500} accent="clay" className="parcels">
      <SheetHeader sheet={sheet} label="Sent" value={done} max={houses.length} />
      <Grid
        columns={size}
        label="Town"
        maxCell={Math.ceil(476 / size)}
        cell={cell}
        trail={trail}
        motion={false}
        {...(live
          ? {
              onCell: press,
              onDrag: drag,
              onAlt: (i: number) => {
                const h = houses.indexOf(i);
                if (h >= 0) send(h, null);
              },
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
