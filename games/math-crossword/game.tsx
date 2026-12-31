import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  onlySolution,
  puzzleBank,
  SheetControls,
  type SheetFill,
  SheetHeader,
  sheetPuzzle,
  turnOfDay,
  useDragDrop,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  flip,
  holds,
  next,
  type Puzzle,
  parse,
  SAYS,
  SIGN,
  type Sum,
  search,
  spare,
  TOP,
  write,
} from './sums';
import './style.css';

// `pnpm puzzles math-crossword` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Puzzle>({
    name: 'Math Crossword',
    description: 'Place the number tiles so every crossing equation comes true.',
    make: (level, random, day) => {
      const text = puzzles.pick(level, random, day);
      return turnOfDay(random, day) & 1 ? flip(text) : text;
    },
    read: (text) => parse(text).puzzle,
    distinct: 400,
    solve: (p) => onlySolution(search(p)),
    most: TOP,
    given: (p) => p.given,
    write,
    next,
  }),
);

const MARKS: Record<string, string> = {
  '+': 'M12 5v14M5 12h14',
  '-': 'M5 12h14',
  '*': 'M7 7l10 10M17 7 7 17',
  '/': 'M5 12h14M12 6v.01M12 18v.01',
  '=': 'M6 9h12M6 15h12',
};

function Mark({ sign }: { sign: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={MARKS[sign]} />
    </svg>
  );
}

