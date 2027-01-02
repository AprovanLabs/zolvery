import {
  COURSE_OUT,
  type CourseMove,
  type CourseState,
  courseArgs,
  courseLayout,
  courseRace,
  type Odds,
  type Random,
  raceCourse,
  refuse,
  rollDice,
  type Strength,
} from 'zolvery';

export interface State extends CourseState {
  /** Whether each soldier is awake. */
  awake: boolean[];
  /** The square the king stands on. */
  king: number;
  /** The seat the king serves, or -1. */
  lord: number;
  /** What the latest move did to the king: 1 recruited him, 2 moved him. */
  royal: number;
}

export const COLS = 9;
export const EACH = 8;
export const CASTLE = 13;
/** The face marked X. */
export const X = 4;
export const FACES = [1, 2, 3, X];
/** The piece number of a move by the king. */
export const KING = 2 * EACH;

export const stride = (by: number) => (by === X ? 1 : by);
export const faceName = (by: number) => (by === X ? 'X' : String(by));

const row = (r: number, back = false) =>
  Array.from({ length: COLS }, (_, k) => r * COLS + (back ? COLS - 1 - k : k));
const first = [...row(2), ...row(1, true), ...row(0)];
export const ROUTES = [first, first.map((sq) => 3 * COLS - 1 - sq)];

export const COURSE = raceCourse({
  routes: ROUTES,
  each: EACH,
  start: 0,
  loop: COLS,
  out: true,
  stride,
});

export const LAYOUT = courseLayout(
  Array.from({ length: 3 * COLS }, (_, i) => [i % COLS, Math.floor(i / COLS) * 1.5] as const),
  { margin: 0.65 },
);

export const opening = () => Array.from({ length: 2 * EACH }, (_, i) => i % EACH);

const ahead = (step: number, n: number) => {
  const to = step + n;
  return to < 3 * COLS ? to : COLS + ((to - COLS) % (2 * COLS));
};
/** The squares `n` steps along a seat's route from square `sq`. */
export function walk(seat: number, sq: number, n: number): number[] {
  const r = ROUTES[seat];
  const k = r.indexOf(sq);
  return Array.from({ length: n }, (_, i) => r[ahead(k, i + 1)]);
}
const onSquare = (s: State, sq: number) => {
  for (let i = 0; i < s.at.length; i++) if (COURSE.square(s.at, i) === sq) return i;
  return -1;
};

/** Where the king goes when a soldier of `seat` lands on him: the next square free of friends. */
export function pushed(s: State, seat: number, from: number): number {
  for (const sq of walk(seat, s.king, 2 * COLS)) {
    if (sq === from) return sq;
    const j = onSquare(s, sq);
    if (j < 0 || COURSE.owner(j) !== seat) return sq;
  }
  return from;
}

export const recruits = (s: State, m: CourseMove) =>
  m.piece !== KING && COURSE.squareAt(m.owner, m.to) === s.king;

function kingMoves(s: State, counts: readonly number[]): CourseMove[] {
  const seat = s.turn;
  if (s.lord !== seat) return [];
  const r = ROUTES[seat];
  const out: CourseMove[] = [];
  counts.forEach((by, i) => {
    if (counts.indexOf(by) < i) return;
    const from = r.indexOf(s.king);
    const to = ahead(from, stride(by));
    const j = onSquare(s, r[to]);
    if (j >= 0 && COURSE.owner(j) === seat) return;
    out.push({
      piece: KING,
      owner: seat,
      by,
      from,
      land: to,
      to,
      size: 1,
      hit: j >= 0 ? [j] : [],
      joins: 0,
    });
  });
  return out;
}

export const ODDS: Odds<number>[] = FACES.map((value) => ({ value, p: 0.4375 }));

// The chance that a throw offers each distance, alone or with both dice.
const REACH = [0.75, 0.61, 0.61, 0.37, 0.25, 0.06];

/** What `seat` stands to gain from square `sq` on its next throw. */
function reach(s: State, seat: number, sq: number, held: Int8Array): number {
  let v = 0;
  const r = ROUTES[seat];
  const k = r.indexOf(sq);
  for (let n = 1; n <= 6; n++) {
    const to = r[ahead(k, n)];
    const j = held[to];
    if (j >= 0 && COURSE.owner(j) !== seat) v += REACH[n - 1] * (s.awake[j] ? 1.2 : 1);
    else if (to === s.king && s.lord !== seat) v += REACH[n - 1] * 0.5;
  }
  return v;
}

