import {
  defineMini,
  MINI_INPUT,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  miniButton,
} from 'zolvery';
import { FIRST, FULL, LAST, leeway, type QuizEvent, ROUNDS } from './years';

type Done = QuizEvent & { guess: number; points: number };
interface Seen {
  at: number;
  event: string;
  topic: string;
  done: Done[];
}

const W = 300;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const tone = (n: number): MiniPaint => (n >= 60 ? 'good' : n > 0 ? 'accent' : 'soft');

function miss(d: Done) {
  const off = d.guess - d.year;
  if (!off) return 'Spot on!';
  const n = Math.abs(off);
  return `${n} ${n === 1 ? 'year' : 'years'} too ${off < 0 ? 'early' : 'late'}`;
}

/** Breaks text into lines of at most `most` characters. */
function wrap(text: string, most: number): string[] {
  const out: string[] = [];
  let now = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = word.slice(0, most);
    if (now && now.length + 1 + w.length > most) {
      out.push(now);
      now = w;
    } else now = now ? `${now} ${w}` : w;
  }
  if (now) out.push(now);
  return out;
}

/** At most `count` lines, cutting the rest short. */
function clip(text: string, most: number, count: number): string[] {
  const all = wrap(text, most);
  if (all.length <= count) return all;
  const out = all.slice(0, count);
  out[count - 1] = `${out[count - 1].slice(0, most - 3).trimEnd()}...`;
  return out;
}

const short = (t: string, most: number) => (t.length <= most ? t : `${t.slice(0, most - 3)}...`);

export default defineMini<Seen>({
  accent: 'sand',
  lines: 3,
  watch: false,
  view(s, { result }) {
    const total = s.done.reduce((n, d) => n + d.points, 0);
    const score = `${total}/${ROUNDS * FULL}`;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const scene = (height: number, a11y: string) => ({
      a11y,
      scene: { width: W, height, accent: 'sand' as const, shapes, spots },
    });
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const block = (lines: string[], x: number, y: number, size: number, fill?: MiniPaint) =>
      lines.forEach((l, i) => {
        text(l, x, y + (i - (lines.length - 1) / 2) * size * 1.25, size, fill);
      });

    if (result) {
      const row = 44;
      s.done.forEach((d, i) => {
        const y = i * row;
        shapes.push({ rect: [0, y + 2, W, row - 4, 9], fill: 'soft' });
        shapes.push({ rect: [0, y + 2, 58, row - 4, 9], fill: tone(d.points) });
        text(String(d.year), 29, y + 16, 16);
        text(`+${d.points}`, 29, y + 32, 11, 'muted');
        block(clip(d.event, 40, 2), 178, y + row / 2, 11);
        spots.push({
          r: [0, y + 2, W, row - 4],
          label: short(d.event, 48),
          a11y: {
            label: `${d.year}, ${pts(d.points)}`,
            about: [...wrap(d.event, 100), `you guessed ${d.guess}`],
            value: d.points,
          },
        });
      });
      const last = s.done[s.done.length - 1];
      return {
        score,
        prompt: last ? `Last round: ${last.year}. ${miss(last)}` : `You scored ${pts(total)}`,
        a11y: {
          label: `You scored ${total} of ${ROUNDS * FULL} points`,
          about: last ? [`last round: ${miss(last)}, ${pts(last.points)}`] : [],
        },
        parts: [scene(Math.max(80, s.done.length * row), 'Your rounds')],
      };
    }

    const done = s.done[s.at];
    if (done) {
      const event = clip(done.event, 42, 3);
      const top = event.length * 16 + 6;
      block(event, W / 2, top / 2, 12.5, 'muted');
      spots.push({
        r: [0, 0, W, top],
        label: short(done.event, 48),
        a11y: { label: 'The event', about: wrap(done.event, 100) },
      });

      const y = top + 4;
      shapes.push({ rect: [8, y, 134, 58, 12], fill: 'soft' });
      text('Your guess', 75, y + 14, 12, 'muted');
      text(String(done.guess), 75, y + 38, 26);
      shapes.push({ rect: [158, y, 134, 58, 12], fill: 'accent' });
      text('The year', 225, y + 14, 12);
      text(String(done.year), 225, y + 38, 26);
      spots.push({
        r: [8, y, 134, 58],
        label: `Your guess ${done.guess}`,
        a11y: { label: `Your guess: ${done.guess}`, value: done.guess },
      });
      spots.push({
        r: [158, y, 134, 58],
        label: `The year ${done.year}`,
        a11y: { label: `The year: ${done.year}`, value: done.year },
      });

      // The same timeline the full game draws.
      const gap = Math.abs(done.year - done.guess);
      const span = Math.max(gap * 1.6, leeway(done.year) * 4);
      const mid = (done.year + done.guess) / 2;
      const x = (v: number) => W / 2 + ((v - mid) / span) * (W - 40);
      const [a, b] = [x(done.year), x(done.guess)];
      const ly = y + 76;
      shapes.push({ path: [20, ly, W - 20, ly], line: 'faint', width: 3 });
      if (gap) shapes.push({ path: [a, ly, b, ly], line: 'deep', width: 5 });
      shapes.push({ circle: [b, ly, 7], fill: 'paper', line: 'ink', width: 2.5 });
      shapes.push({ circle: [a, ly, 8], fill: 'accent', line: 'ink', width: 2.5 });

      const note = clip(done.note, 44, 4);
      const ny = ly + 16;
      const nh = note.length * 16;
      block(note, W / 2, ny + nh / 2, 12.5);
      spots.push({
        r: [0, ny, W, Math.max(nh, 10)],
        label: short(done.note, 48) || 'Note',
        a11y: { label: 'More about it', about: wrap(done.note, 100) },
      });

      const go = miniButton('Next round', ['next'], 'next', `Start round ${s.at + 2}`);
      return {
        score,
        prompt: `${miss(done)}${done.guess === done.year ? '' : '.'} +${done.points}`,
        a11y: {
          label: `It was ${done.year}. You guessed ${done.guess}: ${miss(done).toLowerCase()}, ${pts(done.points)}`,
          about: [`round ${s.at + 1} of ${ROUNDS} over`, `total ${pts(total)}`],
        },
        parts: [scene(ny + nh + 4, 'The answer'), go.part],
        moves: go.moves,
      };
    }

    return {
      score,
      prompt: s.event,
      a11y: {
        label: `Round ${s.at + 1} of ${ROUNDS}. In what year? ${s.event}`,
        about: [`topic: ${s.topic}`, 'older events forgive bigger misses'],
      },
      parts: [
        {
          optional: true,
          stats: [
            {
              label: short(s.topic, 16) || 'Round',
              value: s.at + 1,
              of: ROUNDS,
              a11y: `Round ${s.at + 1} of ${ROUNDS}, ${s.topic}`,
            },
          ],
        },
        { a11y: 'Number keys', keys: { layout: 'pad', keys: '1234567890', cols: 5 } },
      ],
      moves: [
        {
          enter: {
            length: 4,
            min: 1,
            as: 'number',
            move: ['guess', MINI_INPUT],
            label: 'Guess',
            a11y: {
              label: 'Guess the year',
              about: [
                `a year from ${FIRST} to ${LAST}`,
                `the exact year scores ${FULL}`,
                'near misses still score',
              ],
              icon: 'number',
            },
          },
        },
      ],
    };
  },
});
