import {
  defineMini,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Steps,
} from 'zolvery';
import { apart, dictionary, MOST, type Puzzle, top } from './ladder';
import list from './words.txt';

const words = dictionary(list);
const KEYS = 'QWERTYUIOPASDFGHJKLZXCVBNM';
const up = (w: string) => w.toUpperCase();
const spell = (w: string) => [...up(w)].join(' ');
const count = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;
const W = 300;

function tile(
  x: number,
  y: number,
  w: number,
  h: number,
  ch: string,
  fill: MiniPaint,
): MiniShape[] {
  return [
    { rect: [x + 1.5, y + 1.5, w - 3, h - 3, 7], fill },
    {
      text: up(ch),
      at: [x + w / 2, y + h / 2],
      size: Math.min(h, w) * 0.55,
      fill: fill === 'ink' ? 'paper' : 'ink',
    },
  ];
}

/** Splits a list of words into facts short enough to read. */
function facts(lead: string, ws: string[], most: number): string[] {
  const out: string[] = [];
  let now = lead;
  for (const w of ws) {
    if (now.length + w.length + 2 > 100) {
      out.push(now);
      now = w;
    } else now += (now === lead ? ' ' : ', ') + w;
  }
  if (ws.length) out.push(now);
  return out.slice(0, most);
}

