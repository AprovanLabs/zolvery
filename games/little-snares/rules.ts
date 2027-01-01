import { defineGame, type Result, refuse } from 'zolvery';
import { packWay, readField, replay, sameAs, solve, solvedAt, unpackWay } from './snare';
import {
  entryOf,
  entryProblem,
  examplesOf,
  isName,
  knownWay,
  moves,
  namesOf,
  promptOf,
  readWeek,
  type Secret,
  solves,
  spareOf,
  titleOf,
  todaysExamples,
  WEEK_COUNT,
  weekOf,
} from './week';

export const RATINGS = ['So-so', 'Clever', 'Brilliant'];

interface Round extends Secret {
  /** Where it came in the deal. */
  dealt: number;
  example: boolean;
  /** Moves the player used, 0 after giving up, or null while unplayed. */
  used: number | null;
  /** The player's own moves. */
  mine: string;
  rating: number | null;
}

type Phase = 'play' | 'rate' | 'build' | 'done';

interface State {
  week: string;
  extras: string;
  daily: boolean;
  challenge: boolean;
  /** The player already entered a puzzle this week. */
  entered: boolean;
  dealt: number;
  rounds: Round[];
  at: number;
  phase: Phase;
  /** Boards a builder may not copy. */
  taken: string[];
  entry: Secret | null;
}

export interface Shown {
  title: string;
  board: string;
  limit: number;
  example: boolean;
  used: number | null;
  /** The moves to show once the round is over. */
  way: string;
}

export interface Seen {
  week: string;
  extras: string;
  daily: boolean;
  challenge: boolean;
  entered: boolean;
  phase: Phase;
  at: number;
  rounds: Shown[];
  taken: string[];
  entry: { title: string; board: string; limit: number } | null;
}

const builds = (s: { challenge: boolean; entered: boolean }) => !s.challenge && !s.entered;

function next(s: State) {
  s.at++;
  if (s.at < s.rounds.length) s.phase = 'play';
  else s.phase = builds(s) ? 'build' : 'done';
}

/** Ends a round. A shared puzzle is over at once. */
function finish(s: State) {
  if (s.challenge) next(s);
  else s.phase = 'rate';
}

function playing(s: State): Round {
  if (s.phase !== 'play') refuse('This puzzle is over');
  return s.rounds[s.at];
}

