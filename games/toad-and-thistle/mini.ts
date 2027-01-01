import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTarget,
  type Move,
} from 'zolvery';
import { quick, turns } from './bot';
import {
  after,
  BEE,
  CREATURES,
  creatureOf,
  type Garden,
  GROUNDS,
  g,
  groundOf,
  HAPPY,
  homes,
  N,
  NEAR,
  NONE,
  offersAt,
  patches,
  progress,
  replay,
  TOAD,
  TURNS,
  type Turn,
  tally,
} from './garden';

interface Seen {
  start: number[];
  deck: number[];
  turns: Turn[];
  par: number;
  practice: boolean;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
const brief = (i: number) => `row ${g.row(i) + 1} col ${g.col(i) + 1}`;
const LAND = GROUNDS.map((x) => x.toLowerCase());
const LIFE = CREATURES.map((x) => x.toLowerCase());
const PAINT: MiniPaint[] = [0, 'hold', 'accent'];
const WISH = [
  'wants thistle and clover next door',
  'wants 3 bees in its row or column',
  'wants a group of 3 snails',
];
const pairName = (p: number) => `${LAND[groundOf(p)]} and ${LIFE[creatureOf(p)]}`;
const S = 66;
const T = 76;

function wish(now: Garden, i: number): string {
  const c = now.life[i];
  const n = progress(now.ground, now.life, i);
  if (n >= 3) return `happy, scores ${HAPPY}`;
  if (c === TOAD) {
    const near = NEAR[i].map((j) => now.ground[j]);
    return `still wants ${[1, 2]
      .filter((k) => !near.includes(k))
      .map((k) => LAND[k])
      .join(' and ')} next door`;
  }
  return c === BEE
    ? `wants ${plural(3 - n, 'more bee')} in its row or column`
    : `wants ${plural(3 - n, 'more snail')} in its group`;
}

export default defineMini<Seen>({
  accent: 'leaf',
  things: {
    toad: { label: 'toad', aliases: ['frog'] },
    bee: { label: 'bee' },
    snail: { label: 'snail' },
    pond: { label: 'pond', about: ['home for a toad'], aliases: ['water'] },
    thistle: { label: 'thistle', about: ['home for a bee'] },
    clover: { label: 'clover', about: ['home for a snail'] },
    play: { icon: 'place', aliases: ['place', 'put', 'settle'] },
    hint: { about: ['plays a suggested turn for you'], icon: 'choose' },
  },
  view(s, { result }) {
    const t = s.turns.length;
    const done = !!result || t >= TURNS;
    const now = replay(s.start, s.deck, s.turns);
    const score = tally(now);
    const sizes = patches(now.ground);
    const offers = done ? [] : offersAt(s.deck, t);
    const coming = done ? [] : offersAt(s.deck, t + 1);
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];

    const token = (c: number, x: number, y: number, r: number, happy = false) => {
      shapes.push({ circle: [x, y, r], fill: happy ? 'ink' : 'paper', line: 'ink', width: 2.5 });
      shapes.push({
        text: CREATURES[c][0],
        at: [x, y],
        size: r * 1.15,
        fill: happy ? 'paper' : 'ink',
      });
    };
    const ground = (k: number, x: number, y: number, w: number, h: number) => {
      shapes.push({ rect: [x, y, w, h, 8], fill: PAINT[k] });
    };
    const sign = (k: number, x: number, y: number) => {
      if (k === 0)
        shapes.push({
          path: [x - 14, y + 3, x - 7, y - 5, x, y + 1, x + 7, y + 6, x + 14, y - 2],
          smooth: true,
          line: 'ink',
          width: 2.5,
        });
      if (k === 1)
        shapes.push({
          path: [x, y + 10, x, y - 10, x, y, x - 9, y - 7, x, y, x + 9, y - 7],
          line: 'ink',
          width: 2.5,
        });
      if (k === 2)
        shapes.push({
          path: [
            x,
            y + 10,
            x,
            y,
            x - 10,
            y - 6,
            x - 4,
            y - 11,
            x,
            y,
            x + 4,
            y - 11,
            x + 10,
            y - 6,
            x,
            y,
          ],
          closed: true,
          fill: 'deep',
        });
    };

    for (const i of g.cells) {
      const x = g.col(i) * S;
      const y = g.row(i) * T;
      const cx = x + S / 2;
      const cy = y + T / 2;
      const gr = now.ground[i];
      const c = now.life[i];
      let what = 'empty';
      const a: MiniA11y = { about: [] };
      if (gr < 0)
        shapes.push({
          rect: [x + 3, y + 3, S - 6, T - 6, 8],
          fill: 'soft',
          line: 'faint',
          width: 1.5,
        });
      else {
        ground(gr, x + 3, y + 3, S - 6, T - 6);
        what = LAND[gr];
        a.thing = LAND[gr];
        if (c < 0) sign(gr, cx, cy);
        else {
          const n = progress(now.ground, now.life, i);
          token(c, cx, cy - 7, 18, n >= 3);
          if (n >= 3) shapes.push({ text: `+${HAPPY}`, at: [cx, cy + 23], size: 14, fill: 'ink' });
          else
            for (let k = 0; k < 3; k++)
              shapes.push({
                circle: [cx - 12 + k * 12, cy + 23, 4],
                fill: k < n ? 'ink' : 'paper',
                line: 'ink',
                width: 1.5,
              });
          what = `${n >= 3 ? 'happy ' : ''}${LIFE[c]} on ${LAND[gr]}`;
          a.thing = LIFE[c];
          a.about = [wish(now, i)];
          a.value = n;
        }
      }
      const label = `${where(i).replace('r', 'R')}, ${what}`;
      spots.push({ r: [x, y, S, T], label, a11y: { ...a, label } });
    }

    const bx = N * S + 12;
    const bw = 112;
    const H = N * T;
    let width = N * S;
    const pair = (p: number, x: number, y: number, w: number, h: number, r: number) => {
      ground(groundOf(p), x, y, w, h);
      token(creatureOf(p), x + w - r - 6, y + h / 2, r);
    };
    if (!done) {
      width = bx + bw + 2;
      offers.forEach((p, k) => {
        const y = k * 60;
        const c = creatureOf(p);
        const lost = groundOf(p) !== c && !homes(now, c).length;
        pair(p, bx, y + 2, bw, 54, 15);
        shapes.push({ text: GROUNDS[groundOf(p)], at: [bx + 38, y + 20], size: 17, fill: 'ink' });
        shapes.push({ text: `+ ${LIFE[c]}`, at: [bx + 38, y + 40], size: 15, fill: 'ink' });
        if (lost)
          shapes.push({ path: [bx + bw - 36, y + 44, bx + bw - 6, y + 14], line: 'bad', width: 4 });
        spots.push({
          id: `o${k}`,
          r: [bx, y, bw, 58],
          label: `${GROUNDS[groundOf(p)]} and ${LIFE[c]}`,
          a11y: {
            label: `${GROUNDS[groundOf(p)]} and ${LIFE[c]}`,
            about: [
              lost
                ? `no free ${LAND[c]}, so the ${LIFE[c]} wanders off`
                : `the ${LIFE[c]} lives on ${LAND[c]} and ${WISH[c]}`,
            ],
          },
        });
      });
      if (coming.length) {
        shapes.push({ text: 'Next turn', at: [bx + bw / 2, 192], size: 14, fill: 'muted' });
        coming.forEach((p, k) => {
          const x = bx + k * 38;
          ground(groundOf(p), x, 204, 36, 36);
          token(creatureOf(p), x + 18, 222, 12);
        });
        spots.push({
          id: 'next',
          r: [bx, 182, bw, 60],
          label: 'Next turn',
          a11y: { label: 'Pairs next turn', about: coming.map(pairName) },
        });
      } else shapes.push({ text: 'Last turn', at: [bx + bw / 2, 214], size: 15, fill: 'muted' });

      const free = g.cells.filter((i) => now.ground[i] < 0);
      for (const turn of turns(now, offers)) {
        const [k, lay, put] = turn;
        const p = offers[k];
        const land = LAND[groundOf(p)];
        const life = LIFE[creatureOf(p)];
        const next = after(now, p, lay, put);
        const gain = tally(next).total - score.total;
        const many = homes(after(now, p, lay, NONE), creatureOf(p)).length > 1;
        const path: MiniTarget[] = [`scene:o${k}`];
        if (free.length > 1 || !many) path.push(lay);
        if (many) path.push(put);
        moves.push({
          path,
          move: ['play', turn],
          ask:
            free.length === 1
              ? `Pick a home for the ${life}`
              : many
                ? [`Place the ${land}`, `Pick a home for the ${life}`]
                : `Place the ${land}`,
          a11y: {
            label:
              put < 0
                ? `Lay ${land} at ${where(lay)}, no ${life}`
                : put === lay
                  ? `Lay ${land} and ${life} at ${where(lay)}`
                  : `Lay ${land} ${brief(lay)}, ${life} ${brief(put)}`,
            thing: 'play',
            value: gain,
            about: [
              gain > 0 ? `earns ${plural(gain, 'point')}` : 'earns nothing yet',
              put >= 0 && `${life} ${wish(next, put)}`,
              put < 0 && `no home for the ${life}`,
              put >= 0 && put !== lay && `${land} at ${where(lay)}, ${life} at ${where(put)}`,
            ],
          },
        });
      }
      if (s.practice) {
        const button = (
          x: number,
          id: string,
          label: string,
          move: Move | null,
          a11y: string | MiniA11y,
        ) => {
          const y = H - 50;
          shapes.push({
            rect: [x + 1, y, 52, 46, 10],
            fill: move ? 'paper' : 'soft',
            line: move ? 'ink' : 'faint',
            width: 2,
          });
          shapes.push({
            text: label,
            at: [x + 27, y + 23],
            size: 16,
            fill: move ? 'ink' : 'faint',
          });
          if (!move) return;
          spots.push({ id, r: [x, y, 54, 46], label });
          moves.push({ to: `scene:${id}`, move, a11y });
        };
        button(bx, 'undo', 'Undo', t ? ['undo'] : null, 'Undo the last turn');
        button(bx + 58, 'hint', 'Hint', ['play', quick(now, offers, t)], {
          label: 'Play a hinted turn',
          thing: 'hint',
        });
      }
    }

    const lands = [0, 1, 2].map((k) => `${LAND[k]} ${sizes[k]}`).join(', ');
    return {
      score: `${score.total}/${s.par}`,
      prompt: done
        ? score.total >= s.par
          ? 'You reached the target'
          : `${plural(s.par - score.total, 'point')} short of the target`
        : `Turn ${t + 1} of ${TURNS}. Pick a pair`,
      a11y: {
        label: `${done ? 'The garden is finished' : `Turn ${t + 1} of ${TURNS}`}. ${plural(score.total, 'point')}, target ${s.par}`,
        about: [
          `largest patches: ${lands}`,
          `points from creatures: toads ${score.life[0]}, bees ${score.life[1]}, snails ${score.life[2]}`,
          !done && `a happy creature scores ${HAPPY}`,
          !done && 'your largest patch of each ground scores 2 a square from 3 squares up',
          coming.length > 0 && `next turn: ${coming.map(pairName).join('; ')}`,
        ],
      },
      parts: [{ a11y: 'Garden', scene: { width, height: H, accent: 'leaf', shapes, spots } }],
      moves,
    };
  },
});
