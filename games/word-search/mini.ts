import {
  defineMini,
  MINI_INPUT,
  type MiniMove,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type Move,
  miniGrid,
} from 'zolvery';
import { type Span, shapeOf } from './search';

interface Seen {
  theme: string;
  size: number;
  grid: string;
  words: string[];
  spans: (Span | null)[];
  hint: number;
  hints: number;
}

const COLORS = ['blue', 'orange', 'green', 'purple', 'pink', 'teal'] as const;
const W = 296;
const H = 280;
const up = (w: string) => w.toUpperCase();

/** Each way a word runs, the line a cell is on, and the names of the two halves. */
const WAYS: [string, (r: number, c: number) => number, string, string][] = [
  ['across', (r) => r, 'top half', 'bottom half'],
  ['down', (_, c) => c, 'left half', 'right half'],
  ['diagonal, top left to bottom right', (r, c) => r - c, 'upper right', 'lower left'],
  ['diagonal, bottom left to top right', (r, c) => r + c, 'upper left', 'lower right'],
];

function facts(head: string, words: string[]): string[] {
  const out: string[] = [];
  let now = '';
  for (const w of words) {
    if (now && now.length + w.length + 2 > 96 - head.length) {
      out.push(now);
      now = '';
    }
    now = now ? `${now}, ${w}` : w;
  }
  if (now) out.push(now);
  return out.map((l, i) => (i ? l : `${head}: ${l}`));
}

