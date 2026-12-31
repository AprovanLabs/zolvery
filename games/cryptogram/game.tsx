import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  Keypad,
  puzzleBank,
  SheetControls,
  SheetHeader,
  type Strength,
  sheetPuzzle,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import {
  type Coded,
  commonest,
  encode,
  isLetter,
  letterOf,
  numberOf,
  type Puzzle,
  shape,
  write,
} from './cipher';
import bank from './puzzles.txt';
import './style.css';

export const puzzles = puzzleBank(bank);

/** Letters given away at each difficulty. */
const GIVEN: Record<Strength, number> = { easy: 5, medium: 3, hard: 1 };

// The answer read for a puzzle, kept beside it so the view never shows it.
const read = new WeakMap<Puzzle, Coded>();

function load(text: string): Puzzle {
  const c = encode(text);
  read.set(c.puzzle, c);
  return c.puzzle;
}

function solve(p: Puzzle): number[] | null {
  const known = read.get(p);
  if (known) return known.solution;
  const want = shape(p.code);
  const line = bank.split('\n').find((l) => l.length === p.code.length && shape(l) === want);
  return line ? encode(line).solution : null;
}

export const game = defineGame(
  sheetPuzzle<Puzzle>({
    name: 'Cryptogram',
    description: 'Crack a letter-for-letter code to read a hidden sentence.',
    make: (level, random, day) => `${GIVEN[level]}|${puzzles.pick(level, random, day)}`,
    read: load,
    distinct: puzzles.count('medium'),
    solve,
    most: 26,
    given: (p) => read.get(p)?.given ?? [],
    write,
    // Hints give away the commonest letter left.
    next: (s) => {
      const l = commonest(s.code).find(
        (c) => s.cells[s.keys.indexOf(c)] !== s.solution[s.keys.indexOf(c)],
      );
      return l ? s.keys.indexOf(l) : -1;
    },
  }),
);

const up = (l: string) => l.toUpperCase();
const prose = (t: string) =>
  t.replace(/(^|[.!?] )([a-z])/g, (_, a, b) => a + up(b)).replace(/\bi\b/g, 'I');

interface Spot {
  ch: string;
  /** Place in the sentence. */
  at: number;
  /** The cell it belongs to, or -1 for punctuation. */
  cell: number;
}

