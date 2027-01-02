import { defineMini, MINI_INPUT, type MiniMove, type MiniShape, type MiniSpot } from 'zolvery';
import { LONGEST, SHORTEST, TURNS, total } from './grow';

interface Seen {
  nope: string;
  seed: string;
  goal: number;
  words: string[];
  samples: string[] | null;
}

const KEYS = 'qwertyuiopasdfghjklzxcvbnm';
const up = (w: string) => w.toUpperCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const W = 300;

/** Words in two columns, each with its points. */
function list(words: string[], y0: number, rows: number, h: number, mine: boolean, open = 0) {
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  const bw = W / 2;
  for (let i = 0; i < Math.max(words.length, open); i++) {
    const w = words[i];
    const x = (i % 2) * bw;
    const y = y0 + Math.floor(i / 2) * h;
    const r: [number, number, number, number] = [x + 2, y + 2, bw - 4, h - 4];
    if (!w) {
      shapes.push({ rect: [...r, 8], fill: 'soft' });
      continue;
    }
    shapes.push({ rect: [...r, 8], fill: mine ? 'tint' : 'soft' });
    shapes.push({
      text: up(w),
      at: [x + (bw - 26) / 2 + 2, y + h / 2],
      size: Math.min(h > 30 ? 16 : 14, 108 / (w.length * 0.72)),
      fill: mine ? 'ink' : 'muted',
    });
    shapes.push({
      text: String(w.length),
      at: [x + bw - 17, y + h / 2],
      size: 13,
      fill: mine ? 'deep' : 'muted',
    });
    spots.push({ r, label: up(w), a11y: { label: `${w}, ${pts(w.length)}`, value: w.length } });
  }
  return { shapes, spots, end: y0 + rows * h };
}

export default defineMini<Seen>({
  accent: 'leaf',
  watch: false,
  things: {
    seed: { about: ['seed letter'] },
    finish: { icon: 'score', about: ['ends the game'], aliases: ["I'm done", 'end game'] },
  },
  view(s, { result, daily }) {
    const score = total(s.words);
    const met = score >= s.goal;
    const bar = `${score}/${s.goal}`;
    const seed = up(s.seed);
    const spelled = [...seed].join(' ');
    const n = s.words.length;
    const grown = n > 0 && `grown: ${s.words.join(', ')}`;

    if (result) {
      const others = (s.samples ?? []).slice(0, 6);
      const mine = list(s.words, 0, Math.ceil(n / 2), 44, true);
      const shapes = mine.shapes;
      let end = mine.end;
      if (others.length) {
        shapes.push({ text: 'Other long words', at: [W / 2, end + 20], size: 15, fill: 'muted' });
        const more = list(others, end + 36, Math.ceil(others.length / 2), 36, false);
        shapes.push(...more.shapes);
        mine.spots.push(...more.spots);
        end = more.end;
      }
      return {
        score: bar,
        prompt: met
          ? 'You reached the goal. Well grown!'
          : `${pts(s.goal - score)} short of the goal`,
        a11y: {
          label: `${pts(score)} against a goal of ${s.goal}`,
          about: [grown, others.length > 0 && `other long words: ${others.join(', ')}`],
        },
        parts: [
          {
            a11y: 'Your words and other long words',
            scene: {
              width: W,
              height: Math.max(end, 76),
              accent: 'leaf',
              watch: false,
              shapes,
              spots: mine.spots,
            },
          },
        ],
      };
    }

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const u = 32;
    const x0 = (W - seed.length * u) / 2;
    [...seed].forEach((c, i) => {
      shapes.push({
        rect: [x0 + i * u + 2, 2, u - 4, u - 4, 7],
        fill: 'accent',
        line: 'ink',
        width: 1.5,
      });
      shapes.push({ text: c, at: [x0 + i * u + u / 2, u / 2], size: 19 });
    });
    spots.push({
      r: [x0, 0, seed.length * u, u],
      label: seed,
      a11y: { label: `Seed letters ${spelled}`, about: ['keep them together in every word'] },
    });
    const left = TURNS - n;
    shapes.push({ text: `Word ${n + 1} of ${TURNS}`, at: [42, u / 2], size: 12, fill: 'muted' });
    shapes.push({
      text: met ? 'Goal met' : `Goal ${s.goal}`,
      at: [W - 42, u / 2],
      size: 12,
      fill: met ? 'deep' : 'muted',
    });
    const mine = list(s.words, u + 6, 2, 28, true, TURNS);
    shapes.push(...mine.shapes);
    spots.push(...mine.spots);

    const last = s.words[n - 1];
    const moves: MiniMove[] = [
      {
        enter: {
          length: LONGEST,
          min: SHORTEST,
          as: 'lower',
          move: ['grow', MINI_INPUT],
          label: 'Grow',
          a11y: {
            label: `Enter a word with ${seed}`,
            about: [`six to fourteen letters with ${spelled} together`, 'one point per letter'],
            icon: 'word',
          },
        },
      },
    ];
    if (n)
      moves.push({
        to: 'menu',
        label: `Finish with ${score}`,
        ask: `Finish now with ${pts(score)}?`,
        move: ['finish'],
        a11y: {
          label: `Finish early with ${pts(score)}`,
          thing: 'finish',
          about: [met ? 'goal reached' : `${pts(s.goal - score)} short of the goal`],
          caution: daily ? "Ends today's run" : 'Ends the game',
          value: score,
        },
      });

    return {
      score: bar,
      prompt: s.nope
        ? `${up(s.nope)} isn't in the word list`
        : last
          ? `${up(last)} grew to ${last.length}${left === 1 ? '. One word left' : ''}`
          : `Type a word of 6 to 14 letters with ${seed}`,
      a11y: {
        label: `${s.nope ? `${s.nope} isn't in the word list. ` : ''}Word ${n + 1} of ${TURNS}. Grow a word around ${spelled}. ${pts(score)}, goal ${s.goal}`,
        about: [grown, 'six to fourteen letters, one point per letter'],
      },
      parts: [
        {
          a11y: `Seed letters ${spelled} and your words`,
          scene: { width: W, height: mine.end, accent: 'leaf', shapes, spots },
        },
        {
          a11y: 'Letters',
          keys: {
            layout: 'letters',
            keys: [...KEYS].map((l) =>
              s.seed.includes(l)
                ? { key: up(l), tone: 'accent' as const, a11y: { thing: 'seed' } }
                : { key: up(l) },
            ),
          },
        },
      ],
      moves,
    };
  },
});
