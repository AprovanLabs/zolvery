import {
  DIFFICULTY,
  FASTEST_SOLVE,
  type GameDef,
  puzzleBank,
  type Result,
  refuse,
  type Strength,
  solved,
  turnOfDay,
} from 'zolvery';
import {
  COVERED,
  countsOf,
  type Field,
  type Flag,
  MINE,
  read,
  type Seen,
  STRIKES,
  shapeOf,
  spell,
  sure,
  uncover,
  unpack,
} from './field';
import bank from './puzzles.txt';

// `pnpm puzzles clear-the-mines` generates these.
const puzzles = puzzleBank(bank);

export type State = Seen & { counts: number[] };

const covered = (s: Seen) => s.seen.filter((v) => v === COVERED).length;
const cleared = (s: Seen) => covered(s) === s.total - s.hits;

function dig(s: State, i: number) {
  if (s.counts[i] === MINE) {
    s.seen[i] = MINE;
    s.flags[i] = 0;
    s.hits++;
    s.last = i;
  } else uncover(shapeOf(s.rows, s.cols), s.counts, s.seen, i, s.flags);
}

type Moves = {
  dig: (s: State, list: number[]) => void;
  flag: (s: State, list: Flag[]) => void;
  hint: (s: State) => void;
};

export function mines(): GameDef<State, Moves, Seen, string> & { view: (s: State) => Seen } {
  return {
    name: 'Clear the Mines',
    description:
      'Uncover every safe square. Each number counts the mines around it, and you never need to guess.',
    settings: { level: DIFFICULTY },
    daily: {
      optional: true,
      attempts: 1,
      distinct: 400,
      content: ({ day, random }) => {
        const f = unpack(puzzles.pick('medium', random, day));
        return spell(mirror(f, turnOfDay(random, day)));
      },
    },
    setup({ content, settings, random, daily }) {
      const level: Strength | null =
        daily || content ? null : ((settings.level as Strength) ?? 'medium');
      if (
        content !== null &&
        content !== undefined &&
        (typeof content !== 'string' || content.length > 1000)
      )
        throw new Error('A field is a short text');
      const f = content
        ? read(content)
        : mirror(unpack(puzzles.pick(level ?? 'medium', random)), turnOfDay(random));
      const g = shapeOf(f.rows, f.cols);
      const counts = countsOf(f);
      const seen = g.fill(COVERED);
      uncover(g, counts, seen, f.start);
      const s: State = {
        cols: f.cols,
        rows: f.rows,
        total: f.mines.length,
        seen,
        flags: g.fill(0),
        hits: 0,
        hints: 0,
        last: -1,
        level,
        counts,
      };
      if (cleared(s)) throw new Error('A field needs squares left to uncover');
      if (!solvable(s)) throw new Error('A field must be solvable without guessing');
      return s;
    },
    moves: {
      dig(s, list) {
        const g = shapeOf(s.rows, s.cols);
        if (!Array.isArray(list) || !list.length || list.length > g.size) refuse('Choose a square');
        for (const i of list) if (!g.isCell(i)) refuse('There is no such square');
        s.last = -1;
        const i = list[0];
        const v = s.seen[i];
        if (list.length === 1 && v !== COVERED) {
          // A number with all its flags opens the rest around it.
          if (v === MINE || v === 0) refuse('That square is already uncovered');
          const near = g.around[i];
          const marked = near.filter((j) => s.flags[j] || s.seen[j] === MINE).length;
          if (marked !== v)
            refuse(`Flag ${v} ${v === 1 ? 'mine' : 'mines'} around this number first`);
          list = near.filter((j) => s.seen[j] === COVERED && !s.flags[j]);
          if (!list.length) refuse('Nothing is left to uncover here');
        }
        for (const j of list) {
          if (s.flags[j]) refuse('Take the flag off first');
          if (s.seen[j] === COVERED && s.hits < STRIKES) dig(s, j);
        }
      },
      flag(s, list) {
        const g = shapeOf(s.rows, s.cols);
        if (!Array.isArray(list) || !list.length || list.length > g.size) refuse('Choose a square');
        for (const f of list) {
          if (!Array.isArray(f) || !g.isCell(f[0]) || (f[1] !== 0 && f[1] !== 1)) {
            refuse('There is no such square');
          }
          if (s.seen[f[0]] === COVERED) s.flags[f[0]] = f[1];
        }
      },
      hint(s) {
        let i = sure(s.rows, s.cols, s.seen, s.total)[0] ?? -1;
        if (i < 0) i = s.seen.findIndex((v, j) => v === COVERED && s.counts[j] !== MINE);
        dig(s, i);
        s.last = i;
        s.hints++;
      },
    },
    view({ counts, ...s }) {
      if (s.hits >= STRIKES) s.seen = s.seen.map((v, i) => (counts[i] === MINE ? MINE : v));
      return s;
    },
    end(s): Result | null {
      if (s.hits >= STRIKES) return { winners: [], label: `Hit ${STRIKES} mines` };
      if (!cleared(s)) return null;
      const out = solved(s.hints, s.level ? `Cleared ${s.level} field` : 'Cleared');
      if (s.hits) out.label += ` after hitting ${s.hits} ${s.hits === 1 ? 'mine' : 'mines'}`;
      return out;
    },
    bot(v) {
      const list = sure(v.rows, v.cols, v.seen, v.total);
      const wrong = list.filter((i) => v.flags[i]);
      if (wrong.length) return ['flag', wrong.map((i): Flag => [i, 0])];
      return list.length ? ['dig', list] : null;
    },
    boards: {
      today: {
        ...FASTEST_SOLVE,
        when: (s: State, f) => f.daily && f.won && s.hints === 0 && s.hits === 0,
      },
    },
  };
}

function mirror(f: Field, w: number) {
  const flip = (i: number) => {
    const y = Math.floor(i / f.cols);
    const x = i % f.cols;
    return (w & 1 ? f.rows - 1 - y : y) * f.cols + (w & 2 ? f.cols - 1 - x : x);
  };
  return { ...f, start: flip(f.start), mines: f.mines.map(flip).sort((a, b) => a - b) };
}

function solvable(s: State) {
  const g = shapeOf(s.rows, s.cols);
  const seen = s.seen.slice();
  while (seen.filter((v) => v === COVERED).length > s.total) {
    const list = sure(s.rows, s.cols, seen, s.total);
    if (!list.length) return false;
    for (const i of list) uncover(g, s.counts, seen, i);
  }
  return true;
}
