import { defineMini, MINI_INPUT, type MiniMove, type MiniView, refuse } from 'zolvery';
import { countries, HINT_COST, plain, ROUNDS, TRIES } from './flags';

interface Seen {
  at: number;
  misses: string[];
  hint: string | null;
  done: { points: number; misses: string[]; won: boolean; name: string; region: string }[];
}

const KNOWN = countries().map((c) => {
  const aliases = c.names.filter((n) => n !== plain(c.name));
  return aliases.length ? { name: c.name, aliases } : c.name;
});
const tries = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'} left`;
const NEXT = ['next', 'continue', 'go on', 'move on'];

export default defineMini<Seen>({
  voiceOnly: true,
  view(s, { myTurn }): MiniView {
    const score = String(s.done.reduce((n, d) => n + d.points, 0));
    const done = s.done[s.at];
    if (done) {
      const says = done.won ? `Correct, ${done.name}! +${done.points}` : `It was ${done.name}. +0`;
      return {
        prompt: says,
        score,
        news: [
          { move: ['guess', MINI_INPUT], says },
          { move: ['pass'], says },
        ],
        moves: myTurn
          ? [
              {
                to: 'menu',
                label: 'Next flag',
                move: ['next'],
                a11y: { aliases: NEXT, icon: 'right' },
              },
            ]
          : [],
      };
    }
    const left = TRIES - s.misses.length;
    const missed = s.misses[s.misses.length - 1];
    const moves: MiniMove[] = [
      {
        answer: {
          a11y: 'Guess a country',
          hint: 'Say a country',
          known: KNOWN,
          lead: ['the flag of', 'flag of'],
          sample: countries().find((c) => !s.misses.includes(c.name))!.name,
          resolve: (name: string) => {
            if (s.misses.includes(name)) refuse(`You already tried ${name}`);
            return { move: ['guess', name], a11y: `Guess ${name}` };
          },
        },
      },
    ];
    if (!s.hint)
      moves.push({
        to: 'menu',
        label: 'Show region',
        move: ['hint'],
        a11y: {
          label: 'Show the region',
          about: [`costs ${HINT_COST} points`],
          aliases: ['hint', 'show region', 'region', 'give me a hint', 'where is it'],
          icon: 'choose',
        },
      });
    moves.push({
      to: 'menu',
      label: 'Skip',
      move: ['pass'],
      a11y: {
        label: 'Skip this flag',
        about: ['scores nothing'],
        aliases: ['skip', 'pass', 'give up', "i don't know", 'i give up', 'no idea'],
        icon: 'pass',
      },
    });
    return {
      prompt: `Flag ${s.at + 1} of ${ROUNDS}. ${s.hint ? `Region: ${s.hint}. ` : ''}${tries(left)}`,
      score,
      news: [
        ...(missed
          ? [
              {
                move: ['guess', MINI_INPUT] as [string, string],
                says: `Not ${missed}. ${tries(left)}`,
              },
            ]
          : []),
        ...(s.hint ? [{ move: ['hint'] as [string], says: `Region: ${s.hint}` }] : []),
      ],
      moves: myTurn ? moves : [],
    };
  },
});
