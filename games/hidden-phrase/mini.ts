import { defineMini, type MiniKey, type MiniPart, type MiniShape, type MiniSpot } from 'zolvery';
import { HIDDEN, isLetter, MISSES, misses } from './phrase';

const KEYS = 'qwertyuiopasdfghjklzxcvbnm';
const up = (c: string) => c.toUpperCase();
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Breaks words into lines of at most `cols` characters. */
function wrap(words: string[], cols: number): string[][] {
  const lines: string[][] = [[]];
  let used = 0;
  for (const w of words) {
    if (used && used + 1 + w.length > cols) {
      lines.push([]);
      used = 0;
    }
    used += (used ? 1 : 0) + w.length;
    lines[lines.length - 1].push(w);
  }
  return lines;
}
const width = (line: string[]) => line.join(' ').length;

const spell = (w: string) =>
  [...w]
    .filter((c) => isLetter(c) || c === HIDDEN)
    .map((c) => (c === HIDDEN ? 'blank' : up(c)))
    .join(' ');

export default defineMini<{ category: string; shown: string; tried: string }>({
  accent: 'sand',
  view({ category, shown, tried }, { result }) {
    const left = MISSES - misses(shown, tried);
    const won = !!result?.winners.length;
    const words = shown.split(' ');
    const last = tried[tried.length - 1];
    const hits = last ? shown.split(last).length - 1 : 0;
    const wrong = [...tried].filter((c) => !shown.includes(c)).map(up);
    const hidden = shown.split(HIDDEN).length - 1;

    // The narrowest lines that need no more rows than a wide layout.
    let cols = Math.max(result ? 8 : 11, ...words.map((w) => w.length));
    while (wrap(words, cols).length > (result ? 5 : 3)) cols++;
    const lines = wrap(words, cols);
    const cols0 = Math.max(...lines.map(width));
    const W = 300;
    const u = Math.min(result ? 40 : 32, (W - 4) / Math.max(cols0, 7));
    const rowH = u * 1.15;
    const H = Math.max(76, lines.length * rowH);
    const top = (H - lines.length * rowH) / 2;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    lines.forEach((line, r) => {
      let x = (W - width(line) * u) / 2;
      const y = top + r * rowH;
      for (const w of line) {
        const whole = !w.includes(HIDDEN);
        spots.push({
          r: [x, y, w.length * u, u],
          label: `Word ${spots.length + 1}`,
          a11y: whole ? w.replace(/[^a-z'-]/g, '') : `Word ${spots.length + 1}: ${spell(w)}`,
        });
        for (const c of w) {
          const cx = x + u / 2;
          if (c === HIDDEN)
            shapes.push({
              rect: [x + 1.5, y + 1, u - 3, u - 2, 5],
              fill: 'soft',
              line: 'faint',
              width: 1.5,
            });
          else if (isLetter(c)) {
            const lost = !tried.includes(c);
            const fill = lost ? 'soft' : won || (!result && c === last) ? 'accent' : 'tint';
            shapes.push({
              rect: [x + 1.5, y + 1, u - 3, u - 2, 5],
              fill,
              line: lost ? 'faint' : 'ink',
              width: 1.5,
            });
            shapes.push({
              text: up(c),
              at: [cx, y + u / 2],
              size: u * 0.62,
              fill: lost ? 'muted' : 'ink',
            });
          } else shapes.push({ text: c, at: [cx, y + u / 2], size: u * 0.7, fill: 'muted' });
          x += u;
        }
        x += u;
      }
    });

    const news = !last
      ? ''
      : hits
        ? `${hits === 1 ? 'One' : hits} ${up(last)}${hits === 1 ? '' : 's'}`
        : `No ${up(last)}`;
    const parts: MiniPart[] = [
      {
        a11y: result ? `The phrase: ${shown}` : `Hidden phrase of ${count(words.length, 'word')}`,
        scene: { width: W, height: H, accent: 'sand', shapes, spots },
      },
    ];
    if (!result)
      parts.push({
        a11y: 'Letters',
        keys: {
          layout: 'letters',
          keys: [...KEYS].map(
            (c): MiniKey =>
              tried.includes(c)
                ? {
                    key: up(c),
                    off: true,
                    tone: shown.includes(c) ? 'good' : undefined,
                    a11y: { about: [shown.includes(c) ? 'in the phrase' : 'not in the phrase'] },
                  }
                : { key: up(c) },
          ),
        },
      });
    return {
      score: result ? undefined : `Misses ${MISSES - left}/${MISSES}`,
      prompt: result
        ? category
        : news
          ? `${category}: ${news}${left === 1 && !hits ? '. One miss left' : ''}`
          : `${category}: guess a letter`,
      a11y: result
        ? { label: `The phrase was "${shown}"`, about: [`category: ${category}`] }
        : {
            label: `${count(left, 'miss', 'misses')} left, ${count(hidden, 'letter')} still hidden`,
            about: [
              `category: ${category}`,
              wrong.length > 0 && `not in the phrase: ${wrong.join(' ')}`,
            ],
          },
      parts,
      moves: [...KEYS]
        .filter((c) => !tried.includes(c))
        .map((c) => ({
          to: `keys:${up(c)}`,
          move: ['guess', c] as [string, string],
          a11y: { label: `Guess ${up(c)}`, icon: 'word' as const },
        })),
    };
  },
});
