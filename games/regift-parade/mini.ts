import { defineMini, type MiniPaint, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import {
  after,
  cheer,
  hand,
  KINDS,
  LIKE,
  LOVE,
  LOVES,
  MEH,
  NAMES,
  type Party,
  worth,
} from './party';

type Seen = Party & { best: number[] | null; picks: number[]; done: boolean };

const ART = ['book', 'teapot', 'socks', 'ukulele', 'cactus', 'candle'];
const W = 296;
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 3).trimEnd()}...` : t);
const signed = (d: number) => (d < 0 ? `${d}` : `+${d}`);
const feel = (n: number) => (n === LOVE ? 'loves' : n === LIKE ? 'likes' : 'shrugs at');

export default defineMini<Seen>({
  accent: 'rose',
  lines: 0,
  watch: false,
  art: {
    book: [
      { rect: [20, 10, 60, 80, 6] },
      { rect: [28, 70, 48, 12, 4], paint: 'detail' },
      { d: 'M36 32 H64 M36 48 H54', stroke: 7, paint: 'detail' },
    ],
    teapot: [
      { d: 'M74 44 C98 40 98 72 74 70', stroke: 8 },
      { d: 'M26 54 L6 40 L20 74 Z' },
      { d: 'M20 84 C14 56 28 38 50 38 C72 38 86 56 80 84 Z' },
      { d: 'M34 38 C38 24 62 24 66 38 Z' },
      { circle: [50, 20, 7], paint: 'detail' },
    ],
    socks: [
      {
        d: 'M38 8 H74 V60 L46 88 C32 98 14 86 20 72 C24 64 38 58 38 50 Z',
      },
      { d: 'M40 24 H72', stroke: 8, paint: 'detail' },
    ],
    ukulele: [
      { d: 'M54 46 L84 16', stroke: 10 },
      { d: 'M80 8 L94 22 L84 30 L72 18 Z' },
      {
        d: 'M44 38 C56 32 68 44 62 56 C58 62 60 66 58 72 C52 92 28 96 16 84 C4 72 8 48 28 42 C34 40 38 42 44 38 Z',
      },
      { circle: [38, 62, 9], paint: 'detail' },
    ],
    cactus: [
      { d: 'M40 52 H24 V34 M60 44 H76 V28', stroke: 10 },
      { d: 'M38 64 V20 C38 4 62 4 62 20 V64 Z' },
      { d: 'M26 64 H74 L68 94 H32 Z' },
    ],
    candle: [
      { d: 'M50 4 C62 18 64 24 64 30 C64 46 36 46 36 30 C36 24 38 18 50 4 Z' },
      { rect: [32, 50, 36, 42, 4] },
      { d: 'M18 92 H82', stroke: 8 },
    ],
  },
  things: {
    give: { icon: 'place', aliases: ['hand', 'regift', 'present'] },
    finish: { icon: 'score', aliases: ['done', 'end the party'] },
  },
  view(s, { result, myTurn, watching }) {
    const now = after(s, s.picks);
    const t = s.picks.length;
    const n = s.guests.length;
    const done = !!result || s.done;
    const live = myTurn && !done && !watching;
    const full = t >= s.gifts.length;
    const giving = live && !full;
    const name = (i: number) => NAMES[s.guests[i].name] ?? `Guest ${i + 1}`;
    const what = (g: number) => KINDS[s.gifts[g]].toLowerCase();

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniTap[] = [];
    const text = (x: string, cx: number, cy: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: clip(x, 60), at: [cx, cy], size, fill });
    const gift = (k: number, x: number, y: number, size: number) =>
      shapes.push({ piece: { art: ART[k] }, at: [x, y], size });

    const best = s.best ? after(s, s.best) : null;
    const end = best
      ? best.score === now.score
        ? 'The happiest party possible!'
        : `The best party reached ${best.score} cheer`
      : '';

    // The presents still to come.
    const Q = 34;
    shapes.push({ rect: [0, 0, W, Q, 10], fill: 'soft' });
    const rest = s.gifts.slice(t + 1, t + 9);
    if (done) {
      text(end || `${now.score} cheer`, W / 2, Q / 2, 14);
    } else if (full) text('Every present is given', W / 2, Q / 2, 14, 'muted');
    else {
      shapes.push({ rect: [1, 1, 103, Q - 2, 9], fill: 'accent', line: 'ink', width: 1.5 });
      gift(s.gifts[t], 19, Q / 2, 28);
      text(KINDS[s.gifts[t]], 66, Q / 2, 14);
      const step = Math.min(28, 186 / Math.max(1, rest.length));
      rest.forEach((k, i) => {
        gift(k, 110 + step * (i + 0.5), Q / 2, Math.min(26, step + 2));
      });
      if (!rest.length) text('Last present', 200, Q / 2, 13, 'muted');
    }
    const spare = now.gone.map(what);
    const queue = s.gifts.slice(t + 1).map((k) => KINDS[k].toLowerCase());
    if (!done)
      spots.push({
        id: 'queue',
        r: [0, 0, W, Q],
        label: full ? 'No presents left' : `Next present: ${what(t)}`,
        a11y: {
          label: full ? 'No presents left' : `Next present: ${what(t)}`,
          about: [
            queue.length > 0 && clip(`then ${queue.join(', ')}`, 100),
            spare.length > 0 && clip(`in the spare box: ${spare.join(', ')}`, 100),
          ],
        },
      });

    // Column heads.
    const LOVE_X = 78;
    const LIKE_X = 120;
    const HOLD_X = 198;
    const GAIN_X = 274;
    const head = Q + 11;
    text(`Love ${LOVE}`, LOVE_X, head, 11, 'muted');
    text(`Like ${LIKE}`, LIKE_X, head, 11, 'muted');
    text('Holds', HOLD_X, head, 11, 'muted');
    if (giving) text('Gain', GAIN_X, head, 11, 'muted');

    const top = Q + 20;
    const row = n <= 4 ? 46 : 38;
    const icon = Math.min(32, row - 8);
    s.guests.forEach((g, i) => {
      const y = top + i * row;
      const mid = y + row / 2;
      const held = now.held[i];
      const v = worth(s, i, held);
      shapes.push({
        rect: [1, y + 2, W - 2, row - 4, 10],
        fill: 'paper',
        line: giving ? 'ink' : 'faint',
        width: giving ? 1.5 : 1.2,
      });
      text(name(i), 30, mid, 14);
      [g.love, g.like].forEach((k, j) => {
        const x = j ? LIKE_X : LOVE_X;
        if (giving && s.gifts[t] === k)
          shapes.push({ circle: [x, mid, row / 2 - 5], fill: 'accent' });
        gift(k, x, mid, icon - 4);
      });
      const bh = row - 12;
      if (held >= 0) {
        shapes.push({
          rect: [HOLD_X - 55, mid - bh / 2, 110, bh, 8],
          fill: v === LOVE ? 'accent' : v === LIKE ? 'tint' : 'soft',
        });
        gift(s.gifts[held], HOLD_X - 41, mid, Math.min(26, bh + 2));
        text(KINDS[s.gifts[held]], HOLD_X + 2, mid, 12);
        text(String(v), HOLD_X + 43, mid, 14);
      } else text('empty', HOLD_X, mid, 12, 'faint');

      const holds = held >= 0 ? `holds ${what(held)}, ${v} cheer` : 'empty hands';
      spots.push({
        id: `g${i}`,
        r: [1, y + 2, W - 2, row - 4],
        label: clip(`${name(i)}, ${holds}`, 48),
        a11y: {
          label: clip(`${name(i)}, ${holds}`, 80),
          about: [
            `loves ${LOVES[g.love]} (${LOVE}), likes ${LOVES[g.like]} (${LIKE})`,
            i === n - 1
              ? 'last in the row, passes to the spare box'
              : `passes down to ${name(i + 1)}`,
          ],
          value: v,
        },
      });
      if (!giving) return;
      const next = hand(now.held, t, i);
      const d = cheer(s, next.held) - now.score;
      const mine = worth(s, i, t);
      text(signed(d), GAIN_X, mid, 14, d > 0 ? 'deep' : 'muted');
      moves.push({
        to: `scene:g${i}`,
        move: ['give', i],
        a11y: {
          label: clip(`Give the ${what(t)} to ${name(i)}`, 80),
          thing: 'give',
          value: d,
          about: [
            `${name(i)} ${feel(mine)} ${LOVES[s.gifts[t]]}, ${mine} cheer`,
            `total cheer ${signed(d)}, to ${now.score + d}`,
            held >= 0 && i < n - 1 && `passes the ${what(held)} to ${name(i + 1)}`,
            next.out >= 0 && `sends the ${what(next.out)} to the spare box`,
          ],
        },
      });
    });

    let H = top + n * row;
    if (live) {
      const y = H + 6;
      const key = (id: string, label: string, x: number, w: number, on: boolean, main = false) => {
        shapes.push({
          rect: [x, y, w, 32, 10],
          fill: on && main ? 'ink' : 'paper',
          line: on ? 'ink' : 'soft',
          width: 2,
        });
        text(label, x + w / 2, y + 16, 14, !on ? 'faint' : main ? 'paper' : 'ink');
        if (on) spots.push({ id, r: [x, y, w, 32], label });
      };
      key('undo', 'Undo', 1, 70, t > 0);
      key('clear', 'Reset', 79, 70, t > 0);
      if (t > 0)
        moves.push(
          {
            to: 'scene:undo',
            move: ['undo'],
            a11y: {
              label: 'Undo the last present',
              icon: 'undo',
              about: [`takes back the ${what(t - 1)} given to ${name(s.picks[t - 1])}`],
            },
          },
          {
            to: 'scene:clear',
            move: ['clear'],
            a11y: { label: 'Start over', icon: 'undo', about: ['takes back every present'] },
          },
        );
      if (full) {
        key('finish', `Finish with ${now.score}`, 157, 138, true, true);
        moves.push({
          to: 'scene:finish',
          move: ['finish'],
          a11y: {
            label: `Finish with ${now.score} cheer`,
            thing: 'finish',
            about: ['ends the party'],
          },
        });
      } else {
        shapes.push({ path: [166, y + 8, 166, y + 24], line: 'muted', width: 2 });
        shapes.push({ path: [161, y + 19, 166, y + 24, 171, y + 19], line: 'muted', width: 2 });
        text('Old gifts pass down', 234, y + 16, 12, 'muted');
      }
      H = y + 34;
    }

    return {
      score: done ? undefined : `${now.score} cheer`,
      prompt: done
        ? end
        : full
          ? 'Finish or undo'
          : giving
            ? `Who gets the ${what(t)}?`
            : `Next: ${what(t)}`,
      a11y: {
        label: done
          ? clip(`${now.score} cheer. ${end}`, 200)
          : full
            ? `Every present is given. ${now.score} cheer`
            : `Present ${t + 1} of ${s.gifts.length}: ${what(t)}. ${now.score} cheer so far`,
        about: done
          ? [
              best &&
                best.score !== now.score &&
                clip(
                  `best: ${best.held.map((g, i) => `${name(i)} ${g >= 0 ? what(g) : 'nothing'}`).join(', ')}`,
                  100,
                ),
              spare.length > 0 && clip(`in the spare box: ${spare.join(', ')}`, 100),
            ]
          : [
              'a guest given a present passes their old one down the row',
              'a present pushed past the last guest scores nothing',
              `love ${LOVE}, like ${LIKE}, anything else ${MEH}`,
            ],
      },
      parts: [
        {
          a11y: 'Guests in a row, top to bottom',
          scene: { width: W, height: H, accent: 'rose', shapes, spots },
        },
      ],
      moves,
    };
  },
});