export default defineMini<Puzzle & Steps<string>>({
  accent: 'sky',
  things: {
    undo: { icon: 'undo' },
    hint: {
      icon: 'word',
      about: ['adds a word toward the goal', 'may take you back a few steps'],
      aliases: ['clue', 'help'],
    },
    goal: { aliases: ['target', 'finish'] },
  },
  view(s, { result }) {
    const ladder = [s.from, ...s.steps];
    const n = s.from.length;
    const k = s.steps.length;
    const now = top(s);
    const score = `${k}/${s.par}`;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const scene = (height: number, a11y: string): MiniPart => ({
      a11y,
      scene: { width: W, height, accent: 'sky', shapes, spots },
    });

    if (result) {
      // Long ladders keep their last rungs, each as one word.
      const from = Math.max(0, ladder.length - 24);
      const shown = ladder.slice(from);
      const cols = Math.ceil(shown.length / 8);
      const per = Math.ceil(shown.length / cols);
      const h = Math.min(40, 240 / per);
      const w = Math.min(h * 1.4, (W / cols - 8) / n);
      shown.forEach((word, j) => {
        const i = from + j;
        const x = (Math.floor(j / per) + 0.5) * (W / cols) - (w * n) / 2;
        const y = (j % per) * h;
        if (cols > 1) {
          shapes.push({ rect: [x, y + 2, w * n, h - 4, 7], fill: word === s.to ? 'good' : 'soft' });
          shapes.push({ text: up(word), at: [x + (w * n) / 2, y + h / 2], size: h * 0.5 });
        } else
          for (let c = 0; c < n; c++) {
            const fill =
              word === s.to ? 'good' : i && word[c] !== ladder[i - 1][c] ? 'accent' : 'soft';
            shapes.push(...tile(x + c * w, y, w, h, word[c], fill));
          }
        spots.push({
          r: [x, y, w * n, h],
          label: up(word),
          a11y: i ? `Step ${i}: ${word}` : `Start: ${word}`,
        });
      });
      return {
        score,
        prompt: `${count(k)}, par ${s.par}`,
        a11y: {
          label: `You turned ${s.from} into ${s.to} in ${count(k)}, par ${s.par}`,
          about: facts('ladder:', ladder, 4),
        },
        parts: [scene(Math.max(76, per * h), 'Your ladder')],
      };
    }

    const gap = apart(now, s.to);
    const next = k < MOST ? words.near(now, true).filter((w) => !ladder.includes(w)) : [];
    if (gap === 1 && k < MOST && !next.includes(s.to)) next.push(s.to);
    const add = (w: string): [string, [number, string[]][]] => ['step', [[k, [w]]]];
    const moves: MiniMove[] = [];

    const H = 124;
    const w = Math.min(52, 228 / n);
    const x0 = (228 - w * n) / 2;
    const past = ladder.slice(0, -1);
    const room = n > 4 ? 3 : 4;
    const trail = past.length > room ? [past[0], '...', ...past.slice(2 - room)] : past;
    shapes.push({
      text: past.length ? up(trail.join(' > ')) : 'Change one letter',
      at: [114, 11],
      size: 13,
      fill: 'muted',
    });
    for (let c = 0; c < n; c++) {
      const changed = k > 0 && now[c] !== ladder[k - 1][c];
      // A chosen letter gets a dark outline, so the rest go without one.
      shapes.push(...tile(x0 + c * w, 26, w, 44, now[c], changed ? 'accent' : 'soft'));
      spots.push({
        id: `c${c}`,
        r: [x0 + c * w, 26, w, 44],
        label: up(now[c]),
        a11y: {
          label: `${up(now[c])}, letter ${c + 1} of ${now}`,
          about: [now[c] === s.to[c] && 'matches the goal'],
        },
      });
      shapes.push(...tile(x0 + c * w, 80, w, 42, s.to[c], 'ink'));
    }
    spots.push({
      id: 'goal',
      r: [x0, 80, w * n, 42],
      label: `Goal ${up(s.to)}`,
      a11y: `Goal: ${s.to}`,
    });

    for (const word of next) {
      const c = [...word].findIndex((ch, i) => ch !== now[i]);
      const left = apart(word, s.to);
      const put: MiniTap = {
        move: add(word),
        a11y: {
          label: `Change to ${word}`,
          about: [
            `swaps ${up(now[c])} for ${up(word[c])}`,
            left ? `${left} ${left === 1 ? 'letter' : 'letters'} from ${s.to}` : 'reaches the goal',
          ],
          icon: 'word',
        },
      };
      moves.push({ ...put, to: `keys:${up(word[c])}`, label: up(word) });
      moves.push({
        ...put,
        from: `scene:c${c}`,
        to: `keys:${up(word[c])}`,
        ask: `Pick a letter to replace ${up(now[c])}`,
      });
    }
    if (gap === 1 && k < MOST)
      moves.push({
        to: 'scene:goal',
        move: add(s.to),
        a11y: { label: `Change to ${s.to}`, about: ['reaches the goal'], icon: 'word' },
      });

    (['undo', 'hint'] as const).forEach((id, i) => {
      const y = 30 + i * 52;
      const off = id === 'undo' && !k;
      const label = id === 'undo' ? 'Undo' : 'Hint';
      shapes.push({
        rect: [238, y, 60, 36, 12],
        fill: off ? 'soft' : 'paper',
        line: off ? 'faint' : 'ink',
        width: 2,
      });
      shapes.push({ text: label, at: [268, y + 18], size: 15, fill: off ? 'faint' : 'ink' });
      spots.push({ id, r: [236, y - 2, 64, 40], label });
      if (!off)
        moves.push(
          id === 'undo'
            ? {
                to: 'scene:undo',
                move: ['step', [[k - 1, []]]],
                a11y: {
                  label: `Undo ${now}`,
                  about: [`goes back to ${ladder[k - 1]}`],
                  thing: 'undo',
                },
              }
            : { to: 'scene:hint', move: ['hint'], a11y: { label: 'Get a hint', thing: 'hint' } },
        );
    });

    return {
      score,
      prompt:
        k >= MOST
          ? 'That ladder is too long. Undo a few'
          : !next.length
            ? 'No words from here. Undo one'
            : gap === 1
              ? `${up(s.to)} is one letter away`
              : k
                ? `${count(k)} so far. Par is ${s.par}`
                : `Turn ${up(s.from)} into ${up(s.to)}`,
      a11y: {
        label: `Now at ${now} (${spell(now)}). The goal is ${s.to} (${spell(s.to)}), ${gap} ${gap === 1 ? 'letter' : 'letters'} away`,
        about: [
          `${count(k)} taken, par ${s.par}`,
          'change one letter at each step',
          ...facts('used:', past, 3),
        ],
      },
      parts: [
        scene(H, 'Ladder'),
        { a11y: 'Letters', keys: { layout: 'letters', keys: KEYS, bare: true } },
      ],
      moves,
    };
  },
});
