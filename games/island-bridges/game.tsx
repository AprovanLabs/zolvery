import { useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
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
  blocked,
  chart,
  groups,
  next,
  read,
  type Sea,
  search,
  spell,
  totals,
  unpack,
  write,
} from './islands';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles island-bridges` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Sea>({
    name: 'Island Bridges',
    description: 'Join every island with bridges until each island has the number it shows.',
    make(level, random, day) {
      const sea = unpack(puzzles.pick(level, random, day));
      return turnBoard(spell(sea).split(''), sea.size, sea.size, turnOfDay(random, day)).join('');
    },
    read,
    distinct: 400,
    solve: (sea) => onlySolution(search(sea)),
    most: 2,
    write,
    next,
  }),
);

const COUNT = ['no bridge', 'one bridge', 'two bridges'];

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, {
    write,
    unit: { one: 'crossing', many: 'crossings' },
  });
  const { state: s, live } = sheet;
  const { size, at, need, cells } = s;
  const c = chart(s);
  const [held, hold] = useState(-1);
  const [aim, setAim] = useState(-1);
  const from = live ? held : -1;
  const have = totals(c, cells);
  const over: number[][] = Array.from({ length: size * size }, () => []);
  c.spans.forEach((sp, e) => {
    for (const i of sp.over) over[i].push(e);
  });
  const other = (e: number, k: number) => (c.spans[e].a === k ? c.spans[e].b : c.spans[e].a);

  const build = (e: number) => {
    hold(-1);
    if (!sheet.at(e) && blocked(c, cells, e)) sheet.say("Bridges can't cross.");
    else sheet.fill([[e, (sheet.at(e) + 1) % 3]]);
  };
  /** The span from island k that runs through or ends at cell i. */
  const along = (k: number, i: number) =>
    c.from[k].find((e) => at[other(e, k)] === i || c.spans[e].over.includes(i)) ?? -1;

  const press = (i: number) => {
    const k = c.isle[i];
    if (from >= 0) {
      const e = along(from, i);
      if (e >= 0) return build(e);
      hold(k === from ? -1 : k);
      sheet.say(null);
      return;
    }
    sheet.say(null);
    if (k >= 0) return hold(k);
    const here = over[i];
    const built = here.find((e) => cells[e]);
    const open = here.filter((e) => !blocked(c, cells, e));
    if (built !== undefined) build(built);
    else if (open.length === 1) build(open[0]);
    else if (here.length === 1) build(here[0]);
    else if (here.length > 1) sheet.say('Two crossings meet here. Drag from an island to choose.');
  };

  const toward = (a: number, b: number) => {
    const k = c.isle[a];
    if (k < 0 || a === b) return -1;
    const dr = Math.floor(b / size) - Math.floor(a / size);
    const dc = (b % size) - (a % size);
    return (
      c.from[k].find((e) => {
        const t = at[other(e, k)];
        return Math.abs(dr) > Math.abs(dc)
          ? !c.spans[e].flat && Math.sign(t - a) === Math.sign(dr)
          : c.spans[e].flat && Math.sign(t - a) === Math.sign(dc);
      }) ?? -1
    );
  };
  const drag = (a: number, b: number, end: boolean) => {
    const k = c.isle[a];
    if (k < 0) return;
    const e = toward(a, b);
    if (!end) {
      hold(k);
      setAim(e);
      return;
    }
    setAim(-1);
    hold(-1);
    if (e >= 0) build(e);
  };

  const ends = (e: number) => [at[c.spans[e].a], at[c.spans[e].b]];
  const trail: Trail[] = [];
  if (from >= 0)
    for (const e of c.from[from]) {
      if (cells[e] || blocked(c, cells, e)) continue;
      trail.push({
        cells: ends(e),
        color: e === aim ? 'var(--z-deep)' : 'var(--i-maybe)',
        width: e === aim ? 0.12 : 0.08,
        dashed: e !== aim,
      });
    }
  c.spans.forEach((_, e) => {
    if (!cells[e]) return;
    const color = sheet.isWrong(e) && !result ? 'var(--i-bad)' : 'var(--z-ink)';
    if (cells[e] === 1) trail.push({ cells: ends(e), color, width: 0.11 });
    else
      for (const offset of [-0.12, 0.12])
        trail.push({ cells: ends(e), color, width: 0.09, offset });
  });

  const cell = (i: number): Cell => {
    const where = `Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}`;
    const k = c.isle[i];
    if (k < 0) {
      const here = over[i];
      const built = here.find((e) => cells[e]);
      const what =
        built !== undefined
          ? `${COUNT[cells[built]]}${sheet.isWrong(built) ? ', wrong' : ''}`
          : here.length
            ? 'crossing'
            : 'water';
      return { label: `${where}, ${what}`, disabled: !here.length };
    }
    const e = from >= 0 && k !== from ? along(from, i) : -1;
    const target = e >= 0 && (cells[e] > 0 || !blocked(c, cells, e));
    const is = have[k] > need[k] ? 'bad' : have[k] === need[k] ? 'done' : undefined;
    return {
      label: `${where}, island ${need[k]}, has ${have[k]}${target ? `, ${COUNT[cells[e]]} to here` : ''}`,
      selected: k === from || undefined,
      tone: target ? 'hold' : undefined,
      piece: false,
      content: (
        <span className="i-isle" data-is={is}>
          {need[k]}
        </span>
      ),
    };
  };

  const total = need.reduce((a, b) => a + b, 0) / 2;
  const built = cells.reduce((a, b) => a + b, 0);
  const extra = have.findIndex((h, k) => h > need[k]);
  let status = 'Drag between islands to build a bridge. Each number counts the bridges it needs.';
  if (from >= 0) status = 'Pick a neighboring island to add a bridge.';
  else if (extra >= 0) status = `An island marked ${need[extra]} has ${have[extra]} bridges.`;
  else if (have.every((h, k) => h === need[k]) && new Set(groups(c, (e) => cells[e] > 0)).size > 1)
    status = 'Every count is right, but all islands must join into one group.';
  else if (built) status = 'Tap a bridge to double it, and again to remove it.';

  return (
    <Board accent="sea" width={500} className="isles">
      <SheetHeader sheet={sheet} label="Bridges" value={built} max={total} />
      <div className="i-sea">
        <Grid
          columns={size}
          label="Sea"
          points={[]}
          maxCell={Math.round(460 / size)}
          cell={cell}
          trail={trail}
          motion={false}
          {...(live
            ? {
                onCell: press,
                onDrag: drag,
                onKey: (key: string, i: number) => {
                  if (key === 'Escape' && from >= 0) hold(-1);
                  else if (key === 'Backspace' || key === 'Delete') {
                    const e = over[i].find((x) => cells[x]);
                    if (e !== undefined) sheet.fill([[e, 0]]);
                  } else return false;
                  return true;
                },
                onAlt: (i: number) => {
                  const e = over[i].find((x) => cells[x]);
                  if (e !== undefined) sheet.fill([[e, 0]]);
                },
              }
            : {})}
        />
      </div>
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
