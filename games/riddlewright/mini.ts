import { defineMini, MINI_INPUT, type MiniMove, type MiniView, type Move, refuse } from 'zolvery';

type Outcome = 'early' | 'late' | 'missed';
interface Seen {
  at: number;
  total: number;
  challenge: boolean;
  past: { outcome: Outcome }[];
  now: {
    clue: string[];
    length: number;
    first: string;
    answer: string;
    misses: string[];
    outcome: Outcome | null;
  } | null;
  choices: { word: string }[];
  mine: { word: string } | null;
  done: boolean;
}

const POINTS = { early: 2, late: 1, missed: 0 };
const RATINGS: [string, string[]][] = [
  ['Flat', ['1', 'one', 'bad', 'weak', 'rate it flat']],
  ['Fine', ['2', 'two', 'okay', 'good', 'rate it fine']],
  ['Brilliant', ['3', 'three', 'great', 'excellent', 'rate it brilliant']],
];
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

function solve(s: Seen, r: NonNullable<Seen['now']>, myTurn: boolean): MiniView {
  const score = s.challenge ? undefined : String(s.past.reduce((n, p) => n + POINTS[p.outcome], 0));
  const guess: Move = ['guess', MINI_INPUT];
  const word = r.answer.toUpperCase();
  if (r.outcome) {
    const won = r.outcome === 'early' ? 'Cracked it on the sly half!' : 'Solved!';
    const says =
      r.outcome === 'missed'
        ? `It was ${word}`
        : `${word}. ${won}${s.challenge ? '' : ` +${POINTS[r.outcome]}`}`;
    return {
      prompt: `${says.replace(/([^.!])$/, '$1.')}${myTurn ? ' How was that clue?' : ''}`,
      score,
      news: [
        { move: guess, says },
        { move: ['pass'], says },
      ],
      parts: [{ a11y: 'Ratings', choices: { items: RATINGS.map(([label]) => ({ label })) } }],
      moves: myTurn
        ? RATINGS.map(([label, aliases], i) => ({
            to: i,
            move: ['rate', i + 1],
            a11y: {
              label: `Rate it ${label.toLowerCase()}`,
              aliases: [label, ...aliases],
              icon: 'score',
            },
          }))
        : [],
    };
  }
  const open = r.clue.length > 1;
  const shape = `${r.length} letters${open ? ` starting with ${r.first.toUpperCase()}` : ''}`;
  const miss = r.misses[r.misses.length - 1];
  const moves: MiniMove[] = [
    {
      answer: {
        a11y: `Guess a ${r.length}-letter word`,
        hint: `Say a word of ${shape}`,
        words: 1,
        lead: ['answer', 'guess', 'my guess is'],
        resolve: (g: string) => {
          if (g.length !== r.length)
            refuse(`${cap(g)} has ${g.length} letters. This one has ${r.length}`);
          if (open && g[0] !== r.first) refuse(`It starts with ${r.first.toUpperCase()}`);
          if (r.misses.includes(g)) refuse('You already tried that');
          return { move: ['guess', g], a11y: `Guess ${g.toUpperCase()}` };
        },
      },
    },
    open
      ? {
          to: 'menu',
          label: 'Give up',
          move: ['pass'],
          a11y: {
            label: 'Give up on this clue',
            aliases: ['give up', 'i give up', 'pass', 'skip', "i don't know", 'show me'],
            icon: 'pass',
            caution: false,
          },
        }
      : {
          to: 'menu',
          label: 'Open the plain half',
          move: ['open'],
          a11y: {
            about: [!s.challenge && 'leaves 1 point to win'],
            aliases: ['open', 'open it', 'hint', 'plain half', 'open for a hint', 'second half'],
            icon: 'choose',
            caution: false,
          },
        },
  ];
  return {
    prompt: `${r.clue.join(' / ')} (${shape})`,
    score,
    news: open
      ? [
          ...(miss
            ? [
                {
                  move: guess,
                  says: `Not ${miss.toUpperCase()}. ${r.clue[1]}. Starts with ${r.first.toUpperCase()}`,
                },
              ]
            : []),
          { move: ['open'], says: `${r.clue[1]}. Starts with ${r.first.toUpperCase()}` },
        ]
      : [],
    moves: myTurn ? moves : [],
  };
}

export default defineMini<Seen>({
  voiceOnly: true,
  view(s, { myTurn }): MiniView {
    if (s.now) return solve(s, s.now, myTurn && !s.done);
    if (!s.choices.length || !myTurn)
      return {
        prompt: s.mine ? `Clue written for ${s.mine.word}` : 'No clue written',
        news: s.mine ? [{ move: ['write', MINI_INPUT], says: 'Clue written' }] : [],
      };

    return {
      prompt: 'Type a clue, or skip writing one',
      news: [],
      moves: [
        {
          to: 'menu',
          label: 'Skip writing',
          move: ['skip'],
          a11y: {
            aliases: ['skip', 'skip it'],
            icon: 'pass',
            caution: "You can't add a clue later",
          },
        },
      ],
    };
  },
});