export default function View({ move, result }: ViewProps<typeof game>) {
  // Letters are heard before the shared undo keys, so U and Z can be typed.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const play = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'letter', many: 'letters' },
  });
  const { state: s, live } = play;
  const { words, spots } = useMemo(() => {
    const words: Spot[][] = [];
    const spots: Spot[] = [];
    let at = 0;
    for (const w of s.code.split(' ')) {
      const word = [...w].map((ch) => ({
        ch,
        at: at++,
        cell: isLetter(ch) ? s.keys.indexOf(ch) : -1,
      }));
      at++;
      words.push(word);
      spots.push(...word.filter((x) => x.cell >= 0));
    }
    return { words, spots };
  }, [s.code, s.keys]);

  const open = spots.filter((x) => !play.isFixed(x.cell));
  const find = (from: number, by: number, want: (x: Spot) => boolean) => {
    const n = spots.length;
    const i = spots.findIndex((x) => x.at === from);
    for (let k = 1; k <= n; k++) {
      const x = spots[(((i + by * k) % n) + n) % n];
      if (want(x)) return x;
    }
    return undefined;
  };
  const empty = (x: Spot) => !play.at(x.cell);
  const free = (x: Spot) => !play.isFixed(x.cell);

  const [cursor, setCursor] = useState(() => (open.find(empty) ?? open[0]).at);
  const now = useRef(cursor);
  now.current = cursor;
  const box = useRef<HTMLDivElement>(null);
  const go = (x: Spot | undefined) => {
    if (!x) return;
    now.current = x.at;
    setCursor(x.at);
    if (box.current?.contains(document.activeElement)) {
      box.current.querySelector<HTMLElement>(`[data-at="${x.at}"]`)?.focus({ preventScroll: true });
    }
  };
  const here = () => spots.find((x) => x.at === now.current)!;

  const press = (key: string) => {
    if (!live) return;
    const x = here();
    if (key === 'Backspace' || key === 'Delete') {
      if (play.at(x.cell)) return play.fill([[x.cell, 0]]);
      if (key === 'Delete') return;
      return go(find(x.at, -1, free));
    }
    const v = numberOf(key);
    if (key === x.ch)
      return play.say(`No letter stands for itself, so ${up(x.ch)} can't be ${up(key)}.`);
    const held = s.cells.findIndex((_, i) => play.at(i) === v);
    if (held >= 0 && play.isFixed(held)) return play.say(`${up(key)} is already taken.`);
    play.fill([[x.cell, v]]);
    go(find(x.at, 1, empty));
  };
  keys.current = (k) => {
    if (!live) return false;
    if (/^[a-zA-Z]$/.test(k)) press(k.toLowerCase());
    else if (k === 'Backspace' || k === 'Delete') press(k);
    else if (k === 'ArrowRight' || k === 'ArrowDown') go(find(now.current, 1, free));
    else if (k === 'ArrowLeft' || k === 'ArrowUp') go(find(now.current, -1, free));
    else if (k === 'Enter' || k === ' ') go(find(now.current, 1, empty));
    else return false;
    return true;
  };

  // A hint that fills the chosen letter moves on to the next empty one.
  const helped = useRef(s.hints);
  useEffect(() => {
    if (helped.current === s.hints) return;
    helped.current = s.hints;
    if (!empty(here())) go(find(now.current, 1, empty));
  });

  const cur = spots.find((x) => x.at === cursor)!;
  const done = !!result?.winners.length;
  const used = new Set(s.cells);
  const locked = new Set((s.fixed ?? []).map((i) => s.cells[i]));
  const sentence = [...s.code]
    .map((c) => (isLetter(c) ? letterOf(s.cells[s.keys.indexOf(c)]) || '_' : c))
    .join('');

  let status = 'Each coded letter stands for one real letter. Tap one and guess.';
  if (!s.cells.includes(0)) status = 'Something is off. Look for a wrong letter.';
  else if (play.started) status = `What does ${up(cur.ch)} stand for?`;

  return (
    <Board accent="sand" width={700} className="cryptogram">
      <SheetHeader sheet={play} label="Letters" />
      <div className="k-stage z-grow">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div
          className="k-text"
          role="group"
          aria-label="Coded sentence"
          ref={box}
          data-done={done || undefined}
        >
          {done ? (
            <p className="k-plain z-rise">{prose(sentence)}</p>
          ) : (
            words.map((w) => (
              <span className="k-word" key={w[0].at}>
                {w.map((x) => {
                  if (x.cell < 0) {
                    return (
                      <span
                        className="k-mark"
                        key={x.at}
                        data-high={x.ch === "'" || undefined}
                        aria-hidden="true"
                      >
                        {x.ch}
                      </span>
                    );
                  }
                  const l = up(letterOf(s.cells[x.cell]));
                  const fixed = play.isFixed(x.cell);
                  const wrong = play.isWrong(x.cell);
                  const on = live && x.at === cursor;
                  return (
                    <button
                      key={x.at}
                      type="button"
                      className="k-cell"
                      data-at={x.at}
                      data-fixed={fixed || undefined}
                      data-wrong={wrong || undefined}
                      data-on={on || undefined}
                      data-same={(live && !on && x.cell === cur.cell) || undefined}
                      tabIndex={on ? 0 : -1}
                      disabled={!live || fixed}
                      aria-current={on || undefined}
                      aria-label={`Code ${up(x.ch)}, ${l || 'empty'}${fixed ? ', given' : wrong ? ', wrong' : ''}`}
                      onClick={() => go(x)}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && keys.current(e.key)) {
                          e.preventDefault();
                        }
                      }}
                    >
                      <b>{l}</b>
                      <small>{up(x.ch)}</small>
                    </button>
                  );
                })}
              </span>
            ))
          )}
        </div>
      </div>
      <SheetControls
        sheet={{
          ...play,
          undo: () => {
            const before = s.cells.map((_, i) => play.at(i));
            play.undo();
            // Return to the letter the undone guess filled.
            const back = spots.find((x) => before[x.cell] && empty(x));
            go(back);
          },
        }}
        status={status}
      />
      {live && (
        <Keypad
          onKey={press}
          describe={(k) => {
            if (k.length !== 1) return undefined;
            const v = numberOf(k);
            if (locked.has(v)) return { tone: 'used', label: `${up(k)}, given` };
            return used.has(v) ? { className: 'k-used', label: `${up(k)}, used` } : undefined;
          }}
        />
      )}
    </Board>
  );
}
