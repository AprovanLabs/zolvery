import { defineMini, MINI_INPUT, type MiniView, type Move, refuse } from 'zolvery';
import { LONGEST, plain, ROUNDS, TRIES, tier } from './answers';

interface Pick {
  name: string;
  points: number;
}
interface Done {
  safe: Pick | null;
  bold: Pick | null;
  missed: string;
  points: number;
}
interface State {
  at: number;
  ask: string;
  scope: string;
  safe: Pick | null;
  misses: string[];
  note: string;
  done: Done[];
}

function verdict(d: Done) {
  if (!d.safe) return 'No answer this round. +0';
  if (d.bold && d.bold.points > d.safe.points) return `${d.bold.name} paid off! +${d.points}`;
  if (d.bold) return `${d.bold.name} is worth ${d.bold.points}. You keep ${d.points}`;
  if (d.missed) return `"${d.missed}" didn't count. You keep ${d.points}`;
  return `You kept your safe answer. +${d.points}`;
}
const cut = (t: string, n = 100) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export default defineMini<State>({
  voiceOnly: true,
  view(s, { myTurn }): MiniView {
    const score = String(s.done.reduce((n, d) => n + d.points, 0));
    const done = s.done[s.at];
    if (done) {
      const says = verdict(done);
      return {
        prompt: says,
        score,
        news: [
          { move: ['answer', MINI_INPUT], says },
          { move: ['pass'], says },
        ],
        moves: myTurn
          ? [
              {
                to: 'menu',
                label: 'Next round',
                move: ['next'],
                a11y: { aliases: ['next', 'continue', 'go on', 'move on'], icon: 'right' },
              },
            ]
          : [],
      };
    }
    const left = TRIES[s.safe ? 1 : 0] - s.misses.length;
    const tries = left === 1 ? 'One try left' : `${left} tries left`;
    const news: { move: Move; says: string }[] = [];
    const move: Move = ['answer', MINI_INPUT];
    if (s.note) news.push({ move, says: `${s.note} ${tries}` });
    else if (s.safe)
      news.push({
        move,
        says: `${s.safe.name}: ${s.safe.points} points, ${tier(s.safe.points).toLowerCase()}. Now go bolder`,
      });
    return {
      prompt: `Round ${s.at + 1} of ${ROUNDS}: ${s.ask}`,
      a11y: {
        label: s.ask,
        about: [
          cut(s.scope),
          s.safe && cut(`safe answer ${s.safe.name}, ${s.safe.points} points`),
          tries,
        ],
      },
      score,
      news,
      moves: myTurn
        ? [
            {
              answer: {
                a11y: s.safe ? 'Give a bolder answer' : 'Give a safe answer',
                hint: s.safe ? 'Say a bolder answer' : 'Say an answer you are sure of',
                max: LONGEST,
                words: 12,
                lead: ['answer', 'my answer is'],
                resolve: (said: string) => {
                  if (!plain(said)) refuse('Say an answer');
                  if (s.misses.some((m) => plain(m) === plain(said)))
                    refuse('You already tried that');
                  return { move: ['answer', said], a11y: `Answer ${said}` };
                },
              },
            },
            s.safe
              ? {
                  to: 'menu',
                  label: `Keep ${s.safe.points} points`,
                  move: ['pass'],
                  a11y: {
                    aliases: ['keep', 'keep it', 'keep my points', 'pass', 'skip', 'bank'],
                    icon: 'keep',
                  },
                }
              : {
                  to: 'menu',
                  label: 'Skip round',
                  move: ['pass'],
                  a11y: {
                    about: ['scores nothing'],
                    aliases: ['skip', 'pass', 'give up', "i don't know", 'no idea'],
                    icon: 'pass',
                  },
                },
          ]
        : [],
    };
  },
});
