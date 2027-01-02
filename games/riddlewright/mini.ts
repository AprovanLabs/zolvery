import {
  cleanText,
  defineMini,
  MINI_INPUT,
  type MiniMove,
  type MiniView,
  type Move,
  refuse,
  textProblem,
} from 'zolvery';
import { advise, CLUE, clueProblem, halfProblem, type Prompt } from './words';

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
  choices: Prompt[];
  mine: { word: string } | null;
  done: boolean;
}

const POINTS = { early: 2, late: 1, missed: 0 };
const RATINGS: [string, string[]][] = [
  ['Flat', ['1', 'one', 'bad', 'weak', 'rate it flat']],
  ['Fine', ['2', 'two', 'okay', 'good', 'rate it fine']],
  ['Brilliant', ['3', 'three', 'great', 'excellent', 'rate it brilliant']],
];
const HALVES = ['sly half', 'plain half'];
const LEADS = [
  ['sly half', 'the sly half', 'sly half is', 'the sly half is', 'first half', 'the first half is'],
  [
    'plain half',
    'the plain half',
    'plain half is',
    'the plain half is',
    'second half',
    'the second half is',
  ],
];
const SPARE = [
  'Everyone has met it, few stop to wonder',
  'Think of the first thing that comes to mind',
  'A quiet riddle hiding in plain sight',
  'You probably know exactly what this is',
];
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const cut = (t: string) => (t.length > 100 ? `${t.slice(0, 99)}…` : t);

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
        words: 3,
        lead: ['answer', 'guess', 'my guess is'],
        max: 40,
        resolve: (said: string) => {
          const g = said
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .replace(/^(?:an?|the)\s+(?=\S)/, '')
            .replace(/[\s'-]+/g, '');
          if (!/^[a-z]+$/.test(g)) refuse('Guess one word');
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
  view(s, { myTurn, draft, daily }): MiniView {
    if (s.now) return solve(s, s.now, myTurn && !s.done);
    if (!s.choices.length || !myTurn)
      return {
        prompt: s.mine ? `Clue written for ${s.mine.word}` : 'No clue written',
        news: s.mine ? [{ move: ['write', MINI_INPUT], says: 'Clue written' }] : [],
      };

    // The same draft the full game keeps.
    const pick: number = Number.isInteger(draft?.pick) && s.choices[draft.pick] ? draft.pick : 0;
    const clues: Record<string, string[]> =
      draft?.clues && typeof draft.clues === 'object' ? draft.clues : {};
    const p = s.choices[pick];
    const held = clues[p.word];
    const clue = [0, 1].map((i) => (typeof held?.[i] === 'string' ? cleanText(held[i]) : ''));
    const problem = (t: string) => textProblem(t, CLUE) ?? halfProblem(t, p);
    const open = clue.findIndex((t) => !!problem(t));
    const spare = SPARE.filter((t) => !problem(t) && !clue.includes(t));

    const moves: MiniMove[] = HALVES.map((half, i) => ({
      answer: {
        id: i ? 'plain' : 'sly',
        a11y: {
          label: `${clue[i] ? 'Rewrite' : 'Write'} the ${half}`,
          aliases: [half, `change the ${half}`],
        },
        hint: `Say the ${half} for ${p.word}`,
        verbatim: true,
        max: CLUE.longest,
        words: CLUE.words,
        lead: LEADS[i],
        open: open === i ? 'always' : 'asked',
        sample: spare[i],
        resolve: (said: string) => {
          const t = cap(cleanText(said));
          const why = problem(t);
          if (why) refuse(why);
          const next = clue.slice();
          next[i] = t;
          const both = next.every(Boolean) ? clueProblem(next, p) : null;
          if (both) refuse(both);
          const tip = advise(next, p);
          return {
            draft: { pick, clues: { ...clues, [p.word]: next } },
            a11y: `“${t}”`,
            news: !next[1 - i]
              ? `${tip.tone === 'hold' ? `${tip.text} ` : ''}Now the ${HALVES[1 - i]}`
              : `${tip.text} Say “finish clue” to send it`,
          };
        },
      },
    }));
    if (!clueProblem(clue, p))
      moves.push({
        to: 'menu',
        label: 'Finish clue',
        move: ['write', { pick, clue }],
        a11y: {
          label: `Finish the clue for ${p.word}`,
          about: clue.map(cut),
          aliases: ['finish clue', 'submit clue', 'submit', 'send it', 'done', 'finish'],
          icon: 'yes',
          caution: daily ? "Other players will see it, and it can't be changed" : false,
        },
      });
    s.choices.forEach((c, i) => {
      if (i !== pick)
        moves.push({
          to: 'menu',
          label: `Switch to ${c.word}`,
          draft: { pick: i, clues },
          quick: true,
          news: `Writing for ${c.word}`,
          a11y: {
            aliases: [c.word, `use ${c.word}`, `choose ${c.word}`, `pick ${c.word}`],
            icon: 'swap',
          },
        });
    });
    moves.push({
      to: 'menu',
      label: 'Skip writing',
      move: ['skip'],
      a11y: { aliases: ['skip', 'skip it'], icon: 'pass', caution: "You can't add a clue later" },
    });
    return {
      prompt: `Write a clue for ${p.word}`,
      a11y: {
        label: `Write a clue for ${p.word}`,
        about: clue.map((t, i) => cut(`${HALVES[i]}: ${t || 'not written'}`)),
      },
      draft: { name: 'clue', key: 'write' },
      news: [],
      moves,
    };
  },
});
