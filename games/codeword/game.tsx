import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Keypad,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  useKeys,
  useSheet,
  type ViewProps,
} from 'zolvery';
import {
  type Coded,
  encode,
  letterOf,
  next,
  numberOf,
  type Puzzle,
  recall,
  ripest,
  slotsOf,
  write,
} from './code';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles codeword` generates these.
const puzzles = puzzleBank(bank);

// The answer read for a puzzle, kept beside it so the view never shows it.
const read = new WeakMap<Puzzle, Coded>();

export const game = defineGame(
  sheetPuzzle<Puzzle>({
    name: 'Codeword',
    description: 'Work out which letter each number hides to fill a grid of crossing words.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read: (text) => {
      const c = encode(text);
      read.set(c.puzzle, c);
      return c.puzzle;
    },
    distinct: puzzles.count('medium'),
    solve: (p) => read.get(p)?.solution ?? recall(bank, p),
    most: 26,
    given: (p) => read.get(p)?.given ?? [],
    write,
    next,
  }),
);

const up = (v: number) => letterOf(v).toUpperCase();

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

interface Spot {
  at: number;
  /** The word being filled. */
  k: number;
}

export default function View({ move, result }: ViewProps<typeof game>) {
  // Letters are heard before the shared undo keys, so U and Z can be typed.
  const keys = useRef<(k: string) => boolean>(() => false);
  useKeys((k) => keys.current(k));
  const sheet = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'letter', many: 'letters' },
  });
  const { state: s, live } = sheet;
  const { rows, cols, code } = s;
  const { slots, through } = useMemo(() => {
    const slots = slotsOf({ rows, cols, code });
    const through: number[][] = code.map(() => []);
    slots.forEach((slot, k) => {
      for (const i of slot.cells) through[i].push(k);
    });
    return { slots, through };
  }, [rows, cols, code]);

  const cellOf = (i: number) => code[i] - 1;
  const filled = (i: number) => sheet.at(cellOf(i)) > 0;
  const free = (i: number) => code[i] > 0 && !sheet.isFixed(cellOf(i));
  /** The first empty square of word `k`, or its first open one. */
  const enter = (k: number): Spot | null => {
    const cells = slots[k].cells;
    const at = cells.find((i) => !filled(i)) ?? cells.find(free);
    return at === undefined ? null : { at, k };
  };
  const onward = (): Spot | null => {
    const k = ripest(slots, filled);
    return k < 0 ? null : enter(k);
  };

  const [spot, setSpot] = useState<Spot>(() => {
    const at = code.findIndex((_, i) => free(i));
    return onward() ?? { at, k: through[at][0] };
  });
  const now = useRef(spot);
  now.current = spot;
  const go = (to: Spot | null) => {
    if (!to) return;
    now.current = to;
    setSpot(to);
  };

  /** Picks the word through square `i`, keeping the direction when it can. */
  const choose = (i: number, down: boolean, stay = -1) => {
    const here = through[i];
    if (here.includes(stay)) return go({ at: i, k: stay });
    const open = here.filter((k) => slots[k].cells.some((j) => !filled(j)));
    const from = open.length ? open : here;
    go({ at: i, k: from.find((k) => slots[k].down === down) ?? from[0] });
  };
  const turn = () => {
    const { at, k } = now.current;
    const other = through[at].find((j) => j !== k);
    if (other !== undefined) go({ at, k: other });
  };
  const tap = (i: number) => {
    sheet.say(null);
    const { at, k } = now.current;
    if (i === at) return turn();
    if (free(i)) return choose(i, slots[k].down, k);
    // A starter square leads into its word.
    for (const j of through[i]) {
      const to = enter(j);
      if (to) return go(to);
    }
  };

  const advance = () => {
    const { at, k } = now.current;
    const cells = slots[k].cells;
    const p = cells.indexOf(at);
    const gap = [...cells.slice(p + 1), ...cells.slice(0, p)].find((i) => !filled(i));
    go(gap === undefined ? onward() : { at: gap, k });
  };

  const press = (key: string): boolean => {
    if (!live) return false;
    const { at, k } = now.current;
    const c = cellOf(at);
    const arrow = ARROWS[key];
    if (arrow) {
      const down = arrow[0] !== 0;
      let r = Math.floor(at / cols) + arrow[0];
      let q = (at % cols) + arrow[1];
      while (r >= 0 && q >= 0 && r < rows && q < cols) {
        const j = r * cols + q;
        if (free(j)) {
          const along = through[j].find((w) => slots[w].down === down);
          go({ at: j, k: along ?? through[j][0] });
          break;
        }
        r += arrow[0];
        q += arrow[1];
      }
      return true;
    }
    if (key === ' ') {
      turn();
      return true;
    }
    if (key === 'Enter') {
      for (let d = 1; d <= slots.length; d++) {
        const j = (k + d) % slots.length;
        if (slots[j].cells.some((i) => !filled(i))) {
          go(enter(j));
          break;
        }
      }
      return true;
    }
    if (key === 'Backspace' || key === 'Delete') {
      if (sheet.at(c)) sheet.fill([[c, 0]]);
      else if (key === 'Backspace') {
        const cells = slots[k].cells;
        const back = cells.slice(0, cells.indexOf(at)).reverse().find(free);
        if (back !== undefined) go({ at: back, k });
      }
      return true;
    }
    if (!/^[a-zA-Z]$/.test(key)) return false;
    const v = numberOf(key.toLowerCase());
    const held = s.cells.findIndex((_, i) => sheet.at(i) === v);
    if (held >= 0 && sheet.isFixed(held)) {
      sheet.say(`${up(v)} is already ${held + 1}.`);
      return true;
    }
    sheet.say(null);
    const was = sheet.at(c);
    sheet.fill([[c, v]]);
    const cells = slots[k].cells;
    if (was && was !== v && cells.every(filled)) {
      // Correcting a full word walks along it.
      const after = cells.slice(cells.indexOf(at) + 1).find(free);
      if (after !== undefined) go({ at: after, k });
    } else advance();
    return true;
  };
  keys.current = press;

  // A hint that fills the chosen square moves on.
  const helped = useRef(s.hints);
  useEffect(() => {
    if (helped.current === s.hints) return;
    helped.current = s.hints;
    if (filled(now.current.at)) advance();
  });

  const done = !!result?.winners.length;
  const word = slots[spot.k];
  const mine = cellOf(spot.at);

  const cell = (i: number): Cell => {
    if (!code[i]) return { hidden: true };
    const c = cellOf(i);
    const l = up(s.cells[c]);
    const fixed = sheet.isFixed(c);
    const wrong = sheet.isWrong(c);
    const here = live && i === spot.at;
    const same = live && !here && c === mine;
    let tone: Cell['tone'];
    if (done) tone = 'good';
    else if (wrong) tone = 'bad';
    else if (same) tone = 'accent';
    else if (fixed) tone = 'used';
    const marks = [fixed && !done && 'cw-given', wrong && 'cw-wrong', same && 'cw-same'];
    return {
      content: l ? <span className="cw-letter">{l}</span> : null,
      note: String(code[i]),
      label: `${code[i]}, ${l || 'empty'}${fixed ? ', given' : wrong ? ', wrong' : ''}`,
      tone,
      color: live && word.cells.includes(i) ? 'var(--cw-word)' : undefined,
      selected: here && !wrong ? true : undefined,
      className: marks.filter(Boolean).join(' ') || undefined,
    };
  };

  let status = 'Each number stands for one letter. Find the words.';
  if (!s.cells.includes(0)) status = 'Something is off. Look for a wrong letter.';
  else if (sheet.started) {
    status = `Which letter is ${code[spot.at]}? ${word.cells.length} letters ${word.down ? 'down' : 'across'}.`;
  }

  return (
    <Board accent="sea" width={480} className="codeword">
      <SheetHeader sheet={sheet} label="Letters" />
      <Grid
        columns={cols}
        rows={rows}
        look="tiles"
        gap={3}
        maxCell={Math.round(340 / Math.max(rows, cols))}
        label="Codeword grid"
        motion={false}
        cell={cell}
        {...(live ? { cursor: spot.at, onCell: tap, onKey: press } : {})}
      />
      {live && (
        <Keypad
          onKey={press}
          describe={(k) => {
            if (k.length !== 1) return undefined;
            const v = numberOf(k);
            const c = s.cells.indexOf(v);
            if (c < 0) return undefined;
            const fixed = sheet.isFixed(c);
            return {
              label: `${up(v)}, ${fixed ? 'given' : 'used'} for ${c + 1}`,
              tone: fixed ? 'used' : undefined,
              className: fixed ? 'cw-key' : 'cw-key cw-used',
              content: (
                <>
                  {up(v)}
                  <small aria-hidden="true">{c + 1}</small>
                </>
              ),
            };
          }}
        />
      )}
      <SheetControls
        sheet={{
          ...sheet,
          undo: () => {
            const before = s.cells.map((_, i) => sheet.at(i));
            sheet.undo();
            // Return to the letter the undone guess filled.
            const c = before.findIndex((v, i) => v && !sheet.at(i));
            if (c < 0) return;
            const back = word.cells.find((i) => cellOf(i) === c) ?? code.indexOf(c + 1);
            choose(back, word.down, spot.k);
          },
        }}
        status={status}
      />
    </Board>
  );
}