export const game = defineGame({
  name: 'Little Snares',
  description:
    'Lure imps into snares in puzzles other players built this week, then build one of your own.',
  daily: {
    content: ({ day }) => weekOf(day),
    distinct: WEEK_COUNT * 7,
  },
  setup: ({ content, daily, dealt, challenge, entered }): State => {
    // A shared puzzle brings everything it needs.
    const week = challenge ? { name: '', extras: '', puzzles: [] } : readWeek(content);
    const rounds: Round[] = [];
    (challenge ? dealt.slice(0, 1) : dealt).forEach((d, i) => {
      const k = d.secret;
      if (!k || typeof k !== 'object' || !solves(k.board, k.way)) return;
      rounds.push({
        board: k.board,
        way: k.way,
        name: isName(k.name) ? k.name : 0,
        dealt: i,
        example: d.example,
        used: null,
        mine: '',
        rating: null,
      });
    });
    // Easiest first, so newcomers warm up.
    rounds.sort((a, b) => a.way.length - b.way.length || a.dealt - b.dealt);
    const build = builds({ challenge, entered });
    const taken = !build
      ? []
      : [
          ...examplesOf(week).map(([b]) => b),
          ...rounds.filter((r) => !r.example).map((r) => r.board),
        ];
    return {
      week: week.name,
      extras: week.extras,
      daily,
      challenge,
      entered,
      dealt: dealt.length,
      rounds,
      at: 0,
      phase: rounds.length ? 'play' : build ? 'build' : 'done',
      taken,
      entry: null,
    };
  },
  moves: {
    solve(s, way: string) {
      const r = playing(s);
      const steps = unpackWay(way);
      if (!steps || steps.length > r.way.length) refuse(`You have ${r.way.length} moves`);
      const f = readField(r.board);
      const end = replay(f, steps);
      if (!end || !solvedAt(f, end)) refuse('Catch every imp first');
      r.used = steps.length;
      r.mine = way;
      finish(s);
    },
    quit(s) {
      playing(s).used = 0;
      finish(s);
    },
    rate(s, n: number) {
      if (s.phase !== 'rate') refuse('Finish the puzzle first');
      if (!Number.isInteger(n) || n < 1 || n > RATINGS.length) refuse('Choose a rating');
      s.rounds[s.at].rating = n;
      next(s);
    },
    /** Leaves the puzzles still to play and goes to building. */
    build(s) {
      if (!builds(s) || (s.phase !== 'play' && s.phase !== 'rate')) refuse('You can’t build now');
      s.at = s.rounds.length;
      s.phase = 'build';
    },
    enter(s, e: Secret) {
      if (s.phase !== 'build') refuse('You can’t enter a puzzle now');
      if (!e || typeof e !== 'object') refuse('Build a puzzle first');
      if (!isName(e.name)) refuse('Choose a name');
      const why = entryProblem(e.board, e.way, s.extras, s.taken);
      if (why) refuse(why);
      s.entry = { board: e.board, way: e.way, name: e.name };
      s.phase = 'done';
    },
    /** Ends without entering a puzzle. */
    finish(s) {
      if (s.phase !== 'build') refuse('Finish playing first');
      s.phase = 'done';
    },
  },
  view: (s): Seen => ({
    week: s.week,
    extras: s.extras,
    daily: s.daily,
    challenge: s.challenge,
    entered: s.entered,
    phase: s.phase,
    at: s.at,
    rounds: s.rounds.map((r, i) => ({
      title: titleOf(r.board, r.name),
      board: i <= s.at ? r.board : '',
      limit: r.way.length,
      example: r.example,
      used: r.used,
      way: r.used === null ? '' : r.used ? r.mine : r.way,
    })),
    taken: s.phase === 'build' ? s.taken : [],
    entry: s.entry && {
      title: titleOf(s.entry.board, s.entry.name),
      board: s.entry.board,
      limit: s.entry.way.length,
    },
  }),
  end: (s): Result | null => {
    if (s.phase !== 'done') return null;
    const won = s.rounds.filter((r) => r.used).length;
    if (s.challenge) {
      const r = s.rounds[0];
      if (!r) return { winners: [], label: 'This puzzle can’t be played' };
      return r.used
        ? { winners: [0], label: `Solved in ${moves(r.used)}` }
        : { winners: [], label: 'The imps got away' };
    }
    const played = s.rounds.filter((r) => r.used !== null).length;
    const tally = played ? `Solved ${won} of ${played}` : '';
    if (s.entry) {
      const made = s.daily ? 'entered a puzzle' : 'built a puzzle';
      const label = tally ? `${tally} and ${made}` : made[0].toUpperCase() + made.slice(1);
      return { winners: [0], label };
    }
    return { winners: won ? [0] : [], label: tally || 'No puzzles played' };
  },
  bot: (v, { content, random }) => {
    if (v.phase === 'play') {
      const r = v.rounds[v.at];
      const way = knownWay(r.board);
      if (way && way.length <= r.limit) return ['solve', way];
      const f = readField(r.board);
      const found = solve(f, f.start, r.limit, 150).way;
      return found ? ['solve', packWay(found)] : ['quit'];
    }
    if (v.phase === 'rate') return ['rate', random.int(2, 3)];
    if (v.phase === 'build') {
      if (!content) return ['finish'];
      const [board, way] = spareOf(content);
      if (entryProblem(board, way, v.extras, v.taken)) return ['finish'];
      return ['enter', { board, way, name: namesOf(content)[content.puzzles.length - 1] }];
    }
    return null;
  },
  boards: {
    week: {
      title: 'This week’s puzzles',
      period: 'week',
      when: (_, f) => f.daily,
      votes: { style: 'play', range: [1, 3], showcase: 10 },
      prompt: ({ content }) => promptOf(readWeek(content)),
      entry: (s) => s.entry && entryOf(s.entry),
      examples: ({ content, day }) => {
        const week = readWeek(content);
        const names = namesOf(week);
        const all = examplesOf(week);
        return todaysExamples(week, day).map(({ at, tier }) => {
          const [board, way] = all[at];
          const secret = { board, way, name: names[at] };
          return { entry: entryOf(secret), secret, group: tier };
        });
      },
      deal: {
        count: 3,
        each: 1,
        secret: (s) => s.entry,
        group: (s) => (s.entry ? sameAs(s.entry.board) : ''),
        judge: (s) => {
          const out: (number | null)[] = Array(s.dealt).fill(null);
          for (const r of s.rounds) out[r.dealt] = r.rating;
          return out;
        },
      },
    },
  },
});
