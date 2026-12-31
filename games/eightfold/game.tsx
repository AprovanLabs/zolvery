import { type KeyboardEvent, useRef, useState } from 'react';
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
  Tile,
  turnOfDay,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  across,
  clash,
  fitting,
  LINES,
  letters,
  MOST_WORDS,
  next,
  read,
  SIZE,
  search,
  turn,
  write,
} from './square';
import './style.css';

// `pnpm puzzles eightfold` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle({
    name: 'Eightfold',
    description: 'Fit eight different words into a square, four across and four down.',
    make: (level, random, day) => turn(puzzles.pick(level, random, day), turnOfDay(random, day)),
    read,
    distinct: 400,
    solve: (s) => onlySolution(search(s)),
    most: MOST_WORDS,
    given: (s) => s.given,
    write,
    next,
  }),
);

const ALL = Array.from({ length: LINES }, (_, i) => i);
const up = (w: string) => w.toUpperCase();
const nameOf = (line: number) => `${line < SIZE ? 'row' : 'column'} ${(line % SIZE) + 1}`;
const titleOf = (line: number) => nameOf(line).replace(/^./, up);
const cellOf = (line: number, k: number) =>
  line < SIZE ? line * SIZE + k : k * SIZE + line - SIZE;
const along = (line: number, i: number) => (line < SIZE ? i % SIZE : Math.floor(i / SIZE));
const through = (line: number, i: number) =>
  line >= 0 && (line < SIZE ? Math.floor(i / SIZE) === line : i % SIZE === line - SIZE);

const ICONS = {
  across: 'M5 12h14M13 6l6 6-6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  done: 'm5 12.5 4.5 4.5L19 7.5',
  stuck: 'M7 7l10 10M17 7 7 17',
  fixed: 'M7 11h10v9H7zM9 11V8a3 3 0 0 1 6 0v3',
};

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

type Pick = { word: number; line: number };
const NONE: Pick = { word: 0, line: -1 };

