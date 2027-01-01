import { defineMini, type MiniPaint, type MiniShape, type MiniSpot } from 'zolvery';
import { type Clue, LENGTH, PICKS } from './crowd';

interface Seen {
  words: string[];
  clues: Clue[];
  secret: string | null;
}

const W = 300;
const up = (w: string) => w.toUpperCase();
const letters = (n: number) => `${n} ${n === 1 ? 'letter' : 'letters'}`;
const picks = (n: number) => `${n} ${n === 1 ? 'pick' : 'picks'}`;
const common = (w: string, c: string) => [...w].filter((l) => c.includes(l));

export default defineMini<Seen>({
  accent: 'sea',
  watch: false,
  things: {
    clue: { aliases: ['hint'], about: ['counts letters shared with the secret, in any order'] },
    pick: { icon: 'choose', aliases: ['confirm', 'guess'] },
  },
  view(s, { result }) {
    const { words, clues, secret } = s;
    const misses = clues.length - 1;
    const found = !!result?.winners.length;
    const spent = misses + (found ? 1 : 0);
    const last = clues[clues.length - 1];
    const live = !result && !secret;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];

    // Clues across the top.
    const dense = live && words.length > 16;
    const slots = dense ? clues.length : PICKS;
    const cw = dense ? Math.min(64, 232 / slots) : W / PICKS;
    for (let i = 0; i < slots; i++) {
      const c = clues[i];
      const x = i * cw;
      if (!c) {
        if (live) shapes.push({ rect: [x + 3, 2, cw - 6, 38, 9], line: 'soft', width: 2 });
        continue;
      }
      const now = live && c === last;
      shapes.push({
        rect: [x + 3, 2, cw - 6, 38, 9],
        fill: now ? 'accent' : 'soft',
        ...(now ? { line: 'ink' as const, width: 2 } : {}),
      });
      shapes.push({ text: up(c.word), at: [x + cw / 2, 14], size: cw < 62 ? 12 : 14 });
      shapes.push({
        text: `shares ${c.shared}`,
        at: [x + cw / 2, 30],
        size: cw < 62 ? 10.5 : 11.5,
        fill: now ? 'ink' : 'muted',
      });
      spots.push({
        r: [x + 3, 2, cw - 6, 38],
        label: `${up(c.word)} shares ${c.shared}`,
        a11y: {
          label: `${i ? 'Miss' : 'Free clue'} ${c.word}: shares ${letters(c.shared)}`,
          thing: 'clue',
          value: c.shared,
        },
      });
    }

    // The crowd.
    const cols = words.length > 12 ? 4 : 3;
    const rows = Math.ceil(words.length / cols);
    const top = 48;
    const bw = W / cols;
    const bh = live ? (dense ? 33 : 38) : Math.min(38, 190 / rows);
    const lw = Math.min(14, (bw - 14) / LENGTH);
    // A crowded board colors shared letters to stay within the shape limit.
    const lit = (w: string, k: number) => k >= 0 && k < LENGTH && last.word.includes(w[k]);
    let need = shapes.length + 2;
    for (const w of words) {
      const on = live && !clues.some((c) => c.word === w) && common(w, last.word).length > 0;
      need += on ? 1 + LENGTH : 2;
      if (on) for (let k = 0; k < LENGTH; k++) if (lit(w, k) && !lit(w, k - 1)) need++;
    }
    const tight = need > 150;
    words.forEach((w, i) => {
      const x = (i % cols) * bw;
      const y = top + Math.floor(i / cols) * bh;
      const cy = y + bh / 2;
      const missed = clues.some((c) => c.word === w);
      const it = w === secret;
      // Chosen words get a dark outline, so the rest go without one.
      const fill: MiniPaint = it ? 'good' : missed ? 'paper' : 'soft';
      shapes.push({ rect: [x + 3, y + 3, bw - 6, bh - 6, 8], fill });
      const x0 = x + (bw - lw * LENGTH) / 2;
      const shared = live && !missed ? common(w, last.word) : [];
      if (!shared.length)
        shapes.push({
          text: up(w),
          at: [x + bw / 2, cy],
          size: Math.min(15, lw * 1.1),
          fill: missed ? 'faint' : 'ink',
        });
      else
        for (let k = 0; k < LENGTH; k++) {
          const lit = shared.includes(w[k]);
          if (lit && !tight && (k === 0 || !shared.includes(w[k - 1]))) {
            let n = 1;
            while (k + n < LENGTH && shared.includes(w[k + n])) n++;
            shapes.push({ rect: [x0 + k * lw, cy - 10, n * lw, 20, 4], fill: 'accent' });
          }
          shapes.push({
            text: up(w[k]),
            at: [x0 + (k + 0.5) * lw, cy],
            size: Math.min(15, lw * 1.1),
            fill: !tight ? 'ink' : lit ? 'deep' : 'muted',
          });
        }
      spots.push({
        id: `w${i}`,
        r: [x + 2, y + 1, bw - 4, bh - 2],
        label: up(w),
        a11y: {
          label: w,
          about: [
            it && 'the secret word',
            missed && 'already picked',
            live &&
              !missed &&
              (shared.length
                ? `shares ${up(shared.join(' '))} with ${last.word}`
                : `shares nothing with ${last.word}`),
          ],
        },
      });
    });

    let height = top + rows * bh;
    const left = PICKS - spent;
    const score = `${left} left`;
    const said = clues.map((c) => `${c.word} shares ${c.shared}`).join(', ');
    const scene = (h: number) => ({
      a11y: 'Clues and crowd',
      scene: { width: W, height: h, accent: 'sea' as const, shapes, spots },
    });

    if (!live) {
      const word = secret ?? '';
      return {
        score: found ? picks(spent) : '0 left',
        prompt: found ? `${up(word)} was hiding in the crowd` : `The secret word was ${up(word)}`,
        a11y: {
          label: found
            ? `You found ${word} in ${picks(spent)}`
            : `Out of picks. The secret word was ${word}`,
          about: [said],
        },
        parts: [scene(height)],
      };
    }

    const [bx, by, pw] = dense ? [W - 64, 4, 62] : [70, height + 8, 160];
    shapes.push({ rect: [bx, by, pw, 34, 11], fill: 'accent' });
    shapes.push({
      text: dense ? 'Pick' : 'Pick this word',
      at: [bx + pw / 2, by + 17],
      size: 15,
    });
    spots.push({ id: 'pick', r: [bx, by, pw, 34], label: 'Pick this word' });
    if (!dense) height = by + 36;

    return {
      score,
      prompt: `The secret shares ${letters(last.shared)} with ${up(last.word)}`,
      a11y: {
        label: `Find the secret word among ${words.length}. ${picks(left)} left`,
        about: [said, 'letter order does not matter'],
      },
      parts: [scene(height)],
      moves: words.flatMap((w, i) =>
        clues.some((c) => c.word === w)
          ? []
          : [
              {
                from: `scene:w${i}`,
                to: 'scene:pick',
                ask: `${up(w)} shares ${common(w, last.word).length} with ${up(last.word)}. Pick it?`,
                move: ['pick', w] as [string, string],
                a11y: {
                  label: `Pick ${w}`,
                  about: [
                    ...clues
                      .slice(-4)
                      .map((c) => `shares ${letters(common(w, c.word).length)} with ${c.word}`),
                    left === 1 ? 'your last pick' : 'a miss becomes another clue',
                  ],
                  icon: 'word' as const,
                },
              },
            ],
      ),
    };
  },
});
