import {
  defineMini,
  MINI_INPUT,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
} from 'zolvery';
import { type Edit, type Entry, layout, nameOf, type Sheet, spell } from './crossword';

interface Seen extends Sheet {
  rows: number;
  cols: number;
  clues: string[];
  hints: number;
  at?: number;
}

const up = (w: string) => w.toUpperCase();
const cut = (t: string, most: number) => (t.length <= most ? t : `${t.slice(0, most - 1).trim()}…`);
const letters = (n: number) => `${n} letter${n === 1 ? '' : 's'}`;
const spoken = (w: string) =>
  w.includes('.') ? [...up(w)].map((c) => (c === '.' ? 'blank' : c)).join(' ') : w;

/** Rough width of a character in the display face. */
const width = (t: string, size: number) => {
  let w = 0;
  for (const c of t)
    w += /[ilj.,'!:;|]/.test(c)
      ? 0.3
      : /[mwMW]/.test(c)
        ? 0.88
        : /[A-Z]/.test(c)
          ? 0.72
          : c === ' '
            ? 0.28
            : /[ftr]/.test(c)
              ? 0.42
              : 0.6;
  return w * size;
};

function wrap(text: string, room: number, size: number): string[] {
  const out: string[] = [];
  let now = '';
  for (const w of text.split(/\s+/)) {
    const next = now ? `${now} ${w}` : w;
    if (now && width(next, size) > room) {
      out.push(now);
      now = w;
    } else now = next;
  }
  if (now) out.push(now);
  return out;
}

/** A clue in as few lines as fit the box. */
function fitClue(text: string, room: number, tall: number) {
  for (let size = 17; size > 10; size--) {
    const lines = wrap(text, room, size);
    if (lines.length * size * 1.22 <= tall && lines.every((l) => width(l, size) <= room))
      return { size, lines };
  }
  const size = 10;
  const most = Math.floor(tall / (size * 1.22));
  const lines = wrap(text, room, size);
  if (lines.length > most) lines[most - 1] = `${lines[most - 1]}…`;
  return { size, lines: lines.slice(0, most).map((l) => cut(l, 40)) };
}

/** Facts about a clue, which may run to 120 characters. */
function clueFacts(clue: string): string[] {
  if (clue.length <= 100) return [clue];
  const at = clue.lastIndexOf(' ', 96);
  const i = at > 0 ? at : 96;
  return [clue.slice(0, i), clue.slice(i).trim()].filter(Boolean);
}

function drawGrid(
  s: Seen,
  numbers: number[],
  x0: number,
  y0: number,
  u: number,
  fillOf: (i: number) => MiniPaint,
  numbered: boolean,
): MiniShape[] {
  // Large custom grids share one ground to stay within the limit on shapes.
  const big = s.grid.length > 36;
  const ground: MiniPaint = big ? 'soft' : 'ink';
  const shapes: MiniShape[] = [{ rect: [x0, y0, s.cols * u, s.rows * u, u * 0.12], fill: ground }];
  const edge = Math.max(0.75, u * 0.04);
  for (let i = 0; i < s.grid.length; i++) {
    const c = s.grid[i];
    const x = x0 + (i % s.cols) * u;
    const y = y0 + Math.floor(i / s.cols) * u;
    if (big) {
      const f = c === '#' ? 'ink' : fillOf(i);
      if (f !== 'paper' && f !== 'good' && shapes.length < 50)
        shapes.push({ rect: [x, y, u, u, 0], fill: f });
      if (c !== '#' && c !== '.')
        shapes.push({ text: up(c), at: [x + u / 2, y + u * 0.52], size: u * 0.6 });
      continue;
    }
    if (c === '#') continue;
    shapes.push({
      rect: [x + edge, y + edge, u - 2 * edge, u - 2 * edge, u * 0.06],
      fill: fillOf(i),
    });
    if (c !== '.')
      shapes.push({
        text: up(c),
        at: [x + u / 2, y + u * (numbered ? 0.56 : 0.52)],
        size: u * 0.58,
      });
    if (numbered && numbers[i])
      shapes.push({
        text: String(numbers[i]),
        at: [x + u * 0.18, y + u * 0.18],
        size: u * 0.2,
        fill: 'muted',
      });
  }
  return shapes;
}

/** A clue chosen here or on the board, shared as a draft. */
interface Chosen {
  k: number;
  /** `at` in the state, the entry's letters, and the hints used when it was chosen. */
  at: number;
  was: string;
  hints: number;
}

/** The entry a draft chose, or -1 once a whole answer has moved on from it. */
function chosenIn(d: any, s: Seen, entries: Entry[]): number {
  if (!d || !Number.isInteger(d.k) || !entries[d.k] || d.at !== (s.at ?? -1)) return -1;
  const now = spell(s.grid, entries[d.k]);
  return now !== d.was && !now.includes('.') && d.hints === s.hints ? -1 : d.k;
}

const W = 296;
const H = 124;

export default defineMini<Seen>({
  accent: 'sky',
  lines: 0,
  watch: false,
  things: {
    check: { icon: 'yes', about: ['marks wrong letters', 'counts as a hint'], aliases: ['verify'] },
    reveal: {
      icon: 'word',
      about: ['fills in one letter', 'counts as a hint'],
      aliases: ['hint', 'show a letter'],
    },
    clear: { icon: 'undo', aliases: ['erase this word', 'delete this word'] },
    answer: { icon: 'word', aliases: ['answer', 'fill in'] },
  },
  view(s, { result, daily, draft }) {
    const { numbers, entries } = layout(s.grid, s.rows, s.cols);
    const open = [...s.grid].filter((c) => c !== '#').length;
    const filled = [...s.grid].filter((c) => c !== '#' && c !== '.').length;
    const score = `${filled}/${open}`;
    const full = (e: Entry) => !e.cells.some((i) => s.grid[i] === '.');
    const wrongIn = (e: Entry) => e.cells.some((i) => s.wrong.includes(i));

    if (result) {
      const u = Math.min(48, 260 / Math.max(s.rows, s.cols));
      const gw = s.cols * u;
      const gh = s.rows * u;
      const w = Math.max(gw, gh / 4);
      const h = Math.max(gh, gw / 4);
      const side = (down: boolean) =>
        entries
          .filter((e) => e.down === down)
          .map((e) => spell(s.grid, e))
          .join(', ');
      return {
        score,
        prompt: 'Every word is in place',
        a11y: {
          label: s.hints ? `Solved with ${s.hints} hint${s.hints === 1 ? '' : 's'}` : 'Solved',
          about: [
            !!side(false) && cut(`across: ${side(false)}`, 100),
            !!side(true) && cut(`down: ${side(true)}`, 100),
          ],
        },
        parts: [
          {
            a11y: 'Solved crossword',
            scene: {
              width: w,
              height: h,
              accent: 'sky',
              shapes: drawGrid(s, numbers, (w - gw) / 2, (h - gh) / 2, u, () => 'good', true),
            },
          },
        ],
      };
    }

    const chosen = chosenIn(draft, s, entries);
    const k =
      chosen >= 0
        ? chosen
        : s.at !== undefined && entries[s.at]
          ? s.at
          : Math.max(
              0,
              entries.findIndex((e) => !full(e)),
            );
    const e = entries[k];
    const name = nameOf(e);
    const clue = s.clues[k];
    const now = spell(s.grid, e);
    const n = e.cells.length;
    const known = /[a-z]/.test(now);

    const u = (H - 2) / Math.max(s.rows, s.cols);
    const gw = s.cols * u;
    const gh = s.rows * u;
    const shapes = drawGrid(
      s,
      numbers,
      1,
      (H - gh) / 2,
      u,
      (i) => (s.wrong.includes(i) ? 'bad' : e.cells.includes(i) ? 'accent' : 'paper'),
      false,
    );
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [
      {
        enter: {
          length: n,
          as: 'lower',
          move: ['answer', [k, MINI_INPUT]],
          label: 'Enter',
          a11y: {
            label: `Enter the answer to ${name}`,
            thing: 'answer',
            about: [...clueFacts(clue), letters(n), known && `now: ${spoken(now)}`],
          },
        },
      },
    ];

    const x0 = gw + 12;
    const pw = W - x0;
    const cx = x0 + pw / 2;
    shapes.push({ text: `${name} · ${letters(n)}`, at: [cx, 9], size: 12.5, fill: 'deep' });
    const box = 66;
    const fit = fitClue(clue, pw - 4, box);
    const lh = fit.size * 1.22;
    const top = 20 + (box - lh * fit.lines.length) / 2;
    fit.lines.forEach((l, i) => {
      shapes.push({ text: l, at: [cx, top + lh * (i + 0.5)], size: fit.size });
    });
    spots.push({
      id: 'clue',
      r: [x0, 0, pw, 88],
      label: name,
      a11y: {
        label: `${name}, ${letters(n)}`,
        about: [...clueFacts(clue), `now: ${spoken(now)}`, wrongIn(e) && 'has a wrong letter'],
      },
    });

    const prev = (k + entries.length - 1) % entries.length;
    const next = (k + 1) % entries.length;
    const choose = (j: number): MiniTap => {
      const o = entries[j];
      const w = spell(s.grid, o);
      return {
        draft: { k: j, at: s.at ?? -1, was: w, hints: s.hints } satisfies Chosen,
        news: cut(`${nameOf(o)}, ${letters(o.cells.length)}: ${s.clues[j]}`, 140),
        a11y: {
          label: `Choose ${nameOf(o)}`,
          icon: 'choose',
          about: [
            ...clueFacts(s.clues[j]),
            /[a-z]/.test(w) ? `now: ${spoken(w)}` : letters(o.cells.length),
            wrongIn(o) && 'has a wrong letter',
          ],
          aliases: [j === next && 'next clue', j === prev && 'previous clue'].filter(
            (a): a is string => !!a,
          ),
        },
      };
    };

    const by = 92;
    const bh = 32;
    const button = (id: string, x: number, w: number, label: string, text?: string) => {
      shapes.push({
        rect: [x + 1, by + 1, w - 2, bh - 2, 10],
        fill: 'paper',
        line: 'ink',
        width: 1.5,
      });
      if (text) shapes.push({ text, at: [x + w / 2, by + bh / 2], size: 13 });
      spots.push({ id, r: [x, by, w, bh], label });
    };
    if (entries.length > 1) {
      button('prev', x0, 36, 'Previous clue');
      shapes.push({ piece: { mark: 'left' }, at: [x0 + 18, by + bh / 2], size: 16 });
      button('list', x0 + 40, pw - 80, 'All clues', 'Clues');
      button('next', W - 36, 36, 'Next clue');
      shapes.push({ piece: { mark: 'right' }, at: [W - 18, by + bh / 2], size: 16 });
      entries.forEach((o, j) => {
        if (j === k) return;
        const tag = `${o.number}${o.down ? 'D' : 'A'}`;
        moves.push({
          ...choose(j),
          to: 'scene:list',
          confirm: true,
          ask: 'Choose a clue',
          label: cut(`${tag}: ${s.clues[j]}`, 40),
          mark: wrongIn(o) ? 'cross' : full(o) ? 'check' : o.down ? 'down' : 'right',
        });
      });
      moves.push({ ...choose(prev), to: 'scene:prev' }, { ...choose(next), to: 'scene:next' });
    }

    if (filled)
      moves.push({
        to: 'menu',
        label: 'Check',
        move: ['check'],
        a11y: { label: 'Check my letters', thing: 'check' },
      });
    const costs = daily && s.hints === 0;
    moves.push({
      to: 'menu',
      label: costs ? 'Reveal letter (off leaderboard)' : 'Reveal letter',
      ask: costs ? "A hint takes this solve off today's leaderboard" : undefined,
      move: ['reveal', e.cells.find((i) => s.grid[i] === '.' || s.wrong.includes(i)) ?? e.cells[0]],
      a11y: {
        label: 'Reveal a letter',
        thing: 'reveal',
        about: [costs && "takes this solve off today's leaderboard", `starts in ${name}`],
        caution: costs ? "Revealing a letter takes this solve off today's leaderboard" : undefined,
      },
    });
    if (known)
      moves.push({
        to: 'menu',
        label: `Clear ${name}`,
        move: ['fill', e.cells.filter((i) => s.grid[i] !== '.').map((i): Edit => [i, '.'])],
        a11y: { label: `Clear ${name}`, thing: 'clear' },
      });

    const bad = s.wrong.length;
    return {
      score,
      prompt: bad
        ? `${bad} wrong ${bad === 1 ? 'letter' : 'letters'}`
        : filled === open
          ? 'Something is off'
          : 'Type the whole answer',
      a11y: {
        label: `${name}, ${letters(n)}, ${known ? spoken(now) : 'empty'}: ${clue}`.slice(0, 200),
        about: [
          `${filled} of ${open} letters filled`,
          bad > 0 && `${letters(bad)} ${bad === 1 ? 'is' : 'are'} wrong`,
          !bad && filled === open && 'something is off, look for a wrong letter',
          s.hints > 0 && `${s.hints} hint${s.hints === 1 ? '' : 's'} used`,
        ],
      },
      parts: [
        {
          a11y: { label: 'Crossword grid', about: [`${name} is highlighted`] },
          scene: { width: W, height: H, accent: 'sky', shapes, spots },
        },
        { a11y: 'Letters', keys: { layout: 'letters' } },
      ],
      moves,
      draft: { name: 'clue', key: 'clue' },
    };
  },
});
