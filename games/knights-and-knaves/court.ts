import { DIFFICULTY, type GameDef, puzzleBank, type Result, refuse, type Strength } from 'zolvery';
import {
  answers,
  bit,
  type Claim,
  type Court,
  KNAVE,
  KNIGHT,
  type Mark,
  NAMES,
  read,
  TRIES,
} from './claims';
import bank from './puzzles.txt';

// `pnpm puzzles knights-and-knaves` generates these.
const puzzles = puzzleBank(bank);

type State = Court & { solution: number[] };
type Moves = {
  mark: (s: State, marks: Mark[]) => void;
  answer: (s: State) => void;
};

export function solve(claims: Claim[]): number[] | null {
  const all = answers(claims);
  return all.length === 1 ? claims.map((_, i) => (bit(all[0], i) ? KNIGHT : KNAVE)) : null;
}

export function court(): GameDef<State, Moves, Court, string> & { view: (s: State) => Court } {
  return {
    name: 'Knights and Knaves',
    description: 'Knights always tell the truth and knaves always lie. Work out who is which.',
    settings: { level: DIFFICULTY },
    daily: {
      optional: true,
      attempts: 1,
      distinct: 400,
      content: ({ day, random }) => puzzles.pick('medium', random, day),
    },
    setup({ content, settings, random, daily }) {
      const given = content !== null && content !== undefined;
      if (given && (typeof content !== 'string' || content.length > 100)) {
        throw new Error('A puzzle is a short text');
      }
      const level = given || daily ? null : ((settings.level as Strength) ?? 'medium');
      const claims = read(given ? content.trim() : puzzles.pick(level ?? 'medium', random));
      const solution = solve(claims);
      if (!solution) throw new Error('A puzzle must have exactly one solution');
      return {
        claims,
        names: random.shuffle(NAMES).slice(0, claims.length).sort(),
        flip: random.int(0, 63),
        cells: claims.map(() => 0),
        misses: 0,
        done: false,
        level,
        solution,
      };
    },
    moves: {
      mark(s, marks) {
        if (!Array.isArray(marks) || !marks.length || marks.length > 40) refuse('Choose someone');
        for (const m of marks) {
          if (!Array.isArray(m)) refuse('Choose someone');
          const [i, v] = m;
          if (!Number.isInteger(i) || i < 0 || i >= s.cells.length) refuse('There is no one there');
          if (v !== 0 && v !== KNIGHT && v !== KNAVE) refuse('Choose knight or knave');
          s.cells[i] = v;
        }
      },
      answer(s) {
        if (s.cells.includes(0)) refuse('Mark everyone first');
        if (s.cells.every((v, i) => v === s.solution[i])) s.done = true;
        else if (++s.misses >= TRIES) {
          s.cells = s.solution.slice();
          s.done = true;
        }
      },
    },
    view: ({ solution: _, ...seen }) => seen,
    end(s): Result | null {
      if (!s.done) return null;
      if (s.misses >= TRIES) return { winners: [], label: 'Out of tries' };
      return {
        winners: [0],
        label: s.misses ? `Solved in ${s.misses + 1} tries` : 'Solved on the first try',
      };
    },
    bot(v) {
      const all = solve(v.claims);
      if (!all) return null;
      const marks = all.flatMap((x, i): Mark[] => (v.cells[i] === x ? [] : [[i, x]]));
      return marks.length ? ['mark', marks] : ['answer'];
    },
    boards: {
      today: {
        title: 'Fewest tries',
        period: 'day',
        order: 'asc',
        keep: 'first',
        when: (_, f) => f.daily && f.won,
        score: (s) => s.misses + 1,
        tiebreak: 'time',
      },
    },
  };
}
