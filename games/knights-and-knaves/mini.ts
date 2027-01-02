import { defineMini, type MiniPaint, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import { bit, type Court, KNAVE, KNIGHT, neighbors, say, TRIES } from './claims';

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 3).trimEnd()}...` : t);
const kindOf = (v: number) => (v === KNIGHT ? 'knight' : v === KNAVE ? 'knave' : '');
const tries = (n: number) => (n === 1 ? '1 try' : `${n} tries`);

/** A rough width of text in the scene's face. */
function width(t: string, size: number) {
  let w = 0;
  for (const c of t)
    w += "iljI.,'! ".includes(c)
      ? 0.25
      : 'mwMW'.includes(c)
        ? 0.88
        : 'frt'.includes(c)
          ? 0.4
          : c >= 'A' && c <= 'Z'
            ? 0.67
            : 0.58;
  return w * size;
}

/** Splits text into one or two even lines. */
function lines(t: string, room: number, size: number): string[] {
  if (width(t, size) <= room) return [t];
  const ws = t.split(' ');
  let best = [t];
  let most = Infinity;
  for (let i = 1; i < ws.length; i++) {
    const two = [ws.slice(0, i).join(' '), ws.slice(i).join(' ')];
    const w = Math.max(width(two[0], size), width(two[1], size));
    if (w < most) [best, most] = [two, w];
  }
  return best;
}

const W = 296;

export default defineMini<Court>({
  accent: 'sky',
  watch: false,
  things: {
    knight: {
      about: ['knights always tell the truth'],
      aliases: ['truth teller', 'honest'],
      icon: 'yes',
    },
    knave: { about: ['knaves always lie'], aliases: ['liar'], icon: 'challenge' },
    answer: { icon: 'yes', aliases: ['submit', 'check answer'] },
  },
  view(s, { result, myTurn, watching }) {
    const n = s.claims.length;
    const over = !!result || s.done;
    const live = myTurn && !over && !watching;
    const left = TRIES - s.misses;
    const count = s.cells.filter(Boolean).length;
    const ready = count === n;
    const row = n <= 3 ? 60 : n === 4 ? 52 : n === 5 ? 42 : 40;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniTap[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: clip(t, 60), at: [x, y], size, fill });
    const tick = (x: number, y: number, line: MiniPaint) =>
      shapes.push({ path: [x - 6, y, x - 2, y + 4.5, x + 6, y - 5], line, width: 2.6 });
    const cross = (x: number, y: number, line: MiniPaint) => {
      shapes.push({ path: [x - 5, y - 5, x + 5, y + 5], line, width: 2.6 });
      shapes.push({ path: [x + 5, y - 5, x - 5, y + 5], line, width: 2.6 });
    };

    const NAME = 58;
    const KEYS = live ? 70 : 0;
    const room = W - NAME - KEYS - 14;
    const cx = NAME + 6 + room / 2;

    s.claims.forEach((c, i) => {
      const y = i * row;
      const mid = y + row / 2;
      const v = s.cells[i];
      const name = s.names[i];
      const said = say(c, s.names, bit(s.flip, i) === 1);
      const kind = kindOf(v);
      shapes.push({
        rect: [1, y + 2, W - 2, row - 4, 10],
        fill: v === KNIGHT ? 'tint' : v === KNAVE ? 'soft' : 'paper',
        line: v ? undefined : 'faint',
        width: 1.2,
      });
      const bx = 1 + NAME / 2;
      text(name, bx + 2, kind ? mid - 7 : mid, 14, v === KNIGHT ? 'deep' : 'ink');
      if (kind)
        text(
          v === KNIGHT ? 'Knight' : 'Knave',
          bx + 2,
          mid + 9,
          11,
          v === KNIGHT ? 'deep' : 'muted',
        );
      shapes.push({ path: [NAME + 1, y + 10, NAME + 1, y + row - 10], line: 'faint', width: 1 });

      const size = n > 4 ? 12.5 : 13.5;
      const ls = lines(said, room, size);
      const fs = Math.min(size, (size * room) / Math.max(...ls.map((l) => width(l, size))));
      ls.forEach((l, k) => {
        text(l, cx, mid + (k - (ls.length - 1) / 2) * (fs + 3), Math.round(fs * 10) / 10);
      });

      const state = kind ? (over ? `is a ${kind}` : `marked as a ${kind}`) : 'not marked';
      spots.push({
        id: `p${i}`,
        r: [1, y + 2, W - 2 - KEYS, row - 4],
        label: clip(`${name}, ${state}`, 48),
        a11y: {
          label: clip(`${name}, ${state}`, 80),
          about: [
            clip(`says "${said}"`, 100),
            c.kind === 'c' &&
              `neighbors are ${neighbors(i, n)
                .map((k) => s.names[k])
                .join(' and ')}`,
          ],
          thing: over && kind ? kind : undefined,
        },
      });
      if (!live) return;
      [KNIGHT, KNAVE].forEach((k, j) => {
        const x = W - KEYS + j * 34 + 14;
        const on = v === k;
        const h = Math.min(34, row - 12);
        shapes.push({
          rect: [x - 15, mid - h / 2, 30, h, 8],
          fill: on ? (k === KNIGHT ? 'deep' : 'ink') : 'paper',
          line: on ? undefined : 'faint',
          width: 1.5,
        });
        (k === KNIGHT ? tick : cross)(x, mid, on ? 'paper' : 'muted');
        const id = `${k === KNIGHT ? 't' : 'f'}${i}`;
        const what = kindOf(k);
        spots.push({
          id,
          r: [x - 17, y + 2, 34, row - 4],
          label: clip(`${name}: ${what}`, 48),
          a11y: clip(`${what} mark for ${name}`, 80),
        });
        moves.push({
          to: `scene:${id}`,
          move: ['mark', [[i, on ? 0 : k]]],
          a11y: on
            ? { label: clip(`Clear the ${what} mark for ${name}`, 80), icon: 'undo' }
            : {
                label: clip(`Mark ${name} as a ${what}`, 80),
                thing: what,
                about: [kind && `replaces the ${kind} mark`],
              },
        });
      });
    });

    let H = n * row;
    if (live) {
      const y = H + 6;
      const mid = y + 18;
      tick(10, y + 9, 'deep');
      text('Knight', 46, y + 9, 12, 'deep');
      cross(10, y + 28, 'ink');
      text('Knave', 44, y + 28, 12);
      shapes.push({
        rect: [84, y + 1, 70, 34, 10],
        fill: 'paper',
        line: count ? 'ink' : 'soft',
        width: 2,
      });
      text('Clear', 119, mid, 14, count ? 'ink' : 'faint');
      shapes.push({ rect: [162, y + 1, 133, 34, 10], fill: ready ? 'ink' : 'soft' });
      text('Hand in', 228.5, mid, 14, ready ? 'paper' : 'faint');
      if (count) spots.push({ id: 'clear', r: [84, y + 1, 70, 34], label: 'Clear all marks' });
      if (ready) spots.push({ id: 'answer', r: [162, y + 1, 133, 34], label: 'Hand in answer' });
      if (count)
        moves.push({
          to: 'scene:clear',
          move: ['mark', s.cells.map((_, i) => [i, 0])],
          a11y: { label: 'Clear all marks', icon: 'undo' },
        });
      if (ready)
        moves.push({
          to: 'scene:answer',
          move: ['answer'],
          a11y: {
            label: 'Hand in your answer',
            thing: 'answer',
            caution: left === 1 ? 'Uses your last try' : 'A wrong answer costs a try',
            about: [left === 1 ? 'your last try' : `${tries(left)} left`],
          },
        });
      H = y + 38;
    }

    const lost = s.misses >= TRIES;
    return {
      score: over ? undefined : `${tries(left)} left`,
      prompt: over
        ? lost
          ? 'Here is who was who'
          : 'Everyone is placed correctly'
        : !live
          ? `${count} of ${n} marked`
          : s.misses
            ? `Try ${s.misses + 1} of ${TRIES}${ready ? '. Hand in when sure' : ''}`
            : ready
              ? 'Everyone is marked'
              : count
                ? 'Mark each person'
                : 'Knights tell the truth. Knaves lie.',
      a11y: {
        label: over
          ? lost
            ? 'Out of tries. The solution is shown'
            : `Solved in ${tries(s.misses + 1)}`
          : `${count} of ${n} people marked, ${tries(left)} left`,
        about: over
          ? []
          : [
              'knights always tell the truth and knaves always lie',
              '"us" includes the speaker',
              s.misses > 0 && `${s.misses} wrong ${s.misses === 1 ? 'answer' : 'answers'} so far`,
            ],
      },
      parts: [
        {
          a11y: 'People and what they say',
          scene: { width: W, height: H, accent: 'sky', shapes, spots },
        },
      ],
      moves,
    };
  },
});
