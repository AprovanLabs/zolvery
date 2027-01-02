import {
  defineMini,
  MINI_INPUT,
  type MiniMove,
  type MiniShape,
  type MiniSpot,
  miniButton,
} from 'zolvery';
import { type Clue, phraseOf, ROUNDS, type Round, TRIES, worth } from './rounds';

interface Seen {
  at: number;
  clues: Clue[];
  length: number;
  start: string;
  misses: string[];
  done: (Round & { points: number })[];
}

const up = (w: string) => w.toUpperCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const W = 300;
/** Rough width of capitals in the display face. */
const span = (t: string, size: number) => t.length * size * 0.7;

/** The clues around one column that holds the answer. */
function pairs(
  clues: Clue[],
  answer: string,
  x0: number,
  room: number,
  step: number,
  most: number,
  solved: boolean,
): MiniShape[] {
  const fill = up(answer);
  const side = (before: boolean) =>
    Math.max(0, ...clues.filter((c) => c.before === before).map((c) => c.word.length));
  const [l, r] = [side(true), side(false)];
  const size = Math.min(most, (room - 30) / ((l + r + fill.length) * 0.7));
  const b = span(fill, size) + 14;
  const bx = x0 + (room - (span('x'.repeat(l + r), size) + b)) / 2 + l * size * 0.7;
  const h = step - (solved ? 12 : 6);
  return clues.flatMap((c, i): MiniShape[] => {
    const cy = step / 2 + i * step;
    const word = up(c.word);
    const gap = (c.spaced ? size * 0.5 : size * 0.2) + span(word, size) / 2;
    return [
      { text: word, at: [c.before ? bx - gap : bx + b + gap, cy], size },
      {
        rect: [bx, cy - h / 2, b, h, 7],
        fill: solved ? 'accent' : 'tint',
        line: solved ? 'ink' : 'deep',
        width: 1.5,
      },
      { text: fill, at: [bx + b / 2, cy], size, fill: solved ? 'ink' : 'deep' },
    ];
  });
}