const said = (s: Sum, v: readonly number[], spoken = false) => {
  const [a, b, c] = s.at.map((i) => v[i] || (spoken ? 'blank' : '?'));
  return spoken ? `${a} ${SAYS[s.op]} ${b} equals ${c}` : `${a} ${SIGN[s.op]} ${b} = ${c}`;
};

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<typeof state>(move, { write, unit: { one: 'tile', many: 'tiles' } });
  const { state: s, live } = sheet;
  const { rows, cols, sums, given, tiles, cells } = s;

  const { through, gaps, signs } = useMemo(() => {
    const through: Sum[][] = Array.from({ length: rows * cols }, () => []);
    const signs: { r: number; c: number; sign: string; sum: Sum }[] = [];
    for (const sum of sums) {
      for (const i of sum.at) through[i].push(sum);
      const r = Math.floor(sum.at[0] / cols) * 2;
      const c = (sum.at[0] % cols) * 2;
      [sum.op, '='].forEach((sign, k) => {
        const d = k * 2 + 1;
        signs.push({ r: sum.down ? r + d : r, c: sum.down ? c : c + d, sign, sum });
      });
    }
    const gaps = through.flatMap((t, i) => (t.length && !given[i] ? [i] : []));
    return { through, gaps, signs };
  }, [rows, cols, sums, given]);

  const [at, setAt] = useState(() => gaps.find((i) => !cells[i]) ?? gaps[0]);
  const cur = useRef(at);
  const [typed, setTyped] = useState('');
  const typing = useRef('');
  const root = useRef<HTMLDivElement>(null);
  const spell = (t: string) => {
    typing.current = t;
    setTyped(t);
  };
  const go = (i: number) => {
    cur.current = i;
    setAt(i);
    spell('');
    const focus = document.activeElement as HTMLElement | null;
    if (focus?.dataset.gap && focus.dataset.gap !== String(i))
      root.current?.querySelector<HTMLElement>(`[data-gap="${i}"]`)?.focus({ preventScroll: true });
  };
  const onward = (from: number, by = 1, want = (i: number) => !sheet.at(i)) => {
    const k = gaps.indexOf(from);
    for (let n = 1; n <= gaps.length; n++) {
      const i = gaps[(k + by * n + gaps.length * 2) % gaps.length];
      if (want(i)) return i;
    }
    return from;
  };
  const board = () => cells.map((_, i) => sheet.at(i));

  const place = (i: number, v: number) => {
    sheet.fill([[i, v]]);
    go(onward(i));
  };
  const lift = (i: number) => {
    if (sheet.at(i)) sheet.fill([[i, 0]]);
    go(i);
  };
  const tap = (i: number) => {
    sheet.say(null);
    if (i === cur.current && sheet.at(i)) lift(i);
    else go(i);
  };

  const drag = useDragDrop(
    root,
    live
      ? (piece, target) => {
          const [kind, n] = [piece[0], Number(piece.slice(1))];
          if (target === 'tray') return lift(n);
          const to = Number(target);
          if (kind === 't') return place(to, n);
          const a = sheet.at(n);
          const b = sheet.at(to);
          const fills: SheetFill[] = [
            [n, 0],
            [to, a],
          ];
          if (b) fills.push([n, b]);
          sheet.fill(fills);
          go(onward(to));
        }
      : undefined,
    { accepts: (piece, target) => (target === 'tray' ? piece[0] === 'g' : piece !== `g${target}`) },
  );

  // A hint that fills the chosen gap moves on.
  const helped = useRef(s.hints);
  useEffect(() => {
    if (helped.current === s.hints) return;
    helped.current = s.hints;
    if (sheet.at(cur.current)) go(onward(cur.current));
  });

  const onKey = (key: string) => {
    if (!live) return false;
    const i = cur.current;
    if (key === 'ArrowRight' || key === 'ArrowDown') go(onward(i, 1, () => true));
    else if (key === 'ArrowLeft' || key === 'ArrowUp') go(onward(i, -1, () => true));
    else if (key === 'Backspace' || key === 'Delete') {
      if (typing.current) spell('');
      else lift(i);
    } else if (key === 'Escape' && typing.current) spell('');
    else if (key === 'Enter' && typing.current) {
      const v = Number(typing.current);
      if (spare(s, board()).get(v)) place(i, v);
      else {
        spell('');
        sheet.say(`No ${v} tile is left.`);
      }
    } else if (/^[0-9]$/.test(key)) {
      const left = [...spare(s, board())].filter(([, n]) => n > 0).map(([v]) => String(v));
      let t = typing.current + key;
      let fit = left.filter((v) => v.startsWith(t));
      if (!fit.length && typing.current) {
        t = key;
        fit = left.filter((v) => v.startsWith(t));
      }
      if (!fit.length) {
        spell('');
        sheet.say(`No tile left starts with ${key}.`);
      } else if (fit.length === 1) place(i, Number(fit[0]));
      else {
        sheet.say(null);
        spell(t);
      }
    } else return false;
    return true;
  };
  useKeys(onKey);

  const done = !!result?.winners.length;
  const full = (sum: Sum) => sum.at.every((i) => cells[i]);
  const stands = (sum: Sum) => (!full(sum) ? 'open' : holds(sum, cells) ? 'met' : 'off');
  const off = sums.find((sum) => stands(sum) === 'off');
  const filled = gaps.filter((i) => cells[i]).length;
  const left = spare(s, cells);
  const track = (n: number) =>
    Array.from({ length: n * 2 - 1 }, (_, k) => (k % 2 ? '0.62fr' : '1fr')).join(' ');
  const spot = (r: number, c: number): CSSProperties => ({ gridRow: r + 1, gridColumn: c + 1 });

  let status = 'Pick a tile for the chosen gap so each equation is true.';
  if (typed) status = `${typed}… Keep typing, or press Enter.`;
  else if (off) status = `${said(off, cells)} isn't true.`;
  else if (filled === gaps.length) status = 'Something is off. Look for a misplaced tile.';
  else if (cells[at]) status = `Pick another tile, or tap ${cells[at]} again to take it out.`;
  else if (sheet.started) status = 'Pick a tile, or drag one into a gap.';

  const seen = new Map<number, number>();
  const width = cols + (cols - 1) * 0.62;

  return (
    <Board accent="sea" width={520} className="mathcross">
      <SheetHeader sheet={sheet} label="Tiles" value={filled} max={gaps.length} />
      <div className="m-play" ref={root}>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div
          className="m-grid"
          role="group"
          aria-label="Equations"
          data-done={done || undefined}
          style={
            {
              '--m-units': width,
              '--m-tall': rows + (rows - 1) * 0.62,
              gridTemplateColumns: track(cols),
              gridTemplateRows: track(rows),
              aspectRatio: `${width} / ${rows + (rows - 1) * 0.62}`,
            } as CSSProperties
          }
        >
          {signs.map(({ r, c, sign, sum }) => (
            <span key={`${r},${c}`} className="m-sign" data-state={stands(sum)} style={spot(r, c)}>
              <Mark sign={sign} />
            </span>
          ))}
          {through.map((t, i) => {
            if (!t.length) return null;
            const v = cells[i];
            const where = spot(Math.floor(i / cols) * 2, (i % cols) * 2);
            const context = t
              .map((sum) => `${said(sum, cells, true)} ${sum.down ? 'down' : 'across'}`)
              .join('; ');
            const met = t.every((sum) => stands(sum) === 'met');
            if (given[i])
              return (
                <span
                  key={i}
                  className="m-cell"
                  data-given
                  role="img"
                  aria-label={`${v}, given. ${context}`}
                  style={where}
                >
                  {v}
                </span>
              );
            const wrong = sheet.isWrong(i);
            const bad = live && !!v && (wrong || t.some((sum) => stands(sum) === 'off'));
            const on = live && i === at;
            return (
              <button
                key={i}
                type="button"
                className="m-cell"
                style={where}
                data-gap={i}
                data-drop={i}
                data-grab={v ? `g${i}` : undefined}
                data-filled={v ? true : undefined}
                data-on={on || undefined}
                data-state={bad ? 'off' : met ? 'met' : undefined}
                tabIndex={on ? 0 : -1}
                disabled={!live}
                aria-pressed={live ? on : undefined}
                aria-label={`${v || 'Empty'}${bad ? ', wrong' : ''}. ${context}`}
                onClick={() => tap(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && onKey(e.key)) e.preventDefault();
                }}
                onFocus={(e) => {
                  if (i !== cur.current && e.currentTarget.matches(':focus-visible')) go(i);
                }}
              >
                {v || ''}
              </button>
            );
          })}
        </div>
        {live && (
          <section
            className="m-tray"
            aria-label="Tiles"
            style={
              { '--m-per': Math.ceil(tiles.length / Math.ceil(tiles.length / 7)) } as CSSProperties
            }
            data-drop="tray"
            data-taking={drag.held?.[0] === 'g' || undefined}
          >
            {tiles.map((v, k) => {
              const nth = seen.get(v) ?? 0;
              seen.set(v, nth + 1);
              const count = tiles.filter((x) => x === v).length;
              const used = nth < count - (left.get(v) ?? 0);
              return (
                <button
                  key={k}
                  type="button"
                  className="m-tile"
                  data-grab={used ? undefined : `t${v}`}
                  data-used={used || undefined}
                  data-match={(!used && typed && String(v).startsWith(typed)) || undefined}
                  disabled={used}
                  aria-label={used ? `${v}, placed` : String(v)}
                  onClick={() => place(cur.current, v)}
                >
                  {v}
                </button>
              );
            })}
          </section>
        )}
      </div>
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