export default defineMini<Seen>({
  accent: 'sky',
  lines: 0,
  watch: false,
  settings: { level: 'easy' },
  things: {
    hint: {
      icon: 'word',
      about: ['rings the first letter of a word', 'counts as a hint'],
      aliases: ['clue', 'give me a hint'],
    },
    hinted: { about: ['a word starts here'] },
    found: { about: ['in a found word'] },
  },
  view(s, { result }) {
    const { size, grid, words, spans, hint } = s;
    const g = shapeOf(size);
    const count = spans.filter(Boolean).length;
    const score = `${count}/${words.length}`;
    const left = words.filter((_, i) => !spans[i]);
    const got = words.filter((_, i) => spans[i]);
    const inWord = new Map<number, number>();
    spans.forEach((w, i) => {
      if (w) for (const c of g.line(w[0], w[1]) ?? []) inWord.set(c, i);
    });
    const place = (c: number) => `row ${g.row(c) + 1}, column ${g.col(c) + 1}`;
    const cellWords = (c: number) => ({
      label: `${up(grid[c])}, ${place(c)}`,
      ...(c === hint ? { thing: 'hinted' } : inWord.has(c) ? { thing: 'found' } : {}),
    });

    const prompt = result
      ? s.theme
      : hint >= 0
        ? 'A word starts at the ring'
        : count
          ? s.theme
          : 'Tap both ends of a word';
    const a11y = {
      label: `${s.theme}. ${count} of ${words.length} words found`,
      about: [
        hint >= 0 && `a word starts at ${up(grid[hint])} in ${place(hint)}`,
        ...facts('still hidden', left).slice(0, 2),
        ...facts('found', got).slice(0, 2),
      ],
    };

    // A pick sends the earlier cell first.
    const news = spans.flatMap((w, i): { move: Move; says: string }[] =>
      w
        ? [
            {
              move: ['find', [[Math.min(w[0], w[1]), Math.max(w[0], w[1])]]],
              says: `Found ${up(words[i])}`,
            },
          ]
        : [],
    );

    const moves: MiniMove[] = [];
    const pick = (cells: number[], label: string, submit?: string): MiniMove => ({
      pick: {
        from: cells,
        min: 2,
        max: 2,
        move: ['find', [MINI_INPUT]],
        label: 'Mark',
        submit,
        // No sets are offered outright, since they would give the words away.
        suggest: [],
        a11y: {
          label,
          about: ['the first and last letters, in a straight line'],
          icon: 'word',
        },
      },
    });
    if (!result && hint < 0)
      moves.push({
        to: 'menu',
        label: 'Show a hint',
        move: ['hint'],
        a11y: { label: 'Show a hint', thing: 'hint' },
      });

    // Custom grids past 12 a side are too large to describe.
    if (size > 12) return { score, prompt: s.theme, a11y, parts: [] };

    // Larger grids are described cell by cell for voice play.
    if (size > 8 || words.length > 9) {
      const parts: MiniPart[] = [
        {
          a11y: 'Word search grid',
          ...miniGrid(
            size,
            size,
            (i) => {
              const w = inWord.get(i);
              return {
                text: up(grid[i]),
                tint: i === hint ? 'hold' : w === undefined ? undefined : COLORS[w % 6],
                a11y: cellWords(i),
              };
            },
            { look: 'framed' },
          ),
        },
      ];
      if (!result) {
        if (grid.length <= 100) moves.push(pick(g.cells.slice(), 'Pick both ends of a word'));
        // A pick holds 100 cells, so each direction is split in two halves of whole lines.
        else
          for (const [way, key, one, two] of WAYS) {
            const mid = key((size - 1) / 2, (size - 1) / 2);
            const first = (c: number) => key(g.row(c), g.col(c)) < mid;
            moves.push(
              pick(g.cells.filter(first), `Mark a word ${way}, ${one}`),
              pick(
                g.cells.filter((c) => !first(c)),
                `Mark a word ${way}, ${two}`,
              ),
            );
          }
      }
      return { score, prompt, a11y, parts, moves, news };
    }

    const rows = Math.ceil(words.length / 3);
    const foot = Math.max(44, rows * 18);
    const u = Math.min(34, (H - foot - 8) / size);
    const side = u * size;
    const x0 = (W - side) / 2;
    const y0 = 0;
    const cx = (c: number) => x0 + (g.col(c) + 0.5) * u;
    const cy = (c: number) => y0 + (g.row(c) + 0.5) * u;
    const shapes: MiniShape[] = [{ rect: [x0, y0, side, side, 10], fill: 'soft' }];
    spans.forEach((w, i) => {
      if (w)
        shapes.push({
          path: [cx(w[0]), cy(w[0]), cx(w[1]), cy(w[1])],
          line: COLORS[i % 6],
          width: u * 0.74,
        });
    });
    if (hint >= 0)
      shapes.push({
        circle: [cx(hint), cy(hint), u * 0.42],
        fill: 'hold',
        line: 'ink',
        width: 2.5,
      });
    const spots: MiniSpot[] = [];
    for (const c of g.cells) {
      shapes.push({ text: up(grid[c]), at: [cx(c), cy(c)], size: u * 0.52 });
      spots.push({
        r: [cx(c) - u / 2, cy(c) - u / 2, u, u],
        label: up(grid[c]),
        a11y: cellWords(c),
      });
    }

    const top = y0 + side + 8;
    const bw = result ? 0 : 62;
    const lw = W - (bw ? bw + 6 : 0);
    const cw = lw / 3;
    const rh = Math.min(22, foot / rows);
    const ly = top + (foot - rh * rows) / 2;
    words.forEach((w, i) => {
      const x = (i % 3) * cw;
      const y = ly + Math.floor(i / 3) * rh;
      const done = !!spans[i];
      if (done) shapes.push({ rect: [x + 1.5, y + 1.5, cw - 3, rh - 3, 6], fill: COLORS[i % 6] });
      shapes.push({
        text: up(w),
        at: [x + cw / 2, y + rh / 2],
        size: Math.min(12.5, rh * 0.62, (cw - 8) / (w.length * 0.74)),
      });
      spots.push({
        r: [x, y, cw, rh],
        label: up(w),
        a11y: { label: w, about: [done ? 'found' : 'still hidden'] },
      });
    });
    if (!result) {
      const r: [number, number, number, number] = [W - bw, top, bw, foot];
      shapes.push({ rect: [r[0] + 1, r[1] + 3, r[2] - 2, r[3] - 6, 12], fill: 'ink' });
      shapes.push({ text: 'Mark', at: [r[0] + bw / 2, top + foot / 2], size: 15, fill: 'paper' });
      spots.push({ id: 'go', r, label: 'Mark' });
      moves.push(pick(g.cells.slice(), 'Pick both ends of a word', 'scene:go'));
    }
    return {
      score,
      prompt,
      a11y,
      parts: [
        {
          a11y: 'Word search grid',
          scene: { width: W, height: top + foot, accent: 'sky', shapes, spots },
        },
      ],
      moves,
      news,
    };
  },
});
