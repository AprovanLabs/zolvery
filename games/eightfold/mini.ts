import {
  defineMini,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  miniGrid,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { fitting, LINES, letters, SIZE, type Square } from './square';

const ALL = [0, 1, 2, 3, 4, 5, 6, 7];
const up = (w: string) => w.toUpperCase();
const nameOf = (l: number) => `${l < SIZE ? 'row' : 'column'} ${(l % SIZE) + 1}`;
const titleOf = (l: number) => nameOf(l).replace(/^./, up);
type Box = [number, number, number, number];

export default defineMini<Square & Sheet>({
  accent: 'sky',
  things: {
    check: { icon: 'yes', about: ['marks wrong words', 'counts as a hint'], aliases: ['verify'] },
    hint: {
      icon: 'word',
      about: ['fills in one word', 'counts as a hint'],
      aliases: ['clue'],
    },
  },
  view(s, { result }) {
    const { cells, words, given } = s;
    const filled = cells.filter(Boolean).length;
    const letterAt = (r: number, c: number) =>
      cells[r] ? words[cells[r] - 1][c] : cells[SIZE + c] ? words[cells[SIZE + c] - 1][r] : '';
    const score = `${filled}/${LINES}`;

    if (result)
      return {
        score,
        prompt: 'Eight words, four across and four down',
        a11y: {
          label: 'The square is solved',
          about: [
            `across: ${cells
              .slice(0, 4)
              .map((v) => words[v - 1])
              .join(', ')}`,
            `down: ${cells
              .slice(4)
              .map((v) => words[v - 1])
              .join(', ')}`,
          ],
        },
        parts: [
          {
            a11y: 'Solved word square',
            ...miniGrid(SIZE, SIZE, (_, r, c) => ({
              text: up(letterAt(r, c)),
              tint: 'accent',
              a11y: { about: ['solved'] },
            })),
          },
        ],
      };

    const guide = s.level === 'easy';
    const fits = ALL.map((l) => (cells[l] ? [] : fitting(s, cells, l)));
    const stuck = ALL.map(
      (l) =>
        !cells[l] && !fits[l].length && (s.level !== 'hard' || !letters(s, cells, l).includes('')),
    );
    const wrong = (l: number) => s.wrong.includes(l);
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    const U = 34;
    const W = 300;

    const spell = (l: number) =>
      letters(s, cells, l)
        .map((c) => (c ? up(c) : 'blank'))
        .join(' ');

    for (const l of ALL) {
      const v = cells[l];
      const row = l < SIZE;
      const x = row ? 0 : (l - SIZE + 1) * U;
      const y = row ? (l + 1) * U : 0;
      const cx = x + U / 2;
      const cy = y + U / 2;
      const bad = wrong(l) || stuck[l];
      // Whatever is chosen gets a dark outline, so the rest go without one.
      const fill: MiniPaint = given[l] ? 'paper' : bad ? 'bad' : v ? 'accent' : 'soft';
      shapes.push({ rect: [x + 2, y + 2, U - 4, U - 4, 8], fill });
      shapes.push({
        piece: { mark: given[l] ? 'lock' : bad ? 'cross' : v ? 'check' : row ? 'right' : 'down' },
        at: [cx, cy],
        size: 20,
      });
      spots.push({
        id: `l${l}`,
        r: [x, y, U, U],
        label: titleOf(l),
        a11y: {
          label: `${titleOf(l)}: ${v ? words[v - 1] : spell(l)}`,
          about: [!!given[l] && 'fixed', wrong(l) && 'wrong', stuck[l] && 'no word fits'],
        },
      });
    }
    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++) {
        const x = (c + 1) * U;
        const y = (r + 1) * U;
        const ch = letterAt(r, c);
        const fixed = given[r] || given[SIZE + c];
        const fill: MiniPaint =
          wrong(r) || wrong(SIZE + c) ? 'bad' : fixed ? 'soft' : ch ? 'tint' : 'paper';
        shapes.push({
          rect: [x + 1.5, y + 1.5, U - 3, U - 3, 6],
          fill,
          line: ch ? 'ink' : 'faint',
          width: 1.5,
        });
        if (ch) shapes.push({ text: up(ch), at: [x + U / 2, y + U / 2], size: 19 });
      }

    // Free and placed words beside and below the square.
    const bank = words.map((_, i) => i + 1).filter((v) => !given.includes(v));
    const sideRows = 5;
    const below = Math.max(0, bank.length - 2 * sideRows);
    const perRow = Math.max(4, Math.ceil(below / 2));
    const sw = (W - 5 * U - 6) / 2;
    const bh = 36;
    const boxOf = (k: number): Box => [
      (k % perRow) * (W / perRow),
      5 * U + 10 + Math.floor(k / perRow) * bh,
      W / perRow,
      bh,
    ];
    bank.forEach((v, i) => {
      const b: Box =
        i < 2 * sideRows ? [5 * U + 6 + (i % 2) * sw, Math.floor(i / 2) * U, sw, U] : boxOf(i - 10);
      const w = words[v - 1];
      const at = cells.indexOf(v);
      const where = ALL.filter((l) => fits[l].includes(v));
      const dead = at < 0 && !where.length;
      const idle = at >= 0 || (guide && dead);
      shapes.push({
        rect: [b[0] + 2, b[1] + 2, b[2] - 4, b[3] - 4, 8],
        fill: at >= 0 && wrong(at) ? 'bad' : idle ? 'paper' : 'soft',
        ...(idle ? { line: 'faint' as const, width: 1 } : {}),
      });
      shapes.push({
        text: up(w),
        at: [b[0] + b[2] / 2, b[1] + b[3] / 2],
        size: 14,
        fill: at >= 0 || (guide && dead) ? 'muted' : 'ink',
      });
      spots.push({
        id: `w${v}`,
        r: b,
        label: up(w),
        a11y: { label: w, about: [at >= 0 && `in ${nameOf(at)}`, wrong(at) && 'wrong'] },
      });
      if (at >= 0) {
        const lift: MiniMove = {
          to: `scene:w${v}`,
          move: ['fill', [[at, 0]]],
          a11y: { label: `Remove ${w} from ${nameOf(at)}`, icon: 'undo' },
        };
        moves.push(lift, { ...lift, to: `scene:l${at}` });
      }
      for (const l of where) {
        const put = {
          move: ['fill', [[l, v]]] as [string, number[][]],
          unmarked: !guide,
          a11y: { label: `Put ${w} in ${nameOf(l)}`, icon: 'place' as const },
        };
        moves.push({
          ...put,
          from: `scene:w${v}`,
          to: `scene:l${l}`,
          ask: `Tap an arrow for ${up(w)}`,
        });
        moves.push({
          ...put,
          from: `scene:l${l}`,
          to: `scene:w${v}`,
          ask: `Choose a word for ${nameOf(l)}`,
        });
      }
    });

    const started = ALL.some((l) => cells[l] && !given[l]);
    const blocked = stuck.indexOf(true);
    const slots = Math.max(perRow * Math.ceil((below + 2) / perRow), perRow);
    const H = 5 * U + 10 + (slots / perRow) * bh;
    (['check', 'hint'] as const).forEach((id, k) => {
      const b = boxOf(slots - 2 + k);
      const off = id === 'check' && !started;
      shapes.push({
        rect: [b[0] + 2, b[1] + 2, b[2] - 4, b[3] - 4, 14],
        fill: off ? 'soft' : 'accent',
      });
      shapes.push({
        text: id === 'check' ? 'Check' : 'Hint',
        at: [b[0] + b[2] / 2, b[1] + b[3] / 2],
        size: 13,
        fill: off ? 'faint' : 'ink',
      });
      spots.push({ id, r: b, label: id === 'check' ? 'Check' : 'Hint' });
      if (!off)
        moves.push({
          to: `scene:${id}`,
          move: [id],
          a11y: { label: id === 'check' ? 'Check my words' : 'Get a hint', thing: id },
        });
    });
    const free = bank.filter((v) => !cells.includes(v)).map((v) => words[v - 1]);
    return {
      score,
      prompt:
        blocked >= 0
          ? `Nothing fits ${nameOf(blocked)}. Take a word out`
          : s.wrong.length
            ? `${titleOf(s.wrong[0])} is wrong`
            : started
              ? 'Tap a placed word to take it out'
              : 'Tap a word, then an arrow',
      a11y: {
        label: `${filled} of 8 words placed. Fill every row and column with a different word`,
        about: [
          free.length > 0 && `words left: ${free.slice(0, 12).join(', ')}`,
          free.length > 12 && `also: ${free.slice(12).join(', ')}`,
          'some words are decoys',
        ],
      },
      parts: [
        { a11y: 'Word square', scene: { width: W, height: H, accent: 'sky', shapes, spots } },
      ],
      moves,
      puzzle: miniSheet(s, {
        most: words.length,
        open: () => false,
        unit: { one: 'word', many: 'words' },
      }).puzzle,
    };
  },
});
