import { useEffect, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  Controls,
  type Dir,
  defineGame,
  FASTEST_SOLVE,
  Grid,
  grid,
  HintButton,
  Keypad,
  refuse,
  solved,
  useDraft,
  useEdits,
  type ViewProps,
} from 'zolvery';
import {
  advance,
  apply,
  type Edit,
  type Entry,
  entryAt,
  layout,
  nameOf,
  type Sheet,
  type Spot,
  skip,
  spell,
} from './crossword';
import { banked, count, forDay, read, recall } from './puzzles';
import './style.css';

interface State extends Sheet {
  rows: number;
  cols: number;
  solution: string;
  clues: string[];
  /** Checks and reveals used. */
  hints: number;
  /** The entry being answered, once whole answers are given as in mini mode. */
  at?: number;
}

/** The most edits one move carries. */
const MOST = 81;

const write = (s: State, e: Edit) => Object.assign(s, apply(s, e));

export const game = defineGame({
  name: 'Crossword',
  description: 'A quick mini crossword with a new grid every day.',
  daily: {
    optional: true,
    attempts: 1,
    content: ({ day }) => {
      const { i, round } = forDay(day);
      return banked(i, round);
    },
  },
  setup: ({ content, random }): State => {
    const p = read(content ?? banked(random.int(0, count() - 1)));
    return { ...p, grid: p.solution.replace(/[a-z]/g, '.'), wrong: [], hints: 0 };
  },
  moves: {
    fill(s, edits: Edit[]) {
      const g = grid(s.rows, s.cols);
      if (!Array.isArray(edits) || !edits.length || edits.length > MOST) {
        refuse('Choose a cell to fill');
      }
      for (const e of edits) {
        if (!Array.isArray(e) || e.length !== 2) refuse('Choose a cell to fill');
        const [i, k] = e;
        if (!g.isCell(i) || s.grid[i] === '#') refuse('There is no such cell');
        if (typeof k !== 'string' || !/^[a-zA-Z.]$/.test(k)) refuse('Use a letter from A to Z');
        write(s, [i, k.toLowerCase()]);
      }
    },
    // Chooses entry `k`, or fills it with a whole word and goes on to the next with a gap.
    answer(s, given: [entry: number, word?: string]) {
      if (!Array.isArray(given)) refuse('Choose a clue');
      const [k, word] = given;
      const { entries } = layout(s.grid, s.rows, s.cols);
      const e = Number.isInteger(k) ? entries[k] : undefined;
      if (!e) refuse('Choose a clue');
      if (word === undefined) {
        s.at = k;
        return;
      }
      if (typeof word !== 'string' || !/^[a-zA-Z]+$/.test(word)) refuse('Use letters from A to Z');
      if (word.length !== e.cells.length) refuse(`${nameOf(e)} has ${e.cells.length} letters`);
      e.cells.forEach((i, n) => {
        write(s, [i, word[n].toLowerCase()]);
      });
      s.at = (k + 1) % entries.length;
      for (let n = 1; n < entries.length; n++) {
        const j = (k + n) % entries.length;
        if (entries[j].cells.some((i) => s.grid[i] === '.')) {
          s.at = j;
          break;
        }
      }
    },
    check(s) {
      if (!/[a-z]/.test(s.grid)) refuse('Fill in a letter first');
      s.wrong = [];
      for (let i = 0; i < s.grid.length; i++) {
        if (s.grid[i] !== '.' && s.grid[i] !== s.solution[i]) s.wrong.push(i);
      }
      s.hints++;
    },
    // Fills `cell`, or the next unsolved cell after it when `cell` is already right.
    reveal(s, cell: number) {
      if (!grid(s.rows, s.cols).isCell(cell)) refuse('There is no such cell');
      let i = cell;
      while (s.grid[i] === s.solution[i]) i = (i + 1) % s.grid.length;
      write(s, [i, s.solution[i]]);
      s.hints++;
    },
  },
  view: ({ solution: _, ...seen }) => seen,
  end: (s) => (s.grid === s.solution ? solved(s.hints) : null),
  bot: (v, { content }) => {
    const solution = content ? read(content).solution : recall(v.grid, v.clues);
    if (!solution) return null;
    const edits: Edit[] = [];
    for (let i = 0; i < solution.length; i++) {
      if (v.grid[i] !== solution[i]) edits.push([i, solution[i]]);
    }
    return ['fill', edits];
  },
  boards: { today: FASTEST_SOLVE },
});

