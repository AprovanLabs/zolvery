import { defineMini, MINI_INPUT, type MiniKey, type MiniShape, type MiniSpot } from 'zolvery';
import { type Guess, LENGTH, letters, type Mark, TRIES } from './words';

const KEYS = 'qwertyuiopasdfghjklzxcvbnm';
const CHEERS = [
  'Unbelievable!',
  'Brilliant!',
  'Superb!',
  'Nicely done!',
  'Well played!',
  'Just in time!',
];
const TONE = { placed: 'green', present: 'yellow', absent: 'gray' } as const;
const SAYS: Record<Mark, string> = {
  placed: 'in the right spot',
  present: 'in another spot',
  absent: 'not in the word',
};
const up = (s: string) => s.toUpperCase();
const count = (n: number) => `${n} guess${n === 1 ? '' : 'es'}`;

const said = (g: Guess, i: number) => ({
  label: `Guess ${i + 1}: ${g.word}`,
  about: (['placed', 'present', 'absent'] as Mark[]).map((m) => {
    const ls = [...g.word].flatMap((l, k) =>
      g.marks[k] !== m ? [] : [m === 'placed' ? `${up(l)} at ${k + 1}` : up(l)],
    );
    return ls.length > 0 && `${SAYS[m]}: ${ls.join(', ')}`;
  }),
});

/** Guesses in one column, or in two side by side where height is short. */
function board(guesses: Guess[], rows: number, cols: number, u: number) {
  const per = Math.ceil(rows / cols);
  const gap = u * 0.5;
  const bw = u * LENGTH;
  const width = bw * cols + gap * (cols - 1);
  const height = Math.max(per * u, width / 4);
  const top = (height - per * u) / 2;
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  for (let i = 0; i < rows; i++) {
    const g = guesses[i];
    const x0 = Math.floor(i / per) * (bw + gap);
    const y = top + (i % per) * u;
    if (g) spots.push({ r: [x0, y, bw, u], label: up(g.word), a11y: said(g, i) });
    for (let k = 0; k < LENGTH; k++) {
      const x = x0 + k * u;
      const cx = x + u / 2;
      const cy = y + u / 2;
      const box: [number, number, number, number, number] = [
        x + 1.5,
        y + 1.5,
        u - 3,
        u - 3,
        u * 0.16,
      ];
      if (!g) {
        shapes.push({ rect: box, fill: 'soft' });
        continue;
      }
      const m = g.marks[k];
      shapes.push({ rect: box, fill: TONE[m] });
      shapes.push({
        text: up(g.word[k]),
        at: [cx, m === 'placed' ? cy - u * 0.05 : cy],
        size: u * 0.5,
        fill: m === 'absent' ? 'muted' : 'ink',
      });
      if (m === 'placed')
        shapes.push({
          path: [cx - u * 0.2, y + u * 0.82, cx + u * 0.2, y + u * 0.82],
          line: 'ink',
          width: u * 0.07,
        });
      if (m === 'present')
        shapes.push({
          circle: [x + u * 0.82, y + u * 0.18, u * 0.06],
          line: 'ink',
          width: u * 0.04,
        });
    }
  }
  return { width, height, shapes, spots };
}

export default defineMini<{ guesses: Guess[]; secret: string | null }>({
  accent: 'leaf',
  lines: 0,
  watch: false,
  things: {
    placed: { about: [SAYS.placed] },
    present: { about: [SAYS.present] },
    absent: { about: [SAYS.absent] },
  },
  view({ guesses, secret }, { result }) {
    const n = guesses.length;
    const score = `${n}/${TRIES}`;
    if (result) {
      const won = !!guesses[n - 1]?.marks.every((m) => m === 'placed');
      const word = secret ?? '';
      return {
        score,
        prompt: won ? CHEERS[n - 1] : word ? `The word was ${up(word)}` : 'Out of guesses',
        a11y: won ? `Solved in ${count(n)}. The word was ${word}` : `The word was ${word}`,
        parts: [{ a11y: 'Your guesses', scene: board(guesses, Math.max(n, 2), 1, 44) }],
      };
    }
    const known = letters(guesses);
    const left = TRIES - n;
    const pattern = Array.from({ length: LENGTH }, (_, k) => {
      const g = guesses.find((x) => x.marks[k] === 'placed');
      return g ? up(g.word[k]) : 'blank';
    }).join(' ');
    const of = (m: Mark) =>
      Object.keys(known)
        .filter((l) => known[l] === m)
        .sort()
        .map(up)
        .join(' ');
    const last = guesses[n - 1];
    return {
      score,
      prompt: !n
        ? 'Find the secret five-letter word'
        : left === 1
          ? 'Last guess'
          : `Guess ${n + 1} of ${TRIES}`,
      a11y: {
        label: last
          ? `${count(left)} left. ${up(last.word)}: ${[...last.word].map((l, k) => `${up(l)} ${SAYS[last.marks[k]]}`).join(', ')}`
          : 'Find the secret five-letter word in six guesses',
        about: n
          ? [
              `so far: ${pattern}`,
              !!of('present') && `in another spot: ${of('present')}`,
              !!of('absent') && `not in the word: ${of('absent')}`,
            ]
          : [],
      },
      parts: [
        { a11y: 'Your guesses', scene: board(guesses, TRIES, 2, 28) },
        {
          a11y: 'Letters',
          keys: {
            layout: 'letters',
            keys: [...KEYS].map((l): MiniKey => {
              const m = known[l];
              return m ? { key: up(l), tone: TONE[m], a11y: { thing: m } } : { key: up(l) };
            }),
          },
        },
      ],
      moves: [
        {
          enter: {
            length: LENGTH,
            as: 'lower',
            move: ['guess', MINI_INPUT],
            label: 'Guess',
            a11y: {
              label: 'Guess a five-letter word',
              about: [n > 0 && `so far: ${pattern}`, `${count(left)} left`],
              icon: 'word',
            },
          },
        },
      ],
    };
  },
});
