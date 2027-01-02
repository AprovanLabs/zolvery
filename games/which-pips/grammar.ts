// Every secret rule Which Pips can hide: which dice count, and how they score.
import { type Strength, solutions } from 'zolvery';

export const DICE = 5;
type Row = readonly number[];
type Pick = (d: Row, i: number) => boolean;

export type Family = 'faces' | 'places' | 'matches' | 'neighbors' | 'compare' | 'around';

export const FAMILIES: Record<Family, { name: string; hint: string }> = {
  faces: { name: 'Faces', hint: 'It depends only on the face each die shows.' },
  places: { name: 'Places', hint: 'It depends only on where each die sits.' },
  matches: {
    name: 'Matches and extremes',
    hint: 'Look at matching dice, or the highest and lowest.',
  },
  neighbors: { name: 'Neighbors', hint: 'Compare each die with the dice beside it.' },
  compare: { name: 'Against one die', hint: 'Compare every die with one particular die.' },
  around: { name: 'Around an extreme', hint: 'Find the highest or lowest die and look around it.' },
};

export interface Which {
  id: string;
  family: Family;
  /** "the even dice" */
  words: string;
  /** 0 easy, 1 medium, 2 hard. */
  cost: number;
  pick: Pick;
  /** Always picks the same number of dice. */
  fixed?: boolean;
  /** Always picks dice of one face. */
  same?: boolean;
  /** Which extremes must be held by a single die. */
  sole?: ('hi' | 'lo')[];
}

const hi = (d: Row) => Math.max(...d);
const lo = (d: Row) => Math.min(...d);
const times = (d: Row, v: number) => d.filter((x) => x === v).length;
const beside = (d: Row, i: number) => [d[i - 1], d[i + 1]].filter((x) => x !== undefined);
const at =
  (...places: number[]): Pick =>
  (_, i) =>
    places.includes(i);