type Seen = ViewProps<typeof game>['state'];

const ARROWS: Record<string, Dir> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/** A clue chosen here or by voice, as `mini.ts` reads it. */
interface Chosen {
  k: number;
  at: number;
  was: string;
  hints: number;
}

/** The entry a draft chose, or -1 once a whole answer has moved on from it. */
function chosenIn(d: Chosen | null, s: Seen, entries: Entry[]): number {
  if (!d || !Number.isInteger(d.k) || !entries[d.k] || d.at !== (s.at ?? -1)) return -1;
  const now = spell(s.grid, entries[d.k]);
  return now !== d.was && !now.includes('.') && d.hints === s.hints ? -1 : d.k;
}

const spotIn = (e: Entry, letters: string): Spot => ({
  at: e.cells.find((i) => letters[i] === '.') ?? e.cells[0],
  down: e.down,
});

export default function View({ state: sent, move, myTurn, result }: ViewProps<typeof game>) {
  const edits = useEdits<Seen, Edit>(apply, (list) => move('fill', list), MOST);
  const s = edits.state;
  const [{ g, numbers, entries }] = useState(() => layout(sent.grid, sent.rows, sent.cols));
  // The chosen clue is shared with voice control.
  const [shared, share] = useDraft<Chosen | null>(null, 'clue', 'clue');
  const chosen = chosenIn(shared, sent, entries);
  const usual =
    sent.at !== undefined && entries[sent.at]
      ? sent.at
      : Math.max(
          0,
          entries.findIndex((x) => x.cells.some((i) => sent.grid[i] === '.')),
        );
  const [spot, setSpot] = useState<Spot>(() =>
    spotIn(entries[chosen >= 0 ? chosen : usual], sent.grid),
  );
  // Letters typed here never count as an answer given by voice.
  const typed = useRef(false);
  const put = (e: Edit) => {
    typed.current = true;
    edits.add(e);
  };
  const tag = JSON.stringify(shared);
  const [heard, setHeard] = useState({ tag, chosen, at: sent.at });
  if (heard.tag !== tag || heard.chosen !== chosen || heard.at !== sent.at) {
    setHeard({ tag, chosen, at: sent.at });
    const answered =
      heard.at !== sent.at ||
      (!typed.current && heard.tag === tag && heard.chosen >= 0 && chosen < 0);
    const to = answered
      ? entries[sent.at ?? -1]
        ? sent.at!
        : -1
      : heard.tag !== tag
        ? chosen
        : -1;
    if (to >= 0 && (answered || to !== entryAt(entries, spot.at, spot.down)))
      setSpot(spotIn(entries[to], sent.grid));
  }
  const [checked, setChecked] = useState<{ grid: string; hints: number } | null>(null);

  const k = entryAt(entries, spot.at, spot.down);
  const entry = entries[k];
  const { at } = spot;
  const down = entry.down;
  const here = { at, down };

  useEffect(() => {
    if (!myTurn || s.grid !== sent.grid) return;
    typed.current = false;
    const want: Chosen = {
      k,
      at: sent.at ?? -1,
      was: spell(sent.grid, entries[k]),
      hints: sent.hints,
    };
    if (chosen < 0 ? k !== usual : JSON.stringify(want) !== tag) share(want);
  });

  const go = (i: number, d = down) =>
    setSpot({ at: i, down: entries[entryAt(entries, i, d)].down });
  const turn = () => go(at, !down);
  const next = (by: number) => setSpot(skip(entries, s.grid, here, by));

  const press = (key: string) => {
    if (!myTurn) return false;
    const arrow = ARROWS[key];
    if (arrow) {
      const d = arrow[0] !== 0;
      if (d !== down && entries[entryAt(entries, at, d)].down === d) {
        go(at, d);
        return true;
      }
      let j = g.step(at, arrow);
      while (j >= 0 && s.grid[j] === '#') j = g.step(j, arrow);
      if (j >= 0) go(j, d);
      return true;
    }
    if (key === ' ') {
      turn();
      return true;
    }
    if (key === 'Enter') {
      next(1);
      return true;
    }
    if (key === 'Delete') {
      if (s.grid[at] !== '.') put([at, '.']);
      return true;
    }
    if (key === 'Backspace') {
      const p = entry.cells.indexOf(at);
      const i = s.grid[at] === '.' && p > 0 ? entry.cells[p - 1] : at;
      if (s.grid[i] !== '.') put([i, '.']);
      go(i);
      return true;
    }
    if (!/^[a-zA-Z]$/.test(key)) return false;
    const e: Edit = [at, key.toLowerCase()];
    if (s.grid[at] !== e[1]) put(e);
    setSpot(advance(entries, apply(s, e).grid, here));
    return true;
  };

  const cell = (i: number): Cell => {
    const c = s.grid[i];
    if (c === '#') return { tone: 'ink', disabled: true, label: 'Block' };
    const wrong = s.wrong.includes(i);
    const letter = c === '.' ? '' : c.toUpperCase();
    const where = entries
      .filter((e) => e.cells.includes(i))
      .map(nameOf)
      .join(' and ');
    let tone: Cell['tone'];
    if (result) tone = result.winners.length ? 'good' : undefined;
    else if (wrong) tone = 'bad';
    else if (myTurn && entry.cells.includes(i)) tone = 'soft';
    return {
      content: letter,
      note: numbers[i] ? String(numbers[i]) : undefined,
      label: `${where}, ${letter || 'empty'}${wrong ? ', wrong' : ''}`,
      tone,
      className: wrong ? 'c-wrong' : undefined,
    };
  };

  const check = async () => {
    const out = await edits.after(() => move('check'));
    if (out.ok) setChecked({ grid: s.grid, hints: s.hints + 1 });
  };

  let status = 'Tap the chosen cell again to switch direction.';
  let tone: 'good' | 'bad' | undefined;
  if (checked && checked.grid === s.grid && checked.hints === s.hints) {
    const n = s.wrong.length;
    tone = n ? 'bad' : 'good';
    status = n ? `${n} ${n === 1 ? 'letter is' : 'letters are'} wrong.` : 'No mistakes so far.';
  } else if (!s.grid.includes('.')) status = 'Something is off. Look for a wrong letter.';

  const list = (side: boolean) => (
    <section>
      <h3>{side ? 'Down' : 'Across'}</h3>
      <ol>
        {entries.map((e, n) =>
          e.down === side ? (
            <li key={n}>
              <button
                type="button"
                aria-current={(myTurn && n === k) || undefined}
                data-full={!e.cells.some((i) => s.grid[i] === '.') || undefined}
                disabled={!myTurn}
                onClick={() =>
                  setSpot({ at: e.cells.find((i) => s.grid[i] === '.') ?? e.cells[0], down: side })
                }
              >
                <b>{e.number}</b> <span>{s.clues[n]}</span>
              </button>
            </li>
          ) : null,
        )}
      </ol>
    </section>
  );

  return (
    <Board width={500} className="crossword">
      <Grid
        columns={s.cols}
        rows={s.rows}
        maxCell={58}
        label="Crossword grid"
        cell={cell}
        {...(myTurn
          ? {
              cursor: at,
              onCursor: (i: number) => go(i),
              onCell: (i: number) => (i === at ? turn() : go(i)),
              onKey: press,
            }
          : {})}
      />
      {myTurn && (
        <>
          <div className="c-bar">
            <button type="button" aria-label="Previous clue" onClick={() => next(-1)}>
              ‹
            </button>
            <p className="c-clue" aria-live="polite">
              <b>{nameOf(entry)}</b>
              <span>{s.clues[k]}</span>
            </p>
            <button type="button" aria-label="Next clue" onClick={() => next(1)}>
              ›
            </button>
          </div>
          <Keypad onKey={press} />
        </>
      )}
      <Controls status={myTurn ? status : null} tone={tone} hints={s.hints}>
        {myTurn && (
          <>
            <HintButton tool="check" onClick={check} disabled={!/[a-z]/.test(s.grid)} />
            <HintButton tool="reveal" onClick={() => void edits.after(() => move('reveal', at))}>
              Reveal letter
            </HintButton>
          </>
        )}
      </Controls>
      <div className="c-lists">
        {list(false)}
        {list(true)}
      </div>
    </Board>
  );
}
