import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  ToolButton,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import { clashes, letters, MOST_WORDS, type Puzzle, parse, slotsOf, solve, write } from './fit';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles word-fit` generates these.
export const puzzles = puzzleBank(bank);

const read = new WeakMap<Puzzle, number[]>();

export const game = defineGame(
  sheetPuzzle<Puzzle>({
    name: 'Word Fit',
    description: 'Fit every word from the list into the grid where they all cross.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read: (text) => {
      const p = parse(text);
      read.set(p.puzzle, p.given);
      return p.puzzle;
    },
    distinct: puzzles.count('medium'),
    solve: (p) => {
      const s = p as Puzzle & { cells?: number[]; fixed?: number[] };
      const given = read.get(p) ?? s.cells?.map((v, k) => (s.fixed?.includes(k) ? v : 0));
      return solve(p, given);
    },
    most: MOST_WORDS,
    given: (p) => read.get(p) ?? [],
    write,
    // Hints go next to words already in place.
    next: (s) => {
      const slots = slotsOf(s);
      const shown = letters(s, slots, s.cells);
      let best = -1;
      let most = -1;
      slots.forEach((slot, k) => {
        if (s.cells[k] === s.solution[k]) return;
        const n = slot.cells.filter((i) => shown[i]).length;
        if (n > most) [best, most] = [k, n];
      });
      return best;
    },
  }),
);

const up = (w: string) => w.toUpperCase();

export default function View({ move, result }: ViewProps<typeof game>) {
  // Letters are heard before the shared undo keys, so U and Z can be typed.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const play = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'word', many: 'words' },
  });
  const { state: s, live } = play;
  const { rows, cols, shape, words } = s;
  const { slots, through } = useMemo(() => {
    const slots = slotsOf({ rows, cols, shape });
    const through: number[][] = Array.from({ length: rows * cols }, () => []);
    slots.forEach((slot, k) => {
      for (const i of slot.cells) through[i].push(k);
    });
    return { slots, through };
  }, [rows, cols, shape]);

  const size = (k: number) => slots[k].cells.length;
  const open = (k: number) => !play.isFixed(k);
  const cross = (a: number, b: number) => slots[a].cells.some((i) => through[i].includes(b));
  /** The next empty slot after `k`, preferring one that crosses it. */
  const after = (k: number, want = (j: number) => !play.at(j)) => {
    const list = slots.map((_, d) => (k + 1 + d) % slots.length).filter((j) => j !== k && want(j));
    return list.find((j) => cross(k, j)) ?? list[0] ?? -1;
  };

  const [sel, setSel] = useState(() => {
    const g = slots.findIndex((_, k) => play.isFixed(k));
    const k = after(g < 0 ? slots.length - 1 : g);
    return k < 0
      ? Math.max(
          0,
          slots.findIndex((_, j) => open(j)),
        )
      : k;
  });
  const now = useRef(sel);
  now.current = sel;
  const [held, setHeld] = useState(0);
  const [typed, setTyped] = useState('');
  const typing = useRef('');
  const spell = (t: string) => {
    typing.current = t;
    setTyped(t);
  };
  const go = (k: number) => {
    if (k < 0) return;
    now.current = k;
    setSel(k);
    spell('');
  };

  const helped = useRef(s.hints);
  useEffect(() => {
    if (helped.current === s.hints) return;
    helped.current = s.hints;
    setHeld(0);
    if (play.at(now.current)) go(after(now.current));
  });

  const place = (k: number, v: number) => {
    play.fill([[k, v]]);
    setHeld(0);
    go(k);
    go(after(k));
  };
  const lift = (k: number) => {
    if (open(k) && play.at(k)) play.fill([[k, 0]]);
    go(k);
    setHeld(0);
  };

  const choose = (v: number) => {
    const k = now.current;
    const n = words[v - 1].length;
    const at = s.cells.findIndex((_, j) => play.at(j) === v);
    if (at >= 0) return lift(at);
    if (held === v) return setHeld(0);
    if (size(k) === n && !held) return place(k, v);
    const spots = slots.flatMap((_, j) => (size(j) === n && open(j) ? [j] : []));
    const free = spots.filter((j) => !play.at(j));
    if (!spots.length) return play.say(`${up(words[v - 1])} is part of the grid.`);
    if (free.length === 1) return place(free[0], v);
    play.say(null);
    spell('');
    setHeld(v);
  };

  const tap = (i: number) => {
    const here = through[i].filter(open);
    if (!here.length) return;
    play.say(null);
    if (held) {
      const k = here.find((j) => size(j) === words[held - 1].length);
      if (k !== undefined) return place(k, held);
      setHeld(0);
    }
    const k = now.current;
    if (here.includes(k)) {
      const other = here.find((j) => j !== k);
      if (other !== undefined) return go(other);
      if (play.at(k)) return lift(k);
      return;
    }
    go(
      here.find((j) => !play.at(j)) ?? here.find((j) => slots[j].down === slots[k].down) ?? here[0],
    );
  };

  const choices = (k: number, t: string) =>
    words.flatMap((w, j) =>
      w.length === size(k) && w.startsWith(t) && !s.cells.some((_, m) => play.at(m) === j + 1)
        ? [j + 1]
        : [],
    );

  const onKey = (key: string) => {
    if (!live) return false;
    const k = now.current;
    if (key.startsWith('Arrow')) {
      const by = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
      const n = slots.length;
      let j = (k + by + n) % n;
      while (!open(j)) j = (j + by + n) % n;
      setHeld(0);
      play.say(null);
      go(j);
    } else if (key === 'Backspace' || key === 'Delete') {
      if (typing.current) spell(typing.current.slice(0, -1));
      else lift(k);
    } else if (key === 'Escape') {
      if (!held && !typing.current) return false;
      setHeld(0);
      spell('');
    } else if (key === 'Enter') {
      const c = typing.current ? choices(k, typing.current) : [];
      if (!c.length) return false;
      place(k, c[0]);
    } else if (/^[a-zA-Z]$/.test(key)) {
      setHeld(0);
      let t = typing.current + key.toLowerCase();
      let c = choices(k, t);
      if (!c.length) {
        t = key.toLowerCase();
        c = choices(k, t);
      }
      if (!c.length) {
        spell('');
        play.say(`No ${size(k)}-letter word left starts with ${up(t)}.`);
      } else if (c.length === 1) place(k, c[0]);
      else {
        play.say(null);
        spell(t);
      }
    } else return false;
    return true;
  };
  keys.current = onKey;

  const done = !!result?.winners.length;
  const shown = letters(s, slots, s.cells, sel);
  const clash = clashes(s, slots, s.cells);
  const slot = slots[sel];
  const holding = live && held && !s.cells.includes(held) ? held : 0;
  const want = holding ? words[holding - 1].length : size(sel);
  const cursor = slot.cells.find((i) => through[i].length === 1) ?? slot.cells[0];

  const cell = (i: number): Cell => {
    if (shape[i] === '.') return { hidden: true };
    const here = through[i];
    const mine = live && !holding && here.includes(sel);
    const maybe = !!holding && here.some((j) => open(j) && size(j) === want);
    const wrong = here.some((j) => play.isWrong(j));
    const fixed = here.some((j) => play.isFixed(j));
    const bad = wrong || clash.has(i);
    const l = up(shown[i]);
    let tone: Cell['tone'];
    if (done) tone = 'good';
    else if (bad) tone = 'bad';
    else if (mine || maybe) tone = 'accent';
    else if (fixed) tone = 'used';
    const where = here.map((j) => `${size(j)} ${slots[j].down ? 'down' : 'across'}`).join(' and ');
    return {
      content: l,
      label: `${where}, ${l || 'empty'}${bad ? ', wrong' : ''}`,
      tone,
      selected: false,
      disabled: !here.some(open),
      className: mine ? 'f-on' : undefined,
    };
  };

  let status = `${size(sel)} letters ${slot.down ? 'down' : 'across'}. Pick a word.`;
  if (holding) status = `Tap a ${want}-letter space for ${up(words[holding - 1])}.`;
  else if (typed) status = `${up(typed)}… Keep typing.`;
  else if (clash.size) status = 'Two words clash where they cross.';
  else if (!s.cells.includes(0)) status = 'Something is off. Look for a misplaced word.';
  else if (s.cells[sel])
    status = `Pick another word to swap, or take ${up(words[s.cells[sel] - 1])} out.`;

  const lengths = [...new Set(words.map((w) => w.length))];

  return (
    <Board accent="lilac" width={820} className="wordfit">
      <SheetHeader sheet={play} label="Words" />
      <div className="f-play">
        <div className="f-grid">
          <Grid
            columns={cols}
            rows={rows}
            look="tiles"
            gap={3}
            maxCell={48}
            label="Word grid"
            motion="place"
            cell={cell}
            {...(live ? { cursor, onCell: tap, onKey } : {})}
          />
        </div>
        {live && (
          <section className="f-list" aria-label="Word list">
            {lengths.map((n) => (
              <div className="f-group" key={n} data-on={n === want || undefined}>
                <span className="f-len" aria-hidden="true">
                  {n}
                </span>
                <div className="f-words">
                  {words.map((w, j) => {
                    if (w.length !== n) return null;
                    const v = j + 1;
                    const at = s.cells.indexOf(v);
                    const fixed = at >= 0 && play.isFixed(at);
                    return (
                      <button
                        key={w}
                        type="button"
                        className="f-word"
                        data-used={at >= 0 || undefined}
                        data-match={
                          (typed && n === want && at < 0 && w.startsWith(typed)) || undefined
                        }
                        aria-pressed={holding === v || undefined}
                        aria-label={at >= 0 ? `${up(w)}, ${fixed ? 'given' : 'placed'}` : up(w)}
                        disabled={fixed}
                        onClick={() => choose(v)}
                      >
                        {up(w)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
      <SheetControls sheet={play} status={status}>
        {live && s.cells[sel] > 0 && !holding && (
          <ToolButton onClick={() => lift(sel)}>Take out</ToolButton>
        )}
      </SheetControls>
    </Board>
  );
}
