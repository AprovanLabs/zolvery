import { defineMini, MINI_INPUT, type MiniMove, type MiniView, refuse } from 'zolvery';
import { holds, isAmount, LARGEST, ROUNDS, readAmount, SMALLEST, show, worth } from './numbers';

interface Seen {
  at: number;
  ask: string;
  unit: string;
  done: { low: number; high: number; points: number; answer: number; unit: string }[];
}

const SIDES = ['At least', 'At most'];
const LEADS = [
  ['at least', 'low', 'low is', 'the low is', 'minimum', 'lower bound', 'more than'],
  ['at most', 'high', 'high is', 'the high is', 'maximum', 'upper bound', 'less than', 'up to'],
];
const bounds = { min: SMALLEST, max: LARGEST };

/** A number as the boxes on screen read it. */
const written = (n: number) => {
  const t = String(n);
  return t.length > 12 && n >= 1e6 ? `${Number((n / 1e6).toPrecision(6))} million` : t;
};

function lock([a, b]: number[]) {
  const [low, high] = a < b ? [a, b] : [b, a];
  if (low === high) refuse('Leave some room between low and high');
  return {
    move: ['guess', [low, high]] as [string, number[]],
    a11y: {
      label: `Guess ${show(low)} to ${show(high)}`,
      about: [`worth ${worth(low, high)} points if the answer is inside`],
      icon: 'number' as const,
    },
  };
}

export default defineMini<Seen>({
  voiceOnly: true,
  view(s, { myTurn, draft }): MiniView {
    const score = String(s.done.reduce((n, d) => n + d.points, 0));
    const d = s.done[s.at];
    if (d) {
      const how = holds(d.answer, d.low, d.high)
        ? 'Inside your range!'
        : `Your range was too ${d.answer < d.low ? 'high' : 'low'}.`;
      const says = `${show(d.answer)} ${d.unit}. ${how} +${d.points}`;
      return {
        prompt: says,
        score,
        news: [{ move: ['guess', MINI_INPUT], says }],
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
    const text = [0, 1].map((i) => (typeof draft?.[i] === 'string' ? (draft[i] as string) : ''));
    const read = text.map((t) => {
      const n = readAmount(t);
      return isAmount(n) ? n : null;
    });
    const open = read[0] === null ? 0 : read[1] === null ? 1 : -1;
    const moves: MiniMove[] = [
      {
        answer: {
          id: 'range',
          kind: 'span',
          ...bounds,
          a11y: 'Guess a range',
          hint:
            open === 1 || (open === 0 && read[1] !== null)
              ? `Say the ${open ? 'high' : 'low'} end`
              : 'Say a range, like “200 to 500”',
          lead: ['between', 'from', 'range'],
          sample: [100, 1000],
          resolve: lock,
        },
      },
      ...SIDES.map(
        (side, i): MiniMove => ({
          answer: {
            id: i ? 'high' : 'low',
            kind: 'number',
            ...bounds,
            a11y: {
              label: `Set ${side.toLowerCase()}`,
              aliases: [side.toLowerCase(), i ? 'high' : 'low'],
            },
            hint: i ? 'Say the high end' : 'Say the low end',
            lead: LEADS[i],
            open: open === i ? 'always' : 'asked',
            resolve: (n: number) => {
              const other = read[1 - i];
              if (other !== null && open === i) return lock([other, n]);
              const next = text.slice();
              next[i] = written(n);
              return {
                draft: next,
                quick: true,
                a11y: `${side} ${show(n)}`,
                news: `${side} ${show(n)}${other === null ? `. Now say the ${i ? 'low' : 'high'} end` : ''}`,
              };
            },
          },
        }),
      ),
    ];
    const [a, b] = read;
    if (a !== null && b !== null && a !== b) {
      const r = lock([a, b]);
      moves.push({
        to: 'menu',
        label: 'Lock in range',
        move: r.move,
        a11y: { ...r.a11y, aliases: ['lock in', 'lock in range', 'lock it in', 'submit'] },
      });
    }
    return {
      prompt: `Round ${s.at + 1} of ${ROUNDS}: ${s.ask} (in ${s.unit})`,
      score,
      news: [],
      draft: { name: 'range', key: s.at },
      moves: myTurn ? moves : [],
    };
  },
});
