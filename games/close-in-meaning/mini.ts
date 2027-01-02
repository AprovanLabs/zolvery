import {
  defineMini,
  MINI_INPUT,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type Move,
  withCommas,
} from 'zolvery';
import { SHORTEST } from './codec';
import forms from './forms.txt';
import { BANDS, type Band, band, baseOf, fullness, HINT_COST, HINTS } from './meaning';

interface Guess {
  word: string;
  away: number;
  given?: 'start' | 'hint';
}
interface Seen {
  word: string | null;
  guesses: Guess[];
  hints: number;
  over: boolean;
  closest: string[];
}

const W = 300;
const ROW = 26;
const ROWS = 4;
const PAINT: Record<Band, MiniPaint> = {
  found: 'good',
  near: '#f4a261',
  warm: '#f6cf7a',
  cool: '#a8cbe8',
  far: '#c9ccd3',
};
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const far = (d: number) => (d ? `${withCommas(d)} ${d === 1 ? 'word' : 'words'} away` : 'found');
const tell = (g: Guess) =>
  `${cap(g.word)}: ${g.away ? `${BANDS[band(g.away)]}, ` : ''}${far(g.away)}`;

/** Other forms of `w` that count as the same guess. */
function formsOf(w: string): string[] {
  const end = w[w.length - 1];
  const stem = w.slice(0, -1);
  const out = [
    `${w}s`,
    `${w}es`,
    `${w}ed`,
    `${w}d`,
    `${w}ing`,
    `${w}${end}ed`,
    `${w}${end}ing`,
    `${stem}ing`,
    `${stem}ies`,
    `${stem}ied`,
    `${stem}ying`,
    `${stem}ves`,
    `${w.slice(0, -2)}ves`,
  ];
  for (const f of forms.trim().split(' ')) if (f.endsWith(`:${w}`)) out.push(f.split(':')[0]);
  return [...new Set(out)].filter((f) => f !== w && f.length <= 16 && baseOf(f) === w).slice(0, 30);
}

export default defineMini<Seen>({
  accent: 'lilac',
  watch: false,
  view(s, { result }) {
    const n = s.guesses.filter((g) => !g.given).length;
    const last = s.guesses[s.guesses.length - 1];
    const sorted = s.guesses.slice().sort((a, b) => a.away - b.away);
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const news: { move: Move; says: string }[] = [];
    if (last?.given === 'hint') news.push({ move: ['hint'], says: `Hint: ${tell(last)}` });
    else if (last && !last.given)
      for (const w of [last.word, ...formsOf(last.word)])
        news.push({ move: ['guess', w], says: tell(last) });

    if (result || s.over) {
      const word = s.word ?? '';
      shapes.push({ rect: [0, 0, W, 70, 12], fill: last?.away === 0 ? 'good' : 'tint' });
      shapes.push({ text: word, at: [W / 2, 35], size: 30 });
      shapes.push({ text: 'Its closest words', at: [W / 2, 92], size: 13, fill: 'muted' });
      s.closest.forEach((w, i) => {
        shapes.push({
          text: w,
          at: [i % 2 ? 225 : 75, 120 + Math.floor(i / 2) * 26],
          size: 16,
        });
      });
      return {
        score: n,
        prompt: last?.away === 0 ? 'You found it' : 'The secret word was',
        a11y: {
          label: `The secret word was ${word}`,
          about: [`closest words: ${s.closest.join(', ')}`.slice(0, 100)],
        },
        parts: [
          {
            a11y: `The secret word was ${word}`,
            scene: { width: W, height: 220, accent: 'lilac', shapes },
          },
        ],
        news,
      };
    }

    const shown = sorted.slice(0, ROWS);
    if (last && !shown.includes(last)) shown[ROWS - 1] = last;
    shown.forEach((g, i) => {
      const y = i * ROW;
      const b = band(g.away);
      shapes.push({ rect: [0, y + 2, W, ROW - 4, 6], fill: 'soft' });
      shapes.push({
        rect: [0, y + 2, Math.max(12, Math.round(W * fullness(g.away))), ROW - 4, 6],
        fill: PAINT[b],
      });
      const name = g.given ? `${g.word} (${g.given === 'start' ? 'free' : 'hint'})` : g.word;
      const size = Math.min(14, 170 / (name.length * 0.55));
      shapes.push({
        text: name,
        at: [Math.round(10 + name.length * size * 0.27), y + ROW / 2],
        size,
      });
      shapes.push({ text: BANDS[b], at: [215, y + ROW / 2], size: 12 });
      shapes.push({ text: withCommas(g.away), at: [272, y + ROW / 2], size: 14 });
      spots.push({
        r: [0, y + 2, W, ROW - 4],
        label: g.word,
        a11y: {
          label: tell(g),
          about: [g === last && 'latest', g.given === 'start' ? 'free start' : g.given && 'hint'],
        },
      });
    });

    const moves: MiniMove[] = [
      {
        enter: {
          length: 16,
          min: SHORTEST,
          as: 'lower',
          move: ['guess', MINI_INPUT],
          label: 'Guess',
          a11y: { label: 'Guess a word', icon: 'word' },
        },
      },
    ];
    if (s.hints < HINTS && sorted[0]?.away !== 1)
      moves.push({
        to: 'menu',
        label: `Hint (+${HINT_COST} guesses)`,
        move: ['hint'],
        a11y: {
          label: 'Get a hint',
          icon: 'word',
          aliases: ['hint'],
          about: [`counts as ${HINT_COST} guesses`, `${HINTS - s.hints} left`],
          caution: `Counts as ${HINT_COST} extra guesses`,
        },
      });
    moves.push({
      to: 'menu',
      label: 'Give up',
      move: ['reveal'],
      a11y: {
        label: 'Give up',
        icon: 'pass',
        aliases: ['reveal', 'quit', 'surrender'],
        about: ['shows the secret word'],
        caution: 'Ends this game and shows the word',
      },
    });

    return {
      score: n,
      prompt: !last
        ? 'Guess any word to begin'
        : last.given === 'start'
          ? `Start near "${last.word}"`
          : last === sorted[0]
            ? `${last.word}: ${withCommas(last.away)} away, closest yet`
            : `${last.word}: ${withCommas(last.away)} away`,
      a11y: {
        label: sorted[0]
          ? `${n} ${n === 1 ? 'guess' : 'guesses'}. Closest is ${sorted[0].word}, ${far(sorted[0].away)}`
          : 'No guesses yet',
        about: ['guess words near the secret word in meaning', '1 is the closest word of all'],
      },
      parts: [
        {
          a11y: 'Guesses, closest first',
          scene: { width: W, height: ROW * ROWS, accent: 'lilac', shapes, spots },
        },
        { a11y: 'Letters', keys: { layout: 'letters' } },
      ],
      moves,
      news,
    };
  },
});