export default defineMini<Seen>({
  accent: 'lilac',
  things: {
    hint: {
      icon: 'word',
      about: ['costs a try', 'reveals the next letter'],
      aliases: ['clue'],
    },
    skip: {
      icon: 'pass',
      about: ['ends the round for no points', 'shows the answer'],
      aliases: ['give up'],
      caution: 'Ends the round for no points',
    },
  },
  view(s, { result }) {
    const score = s.done.reduce((n, d) => n + d.points, 0);
    const bar = `${score}/${ROUNDS * TRIES}`;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const scene = (height: number, a11y: string) => ({
      a11y,
      scene: { width: W, height, accent: 'lilac' as const, shapes, spots },
    });

    if (result) {
      s.done.forEach((d, i) => {
        const y = i * 46;
        shapes.push({ rect: [0, y + 2, W, 42, 10], fill: d.points ? 'tint' : 'soft' });
        shapes.push({ text: up(d.answer), at: [62, y + 23], size: d.answer.length > 7 ? 14 : 17 });
        shapes.push({
          text: d.clues
            .map((c) => c.word)
            .join(', ')
            .slice(0, 60),
          at: [184, y + 23],
          size: d.clues.map((c) => c.word).join('').length > 18 ? 10 : 12,
          fill: 'muted',
        });
        shapes.push({
          text: `+${d.points}`,
          at: [278, y + 23],
          size: 16,
          fill: d.points ? 'deep' : 'muted',
        });
        spots.push({
          r: [0, y + 2, W, 42],
          label: up(d.answer),
          a11y: {
            label: `Round ${i + 1}: ${d.answer}, ${pts(d.points)}`,
            about: d.clues.map((c) => phraseOf(d.answer, c)),
            value: d.points,
          },
        });
      });
      const solved = s.done.filter((d) => d.points).length;
      return {
        score: bar,
        prompt: `You found ${solved} of ${ROUNDS} words`,
        a11y: `You found ${solved} of ${ROUNDS} words for ${pts(score)}`,
        parts: [scene(s.done.length * 46, 'Your rounds')],
      };
    }

    const done = s.done[s.at];
    if (done) {
      shapes.push(...pairs(done.clues, done.answer, 0, W, 52, 24, true));
      done.clues.forEach((c, i) => {
        const said = phraseOf(done.answer, c);
        spots.push({ r: [0, 4 + i * 52, W, 44], label: said, a11y: said });
      });
      const go = miniButton('Next round', ['next'], 'next', `Start round ${s.at + 2}`);
      return {
        score: bar,
        prompt: done.points ? `That's it! +${done.points}` : `The word was ${up(done.answer)}`,
        a11y: {
          label: done.points
            ? `${done.answer} is right, ${pts(done.points)}`
            : `The word was ${done.answer}`,
          about: [`round ${s.at + 1} of ${ROUNDS} over`, `score ${score}`],
        },
        parts: [scene(156, `Answer: ${done.answer}`), go.part],
        moves: go.moves,
      };
    }

    const value = worth(s.misses.length);
    const last = s.misses[s.misses.length - 1];
    const blank = s.start ? `${s.start}...` : '?';
    const said = (c: Clue) => (c.before ? `${c.word}, then blank` : `blank, then ${c.word}`);
    const H = 96;
    shapes.push(...pairs(s.clues, blank, 0, 226, 32, 17, false));
    s.clues.forEach((c, i) => {
      const cy = 16 + i * 32;
      spots.push({
        r: [0, cy - 15, 224, 30],
        label: said(c),
        a11y: { label: said(c), about: [c.spaced ? 'two words' : 'joined as one word'] },
      });
    });
    const moves: MiniMove[] = [];
    (['hint', 'skip'] as const).forEach((id, k) => {
      const y = 8 + k * 44;
      const off = id === 'hint' && s.misses.length >= TRIES - 1;
      const label = id === 'hint' ? 'Hint' : 'Skip';
      shapes.push({
        rect: [236, y, 62, 36, 12],
        fill: off ? 'soft' : 'paper',
        line: off ? 'faint' : 'ink',
        width: 2,
      });
      shapes.push({ text: label, at: [267, y + 18], size: 15, fill: off ? 'faint' : 'ink' });
      spots.push({ id, r: [234, y - 2, 66, 40], label });
      if (!off)
        moves.push({
          to: `scene:${id}`,
          move: [id],
          a11y: { label: id === 'hint' ? 'Get a hint' : 'Skip this round', thing: id },
        });
    });
    const tried = s.misses.filter(Boolean);
    return {
      score: bar,
      prompt: last
        ? `Not ${up(last)}. Now worth ${pts(value)}`
        : last === ''
          ? `Here's a letter. Now worth ${pts(value)}`
          : `Round ${s.at + 1}: what word fits all three?`,
      a11y: {
        label: `Round ${s.at + 1} of ${ROUNDS}, worth ${pts(value)}. Clues: ${s.clues.map(said).join('; ')}`,
        about: [
          `the answer has ${s.length} letters`,
          !!s.start && `it starts with ${[...up(s.start)].join(' ')}`,
          tried.length > 0 && `already tried: ${tried.join(', ')}`,
        ],
      },
      parts: [scene(H, 'Clues'), { a11y: 'Letters', keys: { layout: 'letters' } }],
      moves: [
        {
          enter: {
            length: s.length,
            as: 'lower',
            move: ['guess', MINI_INPUT],
            label: 'Guess',
            a11y: {
              label: `Guess the ${s.length}-letter word`,
              about: [
                !!s.start && `starts with ${[...up(s.start)].join(' ')}`,
                `worth ${pts(value)}`,
                value > 1 ? 'a wrong guess reveals a letter' : 'your last try',
              ],
              icon: 'word',
            },
          },
        },
        ...moves,
      ],
    };
  },
});
