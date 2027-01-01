import {
  defineMini,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Sheet,
  type SheetFill,
} from 'zolvery';
import { clashes, fits, letters, type Puzzle, slotsOf } from './fit';

const W = 296;
const H = 280;
const up = (w: string) => w.toUpperCase();
const fill = (k: number, v: number): ['fill', SheetFill[]] => ['fill', [[k, v]]];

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

export default defineMini<Puzzle & Sheet>({
  accent: 'lilac',
  lines: 0,
  watch: false,
  settings: { level: 'easy' },
  things: {
    check: { icon: 'yes', about: ['marks wrong words', 'counts as a hint'], aliases: ['verify'] },
    hint: { icon: 'word', about: ['fills in one word', 'counts as a hint'], aliases: ['clue'] },
    clear: { icon: 'discard', about: ['takes out every word you placed'] },
    out: { icon: 'undo' },
  },
  view(s, { result }) {
    const { rows, cols, shape, words, cells } = s;
    const slots = slotsOf(s);
    const fixed = new Set(s.fixed ?? []);
    const shown = letters(s, slots, cells);
    const clash = clashes(s, slots, cells);
    const through: number[][] = Array.from({ length: rows * cols }, () => []);
    slots.forEach((slot, k) => {
      for (const i of slot.cells) through[i].push(k);
    });
    const filled = cells.filter(Boolean).length;
    const score = `${filled}/${slots.length}`;
    const size = (k: number) => slots[k].cells.length;
    const way = (k: number) => (slots[k].down ? 'down' : 'across');
    const where = (k: number) =>
      `${way(k)} from row ${Math.floor(slots[k].cells[0] / cols) + 1}, column ${(slots[k].cells[0] % cols) + 1}`;
    const pattern = (k: number) =>
      slots[k].cells.map((i) => (shown[i] ? up(shown[i]) : 'blank')).join(' ');
    const known = (k: number) => slots[k].cells.some((i) => shown[i]);
    const wrong = (k: number) => s.wrong.includes(k);

    const bank = words.map((_, j) => j + 1).filter((v) => !fixed.has(cells.indexOf(v)));
    const per = bank.length > 6 ? 4 : 3;
    const lines = result ? 0 : Math.ceil(bank.length / per);
    const bh = 32;
    const foot = lines ? lines * bh + 8 : 0;
    const u = Math.min(40, (H - foot) / rows, W / cols);
    const x0 = (W - u * cols) / 2;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    // Large grids draw each space as one bar to stay within the limit on shapes.
    const dense = shape.replace(/\./g, '').length > 60;

    const fillOf = (i: number): MiniPaint => {
      const here = through[i];
      if (result) return 'good';
      if (clash.has(i) || here.some(wrong)) return 'bad';
      if (here.some((k) => fixed.has(k))) return 'soft';
      return shown[i] ? 'tint' : 'paper';
    };
    const box = (i: number): [number, number, number, number] => [
      x0 + (i % cols) * u,
      Math.floor(i / cols) * u,
      u,
      u,
    ];
    if (dense)
      slots.forEach((slot, k) => {
        const [x, y] = box(slot.cells[0]);
        const n = slot.cells.length * u;
        shapes.push({
          rect: [x + 1, y + 1, (slot.down ? u : n) - 2, (slot.down ? n : u) - 2, 4],
          fill: result ? 'good' : wrong(k) ? 'bad' : cells[k] ? 'tint' : 'soft',
        });
      });
    for (let i = 0; i < shape.length; i++) {
      if (shape[i] === '.') continue;
      const [x, y] = box(i);
      if (!dense)
        shapes.push({
          rect: [x + 1.5, y + 1.5, u - 3, u - 3, u * 0.18],
          fill: fillOf(i),
          line: shown[i] ? 'ink' : 'faint',
          width: 1.5,
        });
      if (shown[i] && shapes.length < 150)
        shapes.push({ text: up(shown[i]), at: [x + u / 2, y + u / 2], size: u * 0.55 });
    }

    if (result) {
      return {
        score,
        prompt: 'Every word fits',
        a11y: { label: 'Every word fits', about: facts('words', words).slice(0, 4) },
        parts: [
          {
            a11y: 'Solved word grid',
            scene: {
              width: W,
              height: Math.max(u * rows, W / 4),
              accent: 'lilac',
              shapes,
            },
          },
        ],
      };
    }

    // Each space is tapped on the longest run of squares that only it uses.
    const open = slots.flatMap((_, k) => (fixed.has(k) ? [] : [k]));
    const taken = new Set<number>();
    const runs = new Map<number, number[]>();
    const longest = (k: number, ok: (i: number) => boolean) => {
      let best: number[] = [];
      let run: number[] = [];
      for (const i of slots[k].cells) {
        run = ok(i) && !taken.has(i) ? [...run, i] : [];
        if (run.length > best.length) best = run;
      }
      return best;
    };
    const claim = (k: number, run: number[]) => {
      if (!run.length) return;
      runs.set(k, run);
      for (const i of run) taken.add(i);
    };
    for (const k of open)
      claim(
        k,
        longest(k, (i) => through[i].every((j) => j === k || fixed.has(j))),
      );
    for (const k of open) if (!runs.has(k)) claim(k, longest(k, () => true).slice(0, 1));
    // Squares left over answer for their space too, without a mark of their own.
    const more = new Map<number, number[][]>();
    if (rows * cols <= 64)
      for (const k of open)
        for (let run = longest(k, () => true); run.length; run = longest(k, () => true)) {
          more.set(k, [...(more.get(k) ?? []), run]);
          for (const i of run) taken.add(i);
        }

    const free = bank.filter((v) => !cells.includes(v));
    const options = (k: number) =>
      free
        .filter((v) => words[v - 1].length === size(k))
        .sort((a, b) => Number(fits(s, slots, cells, k, b)) - Number(fits(s, slots, cells, k, a)));
    const spaces = (v: number) =>
      open.filter((k) => !cells[k] && runs.has(k) && size(k) === words[v - 1].length);
    const put = (k: number, v: number): MiniTap => ({
      move: fill(k, v),
      a11y: {
        label: `Put ${words[v - 1]} ${where(k)}`,
        about: [
          known(k) && !cells[k] && `space shows ${pattern(k)}`,
          !!cells[k] && `replaces ${words[cells[k] - 1]}`,
          !fits(s, slots, cells, k, v) && 'clashes with a crossing word',
        ],
        icon: 'place',
      },
    });
    const lift = (k: number): MiniTap => ({
      move: fill(k, 0),
      a11y: { label: `Take out ${words[cells[k] - 1]}`, thing: 'out' },
    });

    for (const k of open)
      [runs.get(k), ...(more.get(k) ?? [])].forEach((run, j) => {
        if (!run) return;
        const [x, y] = box(run[0]);
        const n = run.length * u;
        const to = `scene:s${k}_${j}`;
        spots.push({
          id: `s${k}_${j}`,
          r: [x, y, slots[k].down ? u : n, slots[k].down ? n : u],
          label: `${size(k)} ${way(k)}`,
          a11y: {
            label: cells[k]
              ? `${words[cells[k] - 1]}, ${where(k)}`
              : `${size(k)} letters ${where(k)}`,
            about: [!cells[k] && known(k) && `shows ${pattern(k)}`, wrong(k) && 'wrong'],
          },
        });
        if (cells[k]) {
          moves.push({ ...lift(k), to });
          return;
        }
        for (const v of options(k)) {
          moves.push({
            ...put(k, v),
            from: `scene:w${v}`,
            to,
            ask: `Tap a space for ${up(words[v - 1])}`,
            unmarked: j > 0,
          });
          moves.push({
            ...put(k, v),
            from: to,
            to: `scene:w${v}`,
            ask: `Pick a ${size(k)}-letter word`,
          });
        }
      });

    const top = u * rows + 8;
    const cw = W / per;
    bank.forEach((v, n) => {
      const w = words[v - 1];
      const at = cells.indexOf(v);
      const x = (n % per) * cw;
      const y = top + Math.floor(n / per) * bh;
      const idle = at >= 0 || !spaces(v).length;
      shapes.push({
        rect: [x + 2, y + 2, cw - 4, bh - 4, 9],
        fill: at >= 0 && wrong(at) ? 'bad' : idle ? 'paper' : 'tint',
        ...(idle ? { line: 'faint' as const, width: 1.2 } : {}),
      });
      shapes.push({
        text: up(w),
        at: [x + cw / 2, y + bh / 2],
        size: Math.min(14, (cw - 12) / (w.length * 0.76)),
        fill: idle && !(at >= 0 && wrong(at)) ? 'muted' : 'ink',
      });
      spots.push({
        id: `w${v}`,
        r: [x, y, cw, bh],
        label: up(w),
        a11y: {
          label: w,
          about: [
            at >= 0 ? `placed ${where(at)}` : `${w.length} letters`,
            at >= 0 && wrong(at) && 'wrong',
          ],
        },
      });
      if (at >= 0) moves.push({ ...lift(at), to: `scene:w${v}` });
      else if (!spaces(v).length)
        for (const k of open)
          if (size(k) === w.length)
            moves.push({
              ...put(k, v),
              to: `scene:w${v}`,
              confirm: true,
              label: `Swap for ${up(words[cells[k] - 1])}`,
              ask: `Where should ${up(w)} go?`,
            });
    });

    const placed = open.filter((k) => cells[k]);
    if (placed.length)
      moves.push({
        to: 'menu',
        label: 'Check',
        move: ['check'],
        a11y: { label: 'Check my words', thing: 'check' },
      });
    moves.push({
      to: 'menu',
      label: 'Hint',
      move: ['hint'],
      a11y: { label: 'Get a hint', thing: 'hint' },
    });
    if (placed.length)
      moves.push({
        to: 'menu',
        label: 'Clear',
        move: ['fill', placed.map((k): SheetFill => [k, 0])],
        a11y: { label: 'Clear all my words', thing: 'clear' },
      });

    const given = [...fixed].map((k) => words[cells[k] - 1]);
    return {
      score,
      prompt: clash.size
        ? 'Two words clash'
        : s.wrong.length
          ? `${up(words[cells[s.wrong[0]] - 1] ?? '')} is wrong`
          : !cells.includes(0)
            ? 'Something is off'
            : placed.length
              ? 'Tap placed words to remove'
              : 'Tap a word, then a space',
      a11y: {
        label: `${filled} of ${slots.length} words placed. Fit every word into the grid`,
        about: [
          clash.size > 0 && 'two words clash where they cross',
          s.wrong.length > 0 &&
            `wrong: ${s.wrong.map((k) => words[cells[k] - 1]).join(', ')}`.slice(0, 100),
          given.length > 0 && `given: ${given.join(', ')}`.slice(0, 100),
          ...facts(
            'words left',
            free.map((v) => words[v - 1]),
          ).slice(0, 2),
        ],
      },
      parts: [
        {
          a11y: 'Word grid and word list',
          scene: {
            width: W,
            height: Math.max(top + lines * bh, W / 4),
            accent: 'lilac',
            shapes,
            spots,
          },
        },
      ],
      moves,
    };
  },
});
