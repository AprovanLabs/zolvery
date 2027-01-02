import { defineMini, MINI_INPUT, type MiniMove, type MiniView, refuse } from 'zolvery';
import { coach, FIB, fibProblem, tidy } from './fibs';

interface Seen {
  at: number;
  marks: boolean[];
  total: number;
  round: {
    ask: string;
    options: string[];
    told: { pick: number; truth: number; note: string } | null;
  } | null;
  mine: { id: string; ask: string; answer: string; also: string[] } | null;
  swap: boolean;
  fib: string | null;
  daily: boolean;
}

const LETTERS = 'ABCD';
const SOUNDS = [['ay', 'eh'], ['be', 'bee'], ['see', 'sea'], ['dee']];
const NTH = ['first', 'second', 'third', 'fourth'];
const short = (t: string) => (t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t);
const SPARE = ['A flock of purple geese', 'To frighten visiting tax collectors', 'Marmalade'];

export default defineMini<Seen>({
  voiceOnly: true,
  view(s, { myTurn }): MiniView {
    const score = `${s.marks.filter(Boolean).length}/${s.total}`;
    const r = s.round;
    if (r?.told) {
      const { pick, truth, note } = r.told;
      const says =
        pick === truth
          ? "That's the truth!"
          : `${pick < 0 ? 'The truth is' : 'You fell for a fib. The truth is'}: ${r.options[truth]}`;
      const label = s.at < s.total - 1 ? 'Next question' : 'Write your fib';
      return {
        prompt: `${says.replace(/([^.!])$/, '$1.')} ${note}`,
        score,
        news: [
          { move: ['guess', MINI_INPUT], says },
          { move: ['pass'], says },
        ],
        moves: myTurn
          ? [
              {
                to: 'menu',
                label,
                move: ['next'],
                a11y: { aliases: ['next', 'continue', 'go on', 'move on'], icon: 'right' },
              },
            ]
          : [],
      };
    }
    if (r)
      return {
        prompt: r.ask,
        score,
        news: [],
        parts: [
          {
            a11y: 'Answers',
            choices: {
              items: r.options.map((o, i) => ({ label: short(o), a11y: `${LETTERS[i]}: ${o}` })),
            },
          },
        ],
        moves: myTurn
          ? [
              ...r.options.map(
                (o, i): MiniMove => ({
                  to: i,
                  move: ['guess', i],
                  a11y: {
                    label: `${LETTERS[i]}: ${o}`,
                    aliases: [LETTERS[i], NTH[i], String(i + 1), ...SOUNDS[i]],
                    icon: 'choose',
                    caution: false,
                  },
                }),
              ),
              {
                to: 'menu',
                label: 'Show me',
                move: ['pass'],
                a11y: {
                  label: 'Show the truth',
                  aliases: ['show me', 'pass', 'skip', 'give up', "i don't know", 'reveal'],
                  icon: 'pass',
                  caution: false,
                },
              },
            ]
          : [],
      };

    const q = s.mine;
    if (!q || !myTurn)
      return {
        prompt: s.fib ? `Your fib: ${s.fib}` : 'No fib this time',
        score,
        news: s.fib ? [{ move: ['write', MINI_INPUT], says: 'Fib written' }] : [],
      };
    const sample = SPARE.find((f) => !fibProblem(f, q));
    const moves: MiniMove[] = [
      {
        answer: {
          a11y: {
            label: 'Write a fib',
            caution: s.daily ? "Other players will see it, and it can't be changed" : undefined,
          },
          hint: 'Say a believable fake answer',
          verbatim: true,
          min: FIB.shortest,
          max: FIB.longest,
          words: FIB.words,
          lead: ['my fib is', 'the fib is', 'fib', 'write'],
          sample,
          resolve: (said: string) => {
            const why = fibProblem(said, q);
            if (why) refuse(why);
            const fib = tidy(said);
            const tip = coach(said, q);
            return {
              move: ['write', fib],
              a11y: { label: `“${fib}”`, about: [tip.tone === 'hold' && tip.text] },
            };
          },
        },
      },
    ];
    if (s.swap)
      moves.push({
        to: 'menu',
        label: 'Swap question',
        move: ['swap'],
        a11y: {
          about: ['can be done once'],
          aliases: ['swap', 'swap it', 'another question', 'different question', 'new question'],
          icon: 'swap',
        },
      });
    moves.push({
      to: 'menu',
      label: 'Skip writing',
      move: ['skip'],
      a11y: {
        aliases: ['skip', 'skip it', 'finish without a fib'],
        icon: 'pass',
        caution: s.daily ? "You can't add a fib later today" : 'Finishes without a fib',
      },
    });
    return {
      prompt: `Write a fib. ${q.ask} The truth is: ${q.answer}`,
      score,
      news: [],
      moves,
    };
  },
});