export const race = courseRace<State>({
  course: () => COURSE,
  roll: (random) => rollDice(random, 2, FACES),
  split: true,
  now: (s) => ({ may: (i, by) => by === X || s.awake[i] }),
  moves(s, list, counts) {
    const out: CourseMove[] = [];
    for (const m of list) {
      if (!recruits(s, m)) {
        out.push(m);
        continue;
      }
      if (s.lord === m.owner) continue;
      const j = onSquare(s, pushed(s, m.owner, COURSE.squareAt(m.owner, m.from)));
      out.push(j >= 0 && !m.hit.includes(j) ? { ...m, hit: [...m.hit, j] } : m);
    }
    const all = out.concat(kingMoves(s, counts));
    // An X and a 1 go equally far, so the 1 is spent and the X kept.
    return all.filter((m) => m.by !== X || !all.some((o) => o.piece === m.piece && o.by === 1));
  },
  apply(s, m) {
    const to = COURSE.squareAt(m.owner, m.to);
    if (m.piece === KING) {
      for (const j of m.hit) s.at[j] = COURSE_OUT;
      s.king = to;
      s.royal = 2;
      return;
    }
    s.royal = 0;
    if (to === s.king) {
      s.king = pushed(s, m.owner, COURSE.squareAt(m.owner, m.from));
      s.lord = m.owner;
      s.royal = 1;
    }
    COURSE.apply(s.at, m);
    s.awake[m.piece] = true;
  },
  winner: (s) => (!COURSE.alive(s.at, 1) ? 0 : !COURSE.alive(s.at, 0) ? 1 : -1),
  limit: 500,
  bot: {
    odds: ODDS,
    noise: 40,
    slip: 22,
    nodes: 200,
    key: (s) => `${s.king},${s.lord}`,
    worth(s, careful) {
      const out = [0, 0];
      const held = new Int8Array(3 * COLS).fill(-1);
      for (let i = 0; i < s.at.length; i++) {
        const sq = COURSE.square(s.at, i);
        if (sq >= 0) held[sq] = i;
      }
      for (let i = 0; i < s.at.length; i++) {
        if (s.at[i] === COURSE_OUT) continue;
        const o = COURSE.owner(i);
        out[o] += 20;
        if (!s.awake[i]) continue;
        out[o] += 5 + Math.min(s.at[i], COLS + 4) * 0.2;
        // Whoever throws next is likelier to cash in.
        if (careful) out[o] += (s.turn === o ? 7 : 4) * reach(s, o, COURSE.square(s.at, i), held);
      }
      if (s.lord >= 0) {
        out[s.lord] += 9;
        if (careful) out[s.lord] += (s.turn === s.lord ? 7 : 4) * reach(s, s.lord, s.king, held);
      }
      return out;
    },
  },
});

export const start = (random: Random) =>
  race.start(
    2,
    {
      at: opening(),
      awake: Array<boolean>(2 * EACH).fill(false),
      king: CASTLE,
      lord: -1,
      royal: 0,
    },
    random,
  );

/** The index of an X still to play, or -1. */
export const spareX = (s: State) => s.dice.findIndex((d, i) => d === X && !s.spent[i]);

/** Throws an unplayed X again. */
export function rethrow(s: State, random: Random) {
  const i = spareX(s);
  if (i < 0) refuse('Only an X can be thrown again');
  const dice = s.dice.slice();
  dice[i] = rollDice(random, 1, FACES)[0];
  s.dice = dice;
  s.thrown = { seat: s.turn, dice };
  s.throws++;
  s.passed = [];
  if (!race.moves(s).length) race.settle(s, random);
}

/** The computer's choice. It throws an X again when one step gains it nothing. */
export function choose(s: State, strength: Strength, random: Random) {
  const m = race.choose(s, strength, random);
  if (!m) return ['roll'] as ['roll'];
  if (strength !== 'easy' && spareX(s) >= 0 && !m.hit.length && !recruits(s, m)) {
    const useful = race
      .moves(s)
      .some(
        (x) =>
          x.by === X &&
          (x.hit.length > 0 || recruits(s, x) || (x.piece !== KING && !s.awake[x.piece])),
      );
    if (!useful) return ['rethrow'] as ['rethrow'];
  }
  return ['move', courseArgs(m)] as ['move', ReturnType<typeof courseArgs>];
}