const NAMES = ['', 'ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];

const w = (
  family: Family,
  cost: number,
  id: string,
  words: string,
  pick: Pick,
  more: Partial<Which> = {},
): Which => ({
  id,
  family,
  cost,
  words,
  pick,
  ...more,
});

const fixed = { fixed: true };
const same = { same: true };

export const WHICH: Which[] = [
  w('faces', 0, 'even', 'the even dice', (d, i) => d[i] % 2 === 0),
  w('faces', 0, 'odd', 'the odd dice', (d, i) => d[i] % 2 === 1),
  w('faces', 0, 'high', 'the dice showing 4 or more', (d, i) => d[i] >= 4),
  w('faces', 0, 'low', 'the dice showing 3 or less', (d, i) => d[i] <= 3),
  w('faces', 0, 'top', 'the fives and sixes', (d, i) => d[i] >= 5),
  w('faces', 0, 'bottom', 'the ones and twos', (d, i) => d[i] <= 2),
  ...[1, 2, 3, 4, 5, 6].map((f) =>
    w('faces', 0, `f${f}`, `the ${NAMES[f]}`, (d, i) => d[i] === f, same),
  ),

  w('places', 0, 'ends', 'the two end dice', at(0, 4), fixed),
  w('places', 0, 'inner', 'the three middle dice', at(1, 2, 3), fixed),
  w('places', 0, 'left', 'the two leftmost dice', at(0, 1), fixed),
  w('places', 0, 'right', 'the two rightmost dice', at(3, 4), fixed),
  w('places', 1, 'odd-at', 'the 1st, 3rd and 5th dice', at(0, 2, 4), fixed),
  w('places', 1, 'even-at', 'the 2nd and 4th dice', at(1, 3), fixed),

  w('matches', 0, 'twin', 'the dice that match another die', (d, i) => times(d, d[i]) > 1),
  w('matches', 1, 'alone', 'the dice that match no other die', (d, i) => times(d, d[i]) === 1),
  w('matches', 0, 'max', 'every die showing the highest face', (d, i) => d[i] === hi(d), same),
  w('matches', 0, 'min', 'every die showing the lowest face', (d, i) => d[i] === lo(d), same),
  w('matches', 1, 'notmax', 'every die below the highest face', (d, i) => d[i] !== hi(d)),
  w('matches', 1, 'notmin', 'every die above the lowest face', (d, i) => d[i] !== lo(d)),
  w(
    'matches',
    1,
    'trim',
    'every die between the highest and lowest faces',
    (d, i) => d[i] !== hi(d) && d[i] !== lo(d),
  ),
  w(
    'matches',
    1,
    'extremes',
    'every die showing the highest or lowest face',
    (d, i) => d[i] === hi(d) || d[i] === lo(d),
  ),
  w(
    'matches',
    2,
    'second',
    'every die showing the second-highest face',
    (d, i) => d[i] === Math.max(0, ...d.filter((x) => x < hi(d))),
    same,
  ),

  w(
    'neighbors',
    1,
    'up-l',
    'the dice higher than their left neighbor',
    (d, i) => i > 0 && d[i] > d[i - 1],
  ),
  w(
    'neighbors',
    1,
    'down-l',
    'the dice lower than their left neighbor',
    (d, i) => i > 0 && d[i] < d[i - 1],
  ),
  w(
    'neighbors',
    1,
    'up-r',
    'the dice higher than their right neighbor',
    (d, i) => i < 4 && d[i] > d[i + 1],
  ),
  w(
    'neighbors',
    1,
    'down-r',
    'the dice lower than their right neighbor',
    (d, i) => i < 4 && d[i] < d[i + 1],
  ),
  w('neighbors', 1, 'pair', 'the dice beside a matching die', (d, i) =>
    beside(d, i).includes(d[i]),
  ),
  w('neighbors', 2, 'by-one', 'the dice beside a one', (d, i) => beside(d, i).includes(1)),
  w('neighbors', 2, 'by-six', 'the dice beside a six', (d, i) => beside(d, i).includes(6)),
  w(
    'neighbors',
    2,
    'peak',
    'the dice higher than both neighbors',
    (d, i) => i > 0 && i < 4 && d[i] > d[i - 1] && d[i] > d[i + 1],
  ),
  w(
    'neighbors',
    2,
    'dip',
    'the dice lower than both neighbors',
    (d, i) => i > 0 && i < 4 && d[i] < d[i - 1] && d[i] < d[i + 1],
  ),
  w('neighbors', 2, 'step', 'the dice one higher or lower than a neighbor', (d, i) =>
    beside(d, i).some((x) => Math.abs(x - d[i]) === 1),
  ),
  w('neighbors', 2, 'seven', 'the dice that make 7 with a neighbor', (d, i) =>
    beside(d, i).some((x) => x + d[i] === 7),
  ),

  ...(
    [
      ['first', 0, 'first'],
      ['last', 4, 'last'],
      ['center', 2, 'middle'],
    ] as const
  ).flatMap(([id, k, name]) => [
    w(
      'compare',
      k === 2 ? 2 : 1,
      `over-${id}`,
      `the dice higher than the ${name} die`,
      (d, i) => d[i] > d[k],
    ),
    w(
      'compare',
      k === 2 ? 2 : 1,
      `under-${id}`,
      `the dice lower than the ${name} die`,
      (d, i) => d[i] < d[k],
    ),
  ]),
  w(
    'compare',
    2,
    'over-ends',
    'the dice higher than both end dice',
    (d, i) => d[i] > d[0] && d[i] > d[4],
  ),
  w(
    'compare',
    2,
    'under-ends',
    'the dice lower than both end dice',
    (d, i) => d[i] < d[0] && d[i] < d[4],
  ),
  w(
    'compare',
    2,
    'span',
    'the dice valued between the two end dice',
    (d, i) => d[i] > Math.min(d[0], d[4]) && d[i] < Math.max(d[0], d[4]),
  ),

  w('around', 2, 'l-hi', 'the dice left of the highest die', (d, i) => i < d.indexOf(hi(d)), {
    sole: ['hi'],
  }),
  w('around', 2, 'r-hi', 'the dice right of the highest die', (d, i) => i > d.indexOf(hi(d)), {
    sole: ['hi'],
  }),
  w('around', 2, 'l-lo', 'the dice left of the lowest die', (d, i) => i < d.indexOf(lo(d)), {
    sole: ['lo'],
  }),
  w('around', 2, 'r-lo', 'the dice right of the lowest die', (d, i) => i > d.indexOf(lo(d)), {
    sole: ['lo'],
  }),
  w(
    'around',
    2,
    'by-hi',
    'the dice beside the highest die',
    (d, i) => Math.abs(i - d.indexOf(hi(d))) === 1,
    { sole: ['hi'] },
  ),
  w(
    'around',
    2,
    'by-lo',
    'the dice beside the lowest die',
    (d, i) => Math.abs(i - d.indexOf(lo(d))) === 1,
    { sole: ['lo'] },
  ),
  w(
    'around',
    2,
    'between',
    'the dice sitting between the highest and lowest dice',
    (d, i) => {
      const [a, b] = [d.indexOf(hi(d)), d.indexOf(lo(d))];
      return i > Math.min(a, b) && i < Math.max(a, b);
    },
    { sole: ['hi', 'lo'] },
  ),
];

export type How = 'add' | 'count' | 'gap';

export const HOW: Record<
  How,
  { name: string; about: string; hint: string; say: (x: string) => string; cost: number }
> = {
  add: {
    name: 'Add',
    about: 'Add up their pips.',
    hint: 'Add up the pips.',
    say: (x) => `Add up ${x}.`,
    cost: 0,
  },
  count: {
    name: 'Count',
    about: 'One point for each die.',
    hint: 'Count the dice.',
    say: (x) => `Count ${x}.`,
    cost: 0,
  },
  gap: {
    name: 'Gap',
    about: 'Highest minus lowest, among dice in certain places.',
    hint: 'Take highest minus lowest.',
    say: (x) =>
      x.startsWith('the two') || x === 'the 2nd and 4th dice'
        ? `Take the difference between ${x}.`
        : `Take the highest of ${x} minus the lowest.`,
    cost: 1,
  },
};

export function scoreBy(how: How, faces: readonly number[]): number {
  if (how === 'count') return faces.length;
  if (how === 'gap') return faces.length < 2 ? 0 : hi(faces) - lo(faces);
  let n = 0;
  for (const f of faces) n += f;
  return n;
}

export interface Rule {
  id: string;
  how: How;
  which: Which;
  level: Strength;
}

const LEVELS: Strength[] = ['easy', 'medium', 'hard'];

/** Combinations that repeat another rule or give too few different scores. */
const LEFT_OUT = [
  'add.f1',
  'count.f1',
  'count.up-r',
  'count.down-r',
  'count.by-hi',
  'count.by-lo',
  'count.peak',
  'count.dip',
];

function allowed(how: How, x: Which) {
  if (LEFT_OUT.includes(`${how}.${x.id}`)) return false;
  if (how === 'count' && x.fixed) return false;
  if (how === 'gap' && !x.fixed) return false;
  return true;
}

export const RULES: Rule[] = WHICH.flatMap((which) =>
  (Object.keys(HOW) as How[])
    .filter((how) => allowed(how, which))
    .map((how) => ({
      id: `${how}.${which.id}`,
      how,
      which,
      level: LEVELS[Math.min(2, which.cost + HOW[how].cost)],
    })),
);

const BY_ID = new Map(RULES.map((r) => [r.id, r]));
export const ruleOf = (id: string): Rule | undefined => BY_ID.get(id);

/** Whether each die of the row counts. */
export const counted = (x: Which, d: Row): boolean[] => d.map((_, i) => x.pick(d, i));

export function score(r: Rule, d: Row): number {
  const faces: number[] = [];
  for (let i = 0; i < d.length; i++) if (r.which.pick(d, i)) faces.push(d[i]);
  return scoreBy(r.how, faces);
}

export const sayRule = (r: Rule) => HOW[r.how].say(r.which.words);

/** Whether the row leaves no doubt about which dice the rule means. */
export const clear = (x: Which, d: Row) =>
  (x.sole ?? []).every((e) => times(d, e === 'hi' ? hi(d) : lo(d)) === 1);

/** Up to `limit` rules that give every row its score. */
export function fitting(rows: readonly { dice: Row; score: number }[], limit = 2) {
  let how: How | null = null;
  let found: Rule | null = null;
  return solutions<Rule, How | Rule>(
    {
      choices() {
        if (found) return null;
        if (!how) return Object.keys(HOW) as How[];
        return RULES.filter(
          (r) => r.how === how && rows.every((x) => score(r, x.dice) === x.score),
        );
      },
      play(c) {
        if (typeof c === 'string') how = c;
        else found = c;
      },
      undo(c) {
        if (typeof c === 'string') how = null;
        else found = null;
      },
      answer: () => found!,
    },
    limit,
  );
}
