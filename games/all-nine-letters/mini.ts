import { defineMini, MINI_INPUT, type MiniMove, type MiniPart, type MiniShape } from 'zolvery';
import { CENTER, points, SHORTEST, SIZE, total } from './hunt';

interface Seen {
  nope: string;
  rack: string;
  goal: number;
  found: string[];
  count: number;
  missed: string[] | null;
}

const up = (w: string) => w.toUpperCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const many = (n: number) => `${n} word${n === 1 ? '' : 's'}`;

/** Words joined into lines of at most `most` characters. */
function lines(words: string[], most: number, sep: string): string[] {
  const out: string[] = [];
  let now = '';
  for (const w of words) {
    if (now && now.length + sep.length + w.length > most) {
      out.push(now);
      now = '';
    }
    now = now ? now + sep + w : w;
  }
  if (now) out.push(now);
  return out;
}
const facts = (head: string, words: string[], most: number) =>
  lines(words, 96 - head.length, ', ')
    .slice(0, most)
    .map((l, i) => (i ? l : `${head}: ${l}`));

/** Rough width of capitals in the display face. */
const span = (w: string, size: number) => w.length * size * 0.7 + 12;

/** Words laid out in rows of `width`, the last row ending with how many more there are. */
function flow(words: string[], width: number, rows: number, size: number, gap: number) {
  const out: { text: string; x: number; w: number; row: number }[] = [];
  let x = 0;
  let row = 0;
  for (let i = 0; i < words.length; i++) {
    const text = up(words[i]);
    const w = span(text, size);
    const rest = words.length - i - 1;
    const spare = rest ? span('+00', size) + gap : 0;
    if (x && x + w + (row === rows - 1 ? spare : 0) > width) {
      if (row === rows - 1) {
        const more = `+${words.length - i}`;
        out.push({ text: more, x, w: span(more, size), row });
        break;
      }
      row++;
      x = 0;
    }
    out.push({ text, x, w, row });
    x += w + gap;
  }
  return out;
}

function draw(
  shapes: MiniShape[],
  words: string[],
  o: {
    x: number;
    y: number;
    width: number;
    rows: number;
    h: number;
    size: number;
    fill: 'tint' | 'soft';
  },
) {
  const laid = flow(words, o.width, o.rows, o.size, 6);
  const rows = laid.length ? laid[laid.length - 1].row + 1 : 0;
  for (let r = 0; r < rows; r++) {
    const line = laid.filter((l) => l.row === r);
    const end = line[line.length - 1];
    const x0 = o.x + (o.width - end.x - end.w) / 2;
    for (const l of line) {
      const y = o.y + r * o.h;
      const more = l.text[0] === '+';
      if (!more)
        shapes.push({
          rect: [x0 + l.x, y + 2, l.w, o.h - 4, 7],
          fill: l.text.length === SIZE && o.fill === 'tint' ? 'accent' : o.fill,
        });
      shapes.push({
        text: l.text,
        at: [x0 + l.x + l.w / 2, y + o.h / 2],
        size: o.size,
        fill: more || o.fill === 'soft' ? 'muted' : 'ink',
      });
    }
  }
  return rows * o.h;
}

/** The order of the letters in a draft, with the center letter kept in the middle. */
function orderIn(draft: unknown): number[] {
  const plain = Array.from({ length: SIZE }, (_, i) => i);
  if (!Array.isArray(draft) || draft.length !== SIZE || !plain.every((i) => draft.includes(i)))
    return plain;
  return pinned(draft);
}
function pinned(order: number[]) {
  const o = order.filter((i) => i !== CENTER);
  o.splice(CENTER, 0, CENTER);
  return o;
}
const spelt = (rack: string, order: number[]) => order.map((i) => rack[i]).join('');

