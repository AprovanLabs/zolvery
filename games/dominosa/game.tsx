import { type CSSProperties, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  onlySolution,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  useSheet,
  type ViewProps,
} from 'zolvery';
import {
  count,
  easiest,
  facing,
  find,
  kind,
  read,
  stranded,
  tally,
  toward,
  write,
} from './dominoes';
import { make } from './puzzles';
import './style.css';

export const game = defineGame(
  sheetPuzzle({
    name: 'Dominosa',
    description: 'Find where every domino of the set lies hidden in the grid.',
    make,
    read,
    solve: (t) => onlySolution(find(t)),
    most: 4,
    write,
    next: easiest,
  }),
);

const SIDE = ['', 'up', 'right', 'down', 'left'];
const PIPS = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

function Face({ n }: { n: number }) {
  return (
    <svg className="d-face" viewBox="0 0 40 40" aria-hidden="true">
      {PIPS[n].map((p) => (
        <circle key={p} cx={10 + (p % 3) * 10} cy={10 + Math.floor(p / 3) * 10} r={4} />
      ))}
      {!n && <circle className="d-none" cx={20} cy={20} r={4} />}
    </svg>
  );
}

export default function View({ state, move }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, {
    write,
    unit: { one: 'domino', many: 'dominoes', cells: 2 },
  });
  const s = sheet.state;
  const { top, rows, cols, pips, cells } = s;
  const live = sheet.live;
  const [held, setHeld] = useState(-1);
  const [aim, setAim] = useState(-1);
  const [seek, setSeek] = useState(-1);
  const from = live && held >= 0 && !cells[held] ? held : -1;

  const of = (i: number, d: number) => kind(top, pips[i], pips[toward(s, i, d)]);
  const used = tally(s, cells);
  const laid = [...used.values()].reduce((a, b) => a + b, 0);
  const name = (k: number) => `${k % (top + 1)}–${Math.floor(k / (top + 1))}`;
  const twice = [...used].find(([, n]) => n > 1)?.[0] ?? -1;
  const alone = stranded(s, cells);

  // Where the sought domino could still go.
  const spots = new Set<number>();
  if (live && seek >= 0) {
    cells.forEach((v, i) => {
      if (v) {
        if (of(i, v) === seek) spots.add(i);
        return;
      }
      for (const d of [2, 3]) {
        const j = toward(s, i, d);
        if (j >= 0 && !cells[j] && of(i, d) === seek) spots.add(i).add(j);
      }
    });
  }

  const lay = (i: number, d: number) => {
    setHeld(-1);
    setSeek(-1);
    sheet.fill([[i, d]]);
  };
  const lift = (i: number) => {
    setHeld(-1);
    sheet.fill([[i, 0]]);
  };
  const press = (i: number) => {
    sheet.say(null);
    if (sheet.at(i)) return lift(i);
    if (from === i) return setHeld(-1);
    const d = from >= 0 ? facing(s, from, i) : 0;
    if (d) return lay(from, d);
    setSeek(-1);
    setHeld(i);
  };
  // A drag may overshoot, so follow its main direction.
  const heading = (a: number, b: number) => {
    const dr = Math.floor(b / cols) - Math.floor(a / cols);
    const dc = (b % cols) - (a % cols);
    if (!dr && !dc) return 0;
    if (Math.abs(dr) === Math.abs(dc)) return 0;
    return Math.abs(dc) > Math.abs(dr) ? (dc > 0 ? 2 : 4) : dr > 0 ? 3 : 1;
  };
  const drag = (a: number, b: number, done: boolean) => {
    const d = heading(a, b);
    if (done) {
      setAim(-1);
      if (d && sheet.at(a) !== d) lay(a, d);
      return;
    }
    setAim(d ? a * 8 + d : -1);
  };
  const key = (k: string, i: number) => {
    if (k === 'Escape' && (from >= 0 || seek >= 0)) {
      setHeld(-1);
      setSeek(-1);
      return true;
    }
    if (k === 'Backspace' || k === 'Delete') {
      if (sheet.at(i)) lift(i);
      return true;
    }
    return false;
  };

  const ghost = aim >= 0 ? aim >> 3 : -1;
  const ghostTo = aim >= 0 ? toward(s, ghost, aim & 7) : -1;

  const cell = (i: number): Cell => {
    const v = cells[i];
    const wrong = sheet.isWrong(i);
    const dup = !!v && used.get(of(i, v))! > 1;
    const bad = wrong || dup || i === alone;
    const aimed = i === ghost || i === ghostTo;
    const d = aimed ? (i === ghost ? aim & 7 : (((aim & 7) + 1) % 4) + 1) : v;
    const where = `Row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}, ${pips[i]}`;
    const what = v ? `, paired ${SIDE[v]} with ${pips[toward(s, i, v)]}` : '';
    const flag = wrong ? ', wrong' : dup ? ', used twice' : bad ? ', shut in' : '';
    const near = from >= 0 && !v && facing(s, from, i) > 0;
    const look = bad ? ' d-bad' : '';
    return {
      label: `${where}${what}${flag}`,
      className: `d-cell${d ? ` d-${SIDE[d]}` : ' d-free'}${look}${aimed ? ' d-aim' : ''}${
        near ? ' d-near' : ''
      }${seek >= 0 && live && !spots.has(i) ? ' d-dim' : ''}`,
      selected: i === from || undefined,
      tone: spots.has(i) && !d ? 'hold' : undefined,
      content: <Face n={pips[i]} />,
    };
  };

  let status = 'Drag across two numbers to lay a domino. Use each one once.';
  if (twice >= 0) status = `The ${name(twice)} is laid twice. Each domino appears once.`;
  else if (alone >= 0) status = 'That number is shut in with no partner.';
  else if (from >= 0) status = 'Now pick a neighbor to pair it with.';
  else if (seek >= 0)
    status = used.has(seek)
      ? `Here is your ${name(seek)}.`
      : spots.size
        ? `Places the ${name(seek)} could go.`
        : `No room left for the ${name(seek)}. Lift a domino.`;
  else if (laid) status = 'Tap a domino to lift it, or pick one below to find it.';

  const set: [number, number][] = [];
  for (let a = 0; a <= top; a++) for (let b = a; b <= top; b++) set.push([a, b]);

  return (
    <Board accent="clay" width={520}>
      <SheetHeader sheet={sheet} label="Dominoes" value={laid} max={count(top)} />
      <Grid
        columns={cols}
        rows={rows}
        label="Dominosa grid"
        look="tiles"
        gap={0}
        className={live ? 'd-grid' : 'd-grid d-over'}
        maxCell={Math.round(400 / rows)}
        motion={false}
        cell={cell}
        {...(live
          ? {
              onCell: press,
              onDrag: drag,
              onKey: key,
              onAlt: (i: number) => sheet.at(i) && lift(i),
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status} />
      {live && (
        <fieldset
          style={{ '--d-per': top > 4 ? 7 : 5 } as CSSProperties}
          className="d-set"
          aria-label="Domino set"
          data-many={top > 4 || undefined}
        >
          {set.map(([a, b]) => {
            const k = kind(top, a, b);
            const n = used.get(k) ?? 0;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={seek === k}
                aria-label={`${a} and ${b}${n > 1 ? ', laid twice' : n ? ', laid' : ''}`}
                data-used={n ? (n > 1 ? 'twice' : 'once') : undefined}
                onClick={() => {
                  setHeld(-1);
                  sheet.say(null);
                  setSeek(seek === k ? -1 : k);
                }}
              >
                <Face n={a} />
                <Face n={b} />
              </button>
            );
          })}
        </fieldset>
      )}
    </Board>
  );
}
