import { defineMini, type MiniMove, type MiniPart, type MiniShape, type MiniSpot } from 'zolvery';
import {
  ACCENT,
  count,
  DRAFT,
  draftKey,
  FEWEST,
  insert,
  isDraft,
  MARK_NAMES,
  MARKS,
  MOST,
  marked,
  noteProblem,
  noteText,
  type Piece,
  written,
} from './note';

interface Seen {
  prompt: string;
  tiles: string[];
  note: string | null;
  examples: string[];
}

/** Words that mean something else when spoken alone. */
const COMMANDS = "help stop wait no nope don't cancel undo yes yeah now pause mute options".split(
  ' ',
);

const W = 296;
const H = 248;
const TAP = 29;

function wrap(text: string, most: number): string[] {
  const out: string[] = [];
  let now = '';
  for (const w of text.split(' ')) {
    if (now && now.length + 1 + w.length > most) {
      out.push(now);
      now = w;
    } else now = now ? `${now} ${w}` : w;
  }
  if (now) out.push(now);
  return out;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** Rough width of text in the display face. */
const span = (t: string, size: number) => {
  let w = 0;
  for (const c of t)
    w += /[iljI'.,!| ]/.test(c) ? 0.3 : /[mwMW]/.test(c) ? 0.88 : /[A-Z]/.test(c) ? 0.68 : 0.58;
  return w * size;
};

/** A sheet held by a magnet, with `text` in the largest size that fits. */
function sheet(text: string, height: number, blank: boolean, most = 20): MiniShape[] {
  const room = height - 16;
  let size = most;
  let lines = wrap(text, Math.floor((W - 20) / (size * 0.56)));
  while (size > 9 && lines.length * size * 1.2 > room) {
    size--;
    lines = wrap(text, Math.min(60, Math.floor((W - 20) / (size * 0.56))));
  }
  const step = size * 1.2;
  const top = 6 + (height - 6) / 2 + 1 - ((lines.length - 1) * step) / 2;
  return [
    { rect: [1, 6, W - 2, height - 7, 8], fill: 'paper', line: 'ink', width: 1.5 },
    { circle: [W / 2, 6, 5], fill: 'accent', line: 'ink', width: 1.5 },
    ...lines.map(
      (l, i): MiniShape => ({
        text: l,
        at: [W / 2, r1(top + i * step)],
        size,
        fill: blank ? 'muted' : 'ink',
      }),
    ),
  ];
}

const still = (text: string, blank: boolean, a11y: string): MiniPart => ({
  a11y,
  scene: { width: W, height: 150, accent: ACCENT, shapes: sheet(text, 150, blank) },
});

type Box = { x: number; y: number; w: number };

/** Tiles flowed into centered rows that fill `height`, at the largest size that fits. */
function flow(tiles: string[], top: number, height: number) {
  const gap = 3;
  for (let size = 14; ; size -= 0.5) {
    const rows: { i: number; w: number }[][] = [[]];
    let used = 0;
    tiles.forEach((t, i) => {
      const w = Math.max(TAP, span(t, size) + 10);
      if (used && used + w > W) {
        rows.push([]);
        used = 0;
      }
      rows[rows.length - 1].push({ i, w });
      used += w + gap;
    });
    if (rows.length * (TAP + gap) - gap > height && size > 8) continue;
    const h = Math.min(40, (height + gap) / rows.length - gap);
    const boxes: Box[] = [];
    rows.forEach((row, r) => {
      const total = row.reduce((n, b) => n + b.w, 0) + gap * (row.length - 1);
      let x = (W - total) / 2;
      for (const b of row) {
        boxes[b.i] = { x, y: top + r * (h + gap), w: b.w };
        x += b.w + gap;
      }
    });
    return { boxes, h, size };
  }
}

const said = (d: Piece[], tiles: string[]) => written(d, tiles).join(' ');
const clip = (s: string, most: number) => (s.length > most ? `${s.slice(0, most - 1)}…` : s);
const news = (d: Piece[], tiles: string[]) =>
  d.length ? clip(said(d, tiles), 140) : 'The note is empty';
/** The note in facts of at most 100 characters. */
const facts = (text: string) => wrap(text, 96).slice(0, 3);

export default defineMini<Seen>({
  accent: ACCENT,
  lines: 1,
  watch: false,
  things: {
    tile: { icon: 'word' },
    undo: { icon: 'undo', aliases: ['take that back', 'delete last word'] },
    clear: { icon: 'discard', aliases: ['start over', 'clear the note'] },
    post: { icon: 'yes', aliases: ['post it', 'submit', 'send the note', "I'm done"] },
  },
  view(v, { draft, myTurn, daily }) {
    const { prompt, tiles } = v;
    if (v.note)
      return {
        prompt,
        a11y: { label: 'Your note is posted', about: facts(v.note) },
        parts: [still(v.note, false, 'Your note')],
      };
    if (!myTurn)
      return {
        prompt,
        a11y: 'The note is still being written',
        parts: [still('Still writing', true, 'An empty note')],
      };

    const note: Piece[] = isDraft(draft, tiles) ? draft : [];
    const n = note.length;
    const text = said(note, tiles);
    const why = noteProblem(note, tiles);
    const used = new Set(note.map((p) => p[0]));

    const moves: MiniMove[] = [];
    if (n < MOST)
      tiles.forEach((w, t) => {
        const next = insert(note, [t, '']);
        moves.push({
          to: `scene:t${t}`,
          draft: next,
          news: news(next, tiles),
          a11y: {
            label: `Add ${w}`,
            thing: 'tile',
            aliases: COMMANDS.includes(w.toLowerCase()) ? undefined : [w],
          },
        });
      });
    if (n) {
      const back = note.slice(0, -1);
      moves.push({
        to: 'scene:undo',
        draft: back,
        news: news(back, tiles),
        a11y: { label: `Remove ${tiles[note[n - 1][0]]}`, thing: 'undo' },
      });
      for (const m of MARKS) {
        const next = marked(note, m);
        const off = note[n - 1][1] === m;
        const label = `${off ? 'Remove' : 'Add'} ${MARK_NAMES[m]}`;
        moves.push({
          to: 'scene:marks',
          label,
          ask: `After "${tiles[note[n - 1][0]]}"`,
          draft: next,
          news: news(next, tiles),
          a11y: { label, icon: off ? 'discard' : 'word' },
        });
      }
      moves.push({
        to: 'menu',
        label: 'Clear the note',
        draft: [],
        news: news([], tiles),
        a11y: { label: 'Clear the note', thing: 'clear' },
      });
    }
    if (!why)
      moves.push({
        to: 'scene:post',
        move: ['submit', note],
        ...(daily ? { confirm: true, label: 'Post it', ask: 'Post this note for today?' } : {}),
        a11y: {
          label: 'Post the note',
          thing: 'post',
          about: facts(noteText(note, tiles)),
          caution: daily ? 'You get one note a day' : false,
        },
      });

    const standing = !n
      ? `The note is empty. It takes ${FEWEST} to ${MOST} tiles.`
      : `${count(n)} of ${MOST} used.${why ? ` ${why}.` : ''}`;

    const page = 56;
    const shapes = sheet(n ? text : `Pick ${FEWEST} to ${MOST} tiles`, page, !n, 15);
    const spots: MiniSpot[] = [];
    const { boxes, h, size } = flow(tiles, page + 5, H - page - 5 - TAP - 5);
    tiles.forEach((w, t) => {
      const b = boxes[t];
      const open = n < MOST;
      shapes.push(
        {
          rect: [r1(b.x + 1), r1(b.y + 1), r1(b.w - 2), r1(h - 2), 6],
          fill: !open ? 'soft' : used.has(t) ? 'tint' : 'paper',
          line: open ? 'ink' : 'faint',
          width: 1.2,
        },
        {
          text: w,
          at: [r1(b.x + b.w / 2), r1(b.y + h / 2)],
          size,
          fill: open ? 'ink' : 'muted',
        },
      );
      spots.push({ id: `t${t}`, r: [r1(b.x), r1(b.y), r1(b.w), r1(h)], label: w });
    });
    const tools: [string, string, string, boolean][] = [
      ['undo', 'Undo', 'Undo', n > 0],
      ['marks', ', . ? !', 'Punctuation', n > 0],
      ['post', 'Post', 'Post', !why],
    ];
    const tw = (W - 12) / 3;
    tools.forEach(([id, shown, label, on], k) => {
      const x = k * (tw + 6);
      const y = H - TAP;
      shapes.push(
        {
          rect: [r1(x + 1), y + 1, r1(tw - 2), TAP - 2, 8],
          fill: !on ? 'soft' : id === 'post' ? 'accent' : 'paper',
          line: on ? 'ink' : 'faint',
          width: 1.5,
        },
        { text: shown, at: [r1(x + tw / 2), y + TAP / 2], size: 13, fill: on ? 'ink' : 'muted' },
      );
      spots.push({ id, r: [r1(x), y, r1(tw), TAP], label });
    });

    return {
      prompt,
      score: `${n}/${MOST}`,
      draft: { name: DRAFT, key: draftKey(prompt) },
      a11y: { label: standing, about: n ? facts(text) : [] },
      parts: [
        {
          a11y: 'Your note and word tiles',
          directions: false,
          scene: { width: W, height: H, accent: ACCENT, shapes, spots },
        },
      ],
      moves,
    };
  },
});