export default function View({ move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'word', many: 'words' },
  });
  const { state: s, live } = sheet;
  const { cells, words } = s;
  const root = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<Pick>(NONE);
  const [hover, setHover] = useState(-1);
  const [miss, setMiss] = useState<{ at: number; n: number } | null>(null);

  const word = (v: number) => up(words[v - 1]);
  const held = live && pick.word && !cells.includes(pick.word) ? pick.word : 0;
  const aimed = live && pick.line >= 0 && !cells[pick.line] ? pick.line : -1;
  const guide = s.level === 'easy';

  const choose = (p: Pick) => {
    setPick(p);
    setMiss(null);
    sheet.say(null);
  };
  const now = () => ALL.map((i) => sheet.at(i));
  const fits = (line: number, v: number) => !sheet.isFixed(line) && clash(s, cells, line, v) < 0;

  const focus = (q: string) => {
    const at = document.activeElement;
    if (at?.matches(':focus-visible')) root.current?.querySelector<HTMLElement>(q)?.focus();
  };

  const place = (line: number, v: number) => {
    if (sheet.isFixed(line)) {
      sheet.say(`${word(cells[line])} is fixed in ${nameOf(line)}.`);
      return;
    }
    const board = now();
    const k = clash(s, board, line, v);
    if (k >= 0) {
      const other = board[across(line, k)];
      setMiss({ at: cellOf(line, k), n: (miss?.n ?? 0) + 1 });
      sheet.say(
        `${word(v)} doesn't fit ${nameOf(line)}, which needs ${up(words[other - 1][line % SIZE])} from ${word(other)}.`,
      );
      return;
    }
    choose(NONE);
    sheet.fill([[line, v]]);
    focus('.e-bank button:not(.e-used)');
  };
  const lift = (line: number) => {
    if (sheet.isFixed(line)) {
      sheet.say(`${word(cells[line])} is fixed in place to get you started.`);
      return;
    }
    choose(NONE);
    sheet.fill([[line, 0]]);
  };

  const tapLine = (line: number) => {
    if (held) place(line, held);
    else if (sheet.at(line)) lift(line);
    else {
      choose(aimed === line ? NONE : { word: 0, line });
      if (aimed !== line) focus('.e-bank button:not(.e-used)');
    }
  };
  const tapWord = (v: number) => {
    const at = now().indexOf(v);
    if (at >= 0) lift(at);
    else if (aimed >= 0) place(aimed, v);
    else {
      choose(held === v ? NONE : { word: v, line: -1 });
      if (held !== v) focus('.e-tab[data-open]');
    }
  };

  /** The line meant by a press on a cell, or -1 when either could be. */
  const meant = (i: number): number => {
    const both = [Math.floor(i / SIZE), SIZE + (i % SIZE)].filter((l) => !sheet.isFixed(l));
    if (!both.length) return Math.floor(i / SIZE);
    if (both.length === 1) return both[0];
    if (held) {
      const ok = both.filter((l) => fits(l, held));
      if (ok.length < 2) return ok[0] ?? both.find((l) => !cells[l]) ?? both[0];
      const free = ok.filter((l) => !cells[l]);
      if (free.length === 1) return free[0];
      const known = (l: number) => letters(s, cells, l).filter(Boolean).length;
      const [a, b] = ok.map(known);
      if (free.length === 2 && a !== b) return a > b ? ok[0] : ok[1];
      return -1;
    }
    const full = both.filter((l) => cells[l]);
    if (full.length === 1) return full[0];
    if (full.length === 2) return -1;
    return both.includes(aimed) ? both.find((l) => l !== aimed)! : both[0];
  };
  const tapCell = (i: number) => {
    const line = meant(i);
    if (line >= 0) tapLine(line);
    else sheet.say('Tap an arrow beside the square to choose the row or the column.');
  };

  // On hard only a line spelled out in full gives itself away.
  const stuck = ALL.map(
    (l) =>
      live &&
      !cells[l] &&
      (s.level !== 'hard' || !letters(s, cells, l).includes('')) &&
      !fitting(s, cells, l).length,
  );
  const preview = held && hover >= 0 && fits(hover, held) ? hover : -1;
  const open = aimed >= 0 ? fitting(s, cells, aimed) : [];

  useKeys(
    live
      ? (k) => {
          if (k === 'Escape' && (held || aimed >= 0)) choose(NONE);
          else if (/^[1-8]$/.test(k)) tapLine(Number(k) - 1);
          else return false;
          return true;
        }
      : undefined,
  );

  const step = (e: KeyboardEvent<HTMLElement>, q: string, perRow: number) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow }[e.key];
    if (!by) return;
    const all = [...(root.current?.querySelectorAll<HTMLElement>(q) ?? [])];
    const to = all[all.indexOf(e.target as HTMLElement) + by];
    e.preventDefault();
    to?.focus();
  };

  const cell = (i: number): Cell => {
    const r = Math.floor(i / SIZE);
    const c = SIZE + (i % SIZE);
    const v = cells[r] || cells[c];
    const l = cells[r] ? words[cells[r] - 1][i % SIZE] : v ? words[v - 1][r] : '';
    const fixed = sheet.isFixed(r) || sheet.isFixed(c);
    const wrong = live && (sheet.isWrong(r) || sheet.isWrong(c));
    const hit = live && miss?.at === i && !!sheet.error;
    const ghost = !l && through(preview, i) ? words[held - 1][along(preview, i)] : '';
    const lit = through(aimed, i) || through(preview, i);
    return {
      label: `Row ${r + 1}, column ${(i % SIZE) + 1}, ${l ? up(l) : 'empty'}${fixed ? ', fixed' : ''}${wrong ? ', wrong' : ''}`,
      content: l ? (
        <span key={hit ? `m${miss!.n}` : l} className={hit ? 'z-shake' : undefined}>
          {up(l)}
        </span>
      ) : ghost ? (
        <span className="e-ghost">{up(ghost)}</span>
      ) : undefined,
      piece: l || false,
      className: fixed ? 'e-fixed' : l ? 'e-full' : 'e-blank',
      tone: result ? 'accent' : hit || wrong ? 'bad' : lit ? 'hold' : undefined,
      won: !!result && !fixed,
    };
  };

  const tab = (line: number) => {
    const v = cells[line];
    const fixed = sheet.isFixed(line);
    const wrong = live && sheet.isWrong(line);
    const icon = fixed
      ? ICONS.fixed
      : wrong || stuck[line]
        ? ICONS.stuck
        : result
          ? ICONS.done
          : line < SIZE
            ? ICONS.across
            : ICONS.down;
    let state = v ? 'done' : 'open';
    if (fixed) state = 'fixed';
    else if (wrong) state = 'bad';
    else if (aimed === line) state = 'aimed';
    else if (held && guide) state = fits(line, held) ? 'ready' : 'off';
    else if (stuck[line]) state = 'bad';
    else if (held && !v) state = 'ready';
    let label = `${titleOf(line)}, ${v ? word(v) : 'empty'}`;
    if (fixed) label += ', fixed';
    if (wrong) label += ', wrong';
    if (stuck[line]) label += ', no word fits';
    if (!live)
      return (
        <span
          className="e-tab"
          data-state={result ? 'solved' : state}
          role="img"
          aria-label={label}
        >
          <Icon d={icon} />
        </span>
      );
    return (
      <button
        type="button"
        className="e-tab"
        data-state={state}
        data-open={v ? undefined : true}
        aria-label={label}
        aria-pressed={aimed === line}
        onClick={() => tapLine(line)}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(line)}
        onPointerLeave={() => setHover(-1)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHover(line)}
        onBlur={() => setHover(-1)}
        onKeyDown={(e) => {
          if ((e.key === 'Backspace' || e.key === 'Delete') && v) {
            e.preventDefault();
            lift(line);
          } else step(e, '.e-tab', 1);
        }}
        onContextMenu={(e) => {
          if (!v) return;
          e.preventDefault();
          lift(line);
        }}
      >
        <Icon d={icon} />
      </button>
    );
  };

  const blocked = stuck.indexOf(true);
  let status = 'Tap a word, then an arrow to place it in that row or column.';
  if (held) {
    status =
      guide && !ALL.some((l) => fits(l, held))
        ? `${word(held)} fits nowhere right now.`
        : `Tap an arrow to place ${word(held)}.`;
  } else if (aimed >= 0) status = `Choose a word for ${nameOf(aimed)}.`;
  else if (blocked >= 0) status = `No word left fits ${nameOf(blocked)}. Take a word out.`;
  else if (sheet.started) status = 'Tap a placed word to take it out.';

  return (
    <Board accent="sky" width={words.length > 12 ? 720 : 640} className="eightfold">
      <SheetHeader sheet={sheet} label="Words" value={cells.filter(Boolean).length} max={LINES} />
      <div className="e-play" ref={root}>
        <Grid
          columns={SIZE}
          label="Word square"
          look="tiles"
          gap={6}
          maxCell={62}
          motion="place"
          cell={cell}
          clues={{ top: ALL.slice(SIZE).map(tab), left: ALL.slice(0, SIZE).map(tab) }}
          {...(live
            ? {
                onCell: tapCell,
                onAim: (i: number | null) => setHover(i === null ? -1 : meant(i)),
                onAlt: (i: number) => {
                  const l = meant(i);
                  if (l >= 0 && cells[l]) lift(l);
                },
              }
            : {})}
        />
        <fieldset
          className="e-bank z-grow"
          aria-label="Words"
          data-long={words.length > 12 || undefined}
          onKeyDown={(e) =>
            step(
              e,
              '.e-bank button',
              getComputedStyle(e.currentTarget).gridTemplateColumns.split(' ').length,
            )
          }
        >
          {words.map((w, i) => {
            const v = i + 1;
            const at = cells.indexOf(v);
            const fixed = at >= 0 && sheet.isFixed(at);
            const off = guide && aimed >= 0 && at < 0 && !open.includes(v);
            const cls =
              at >= 0
                ? fixed
                  ? 'e-word e-used e-locked'
                  : 'e-word e-used'
                : off
                  ? 'e-word e-off'
                  : 'e-word';
            return (
              <Tile
                key={w}
                className={cls}
                label={at >= 0 ? `${up(w)}, in ${nameOf(at)}${fixed ? ', fixed' : ''}` : up(w)}
                selected={live ? held === v : undefined}
                tone={live && at >= 0 && sheet.isWrong(at) ? 'bad' : undefined}
                onClick={live ? () => tapWord(v) : undefined}
              >
                {up(w)}
              </Tile>
            );
          })}
        </fieldset>
      </div>
      <SheetControls
        sheet={held || aimed >= 0 ? { ...sheet, news: null } : sheet}
        status={status}
      />
    </Board>
  );
}