/** Another order of the letters, the same each time this one is shown. */
function shuffled(rack: string, order: number[]): number[] {
  let x = order.reduce((h, i) => (h * 31 + i + rack.charCodeAt(i)) % 2147483647, 7) || 7;
  const next = order.slice();
  for (let tries = 0; tries < 8 && spelt(rack, pinned(next)) === spelt(rack, order); tries++)
    for (let i = next.length - 1; i > 0; i--) {
      x = (x * 48271) % 2147483647;
      const j = Math.floor((x / 2147483647) * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
  return pinned(next);
}

export default defineMini<Seen>({
  accent: 'sky',
  lines: 0,
  watch: false,
  things: {
    center: { about: ['center letter, needed in every word'] },
    shuffle: { icon: 'roll', aliases: ['shuffle', 'mix up the letters', 'rearrange'] },
    finish: { icon: 'score', about: ['ends the game'], aliases: ["I'm done", 'end game'] },
  },
  view(s, { result, draft }) {
    const score = total(s.found);
    const met = score >= s.goal;
    const bar = `${score}/${s.goal}`;
    const center = up(s.rack[CENTER]);
    const n = s.found.length;

    if (result) {
      const missed = s.missed ?? [];
      const found = s.found.slice().sort((a, b) => b.length - a.length);
      const W = 300;
      const shapes: MiniShape[] = [];
      let y = 0;
      const block = (title: string, words: string[], rows: number, fill: 'tint' | 'soft') => {
        if (!words.length) return;
        shapes.push({ text: title, at: [W / 2, y + 12], size: 15, fill: 'muted' });
        y += 28;
        y += draw(shapes, words, { x: 0, y, width: W, rows, h: 28, size: 13, fill }) + 10;
      };
      block('You found', found, missed.length ? 3 : 7, 'tint');
      block('Words you missed', missed, 3, 'soft');
      const height = Math.max(y, 76);
      return {
        score: bar,
        prompt: !missed.length
          ? 'You found every everyday word!'
          : met
            ? 'You reached the goal. Well played!'
            : `${pts(s.goal - score)} short of the goal`,
        a11y: {
          label: `${pts(score)} from ${many(n)}, against a goal of ${s.goal}`,
          about: [...facts('found', found, 3), ...facts('missed', missed, 2)],
        },
        parts: [{ a11y: 'Words', scene: { width: W, height, accent: 'sky', shapes } }],
      };
    }

    const newest = s.found.slice().reverse();
    const order = orderIn(draft);
    const rack = spelt(s.rack, order);
    const last = newest[0];
    const parts: MiniPart[] = [
      {
        a11y: 'Your letters',
        keys: {
          layout: 'rack',
          cols: 5,
          keys: [...rack].map((l, i) =>
            i === CENTER
              ? { key: up(l), tone: 'accent' as const, a11y: { label: up(l), thing: 'center' } }
              : { key: up(l) },
          ),
        },
      },
    ];
    const W = 300;
    const shapes: MiniShape[] = [];
    const mw = 212;
    shapes.push({
      text: met ? 'Goal reached' : `Goal ${s.goal}`,
      at: [48, 11],
      size: 14,
      fill: met ? 'deep' : 'ink',
    });
    shapes.push({ text: `${n}/${s.count} words`, at: [mw - 48, 11], size: 14, fill: 'muted' });
    shapes.push({ rect: [0, 24, mw, 8, 4], fill: 'soft' });
    if (score)
      shapes.push({
        rect: [0, 24, Math.max(8, mw * Math.min(1, score / s.goal)), 8, 4],
        fill: met ? 'good' : 'accent',
      });
    const mix: [number, number, number, number] = [222, 0, 78, 42];
    const fin: [number, number, number, number] = [222, 50, 78, 42];
    shapes.push({ rect: [223, 1, 76, 40, 10], fill: 'paper', line: 'ink', width: 1.5 });
    shapes.push({ text: 'Shuffle', at: [261, 21], size: 14, fill: 'ink' });
    shapes.push({
      rect: [223, 51, 76, 40, 10],
      fill: n ? (met ? 'accent' : 'paper') : 'soft',
      line: n ? 'ink' : 'faint',
      width: 1.5,
    });
    shapes.push({ text: 'Finish', at: [261, 71], size: 14, fill: n ? 'ink' : 'faint' });
    if (s.nope) {
      shapes.push({ rect: [0, 40, mw, 22, 7], fill: 'bad' });
      shapes.push({
        text: `${up(s.nope)} not in list`,
        at: [mw / 2, 51],
        size: 12,
      });
      draw(shapes, newest, { x: 0, y: 66, width: mw, rows: 1, h: 26, size: 13, fill: 'tint' });
    } else if (n)
      draw(shapes, newest, { x: 0, y: 40, width: mw, rows: 2, h: 26, size: 13, fill: 'tint' });
    else
      shapes.push(
        { text: 'Make words of four', at: [mw / 2, 57], size: 14, fill: 'muted' },
        { text: 'letters or more', at: [mw / 2, 76], size: 14, fill: 'muted' },
      );
    parts.push({
      a11y: { label: `Found ${n} of ${s.count} words`, about: facts('found', newest, 5) },
      scene: {
        width: W,
        height: 92,
        accent: 'sky',
        shapes,
        spots: [
          { r: [0, 0, mw, 34], label: 'Goal', a11y: `${pts(score)} toward a goal of ${s.goal}` },
          { id: 'shuffle', r: mix, label: 'Shuffle' },
          { id: 'finish', r: fin, label: 'Finish' },
        ],
      },
    });

    const moves: MiniMove[] = [
      {
        enter: {
          length: SIZE,
          min: SHORTEST,
          as: 'lower',
          move: ['play', MINI_INPUT],
          label: Array.from({ length: SIZE + 1 }, (_, k) =>
            k < SHORTEST ? 'Enter' : `Enter +${points('a'.repeat(k))}`,
          ),
          a11y: {
            label: 'Enter a word',
            about: [
              `four to nine letters, including ${center}`,
              `letters: ${[...up(rack)].join(' ')}`,
            ],
            icon: 'word',
          },
        },
      },
      {
        to: 'scene:shuffle',
        draft: shuffled(s.rack, order),
        a11y: { label: 'Shuffle the letters', thing: 'shuffle' },
      },
    ];
    if (n)
      moves.push({
        to: 'scene:finish',
        confirm: true,
        label: `Finish with ${score}`,
        ask: `Finish now with ${pts(score)}?`,
        move: ['finish'],
        a11y: {
          label: `Finish with ${pts(score)}`,
          thing: 'finish',
          about: [met ? 'goal reached' : `${pts(s.goal - score)} short of the goal`],
          value: score,
        },
      });

    return {
      score: bar,
      prompt: s.nope
        ? 'Not in the word list'
        : !last
          ? `Every word needs ${center}`
          : last.length === SIZE
            ? `All nine! +${points(last)}`
            : `${up(last)} scores ${points(last)}`,
      a11y: {
        label: `${s.nope ? `${s.nope} isn't in the word list. ` : last ? `Found ${last}. ` : ''}${pts(score)}, goal ${s.goal}. Every word needs ${center}`,
        about: [
          `letters: ${[...up(rack)].join(' ')}`,
          `${n} of ${s.count} words found`,
          'four letters score 1, each extra letter 1 more, all nine score 16',
          ...facts('found', newest, 2),
        ],
      },
      parts,
      moves,
      draft: { name: 'order', key: 'rack' },
    };
  },
});
